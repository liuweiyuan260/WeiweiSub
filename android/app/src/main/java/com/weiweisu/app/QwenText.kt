package com.weiweisu.app

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

/**
 * Qwen proofreading prompt + output parser/validator, ported from the validated
 * reference `weiweiSub/tests/qwen_proofread.py` and docs/MODELS.md §5.2–5.3.
 *
 * Why this exists: with a rules-only prompt the 0.8B model barely edits anything
 * (1/28); with the 8 few-shot examples + c1..cN renumbering it reaches 14/28.
 * Every accepted edit is validated (numbers/English unchanged, content preserved,
 * length bounds, similarity) and falls back to a one-cue mode, then the original.
 */
object QwenText {
    data class Example(val id: String, val input: String, val output: String)

    val EXAMPLES: List<Example> = listOf(
        Example("e1", "今天天气真不错我们一起去公园完吧", "今天天气真不错，我们一起去公园玩吧。"),
        Example("e2", "他唱的非常好听", "他唱得非常好听。"),
        Example("e3", "我们明天在讨论这个问题", "我们明天再讨论这个问题。"),
        Example("e4", "同学门都到了", "同学们都到了。"),
        Example("e5", "这个方案已经做废了", "这个方案已经作废了。"),
        Example("e6", "另外有60%的受访者表示他们更愿意用语音来搜索信息", "另外，有60%的受访者表示，他们更愿意用语音来搜索信息。"),
        Example("e7", "这个APP的界面很简洁不过功能还不够完善", "这个APP的界面很简洁，不过功能还不够完善。"),
        Example("e8", "这份报告需要你在明天下午三点前提交。", "这份报告需要你在明天下午三点前提交。"),
    )

    private const val OUTPUT_FORMAT = "{\"corrections\":[{\"id\":\"c1\",\"text\":\"修改后的字幕\"},...]}"

    val SYSTEM_STANDARD: String =
        "你是中文字幕编辑。请把每条字幕改写成规范、通顺的中文：补全标点（，。？），修正错别字、同音字误用和明显口误；\n" +
            "不要改变原意，不要增删信息，不要改动数字、百分比和英文词，不要改变语气，不要合并或拆分条目；\n" +
            "没有错误就原样返回。只输出严格 JSON，不要解释，不要 Markdown：\n" +
            OUTPUT_FORMAT + "\n" +
            "条目数量、id、顺序必须与输入完全一致。"

    val SYSTEM_STRICT: String = SYSTEM_STANDARD +
        "\n在标准基础上，可以修正更隐蔽的同音字误用、语病和明显口误；仍不得改写风格、增删内容或改动数字/英文。"

    private const val USER_HEADER = "示例输入：\n{ex_in}\n示例输出：\n{ex_out}\n\n请按示例修改下面 {n} 条字幕，只输出 JSON：\n{body}"

    val LINE_EXAMPLES: List<Pair<String, String>> = listOf(
        "今天天气真不错我们一起去公园完吧" to "今天天气真不错，我们一起去公园玩吧。",
        "他唱的非常好听" to "他唱得非常好听。",
        "我们明天在讨论这个问题" to "我们明天再讨论这个问题。",
        "这份报告需要你在明天下午三点前提交。" to "这份报告需要你在明天下午三点前提交。",
    )

    private const val LINE_SYSTEM =
        "你是中文字幕编辑。请按示例把字幕改写成规范中文：补全标点，修正错别字、同音字误用和明显口误；" +
            "不改变原意，不增删内容，不改动数字和英文词；只输出修改后的那一句文本，不要解释。"

    private const val LINE_USER_TEMPLATE = "{examples}\n输入：{text}\n输出："

    // "1. ", "2、", "c3. ", "[c4] " numbering prefixes; must not eat decimals like "3.5亿".
    private val NUM_PREFIX = Regex("^\\s*(?:\\[(?:[cC]?\\d+)\\]\\s*|[cC]?\\d+\\s*(?:[、:：)]|\\.(?!\\d))\\s*)(?!\\d)")
    private const val QUOTES = " \t\r\n\"'“”‘’「」『』"
    private const val CJK = "\\u3400-\\u9fff\\uf900-\\ufaff"

    data class Item(val id: String?, val text: String)

    // ------------------------------------------------------------- prompting
    // Prompt strings are assembled without org.json so this logic is unit-testable on the JVM.
    private fun jsonStr(s: String): String {
        val sb = StringBuilder(s.length + 8)
        sb.append('"')
        for (ch in s) {
            when (ch) {
                '\\' -> sb.append("\\\\")
                '"' -> sb.append("\\\"")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) sb.append("\\u%04x".format(ch.code)) else sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    fun buildBatchMessages(cues: List<Pair<String, String>>, level: String): String {
        val system = if (level == "strict") SYSTEM_STRICT else SYSTEM_STANDARD
        val exIn = EXAMPLES.joinToString("\n") { "[${it.id}] ${it.input}" }
        val exOut = "{\"corrections\": [" + EXAMPLES.joinToString(", ") { "{\"id\": ${jsonStr(it.id)}, \"text\": ${jsonStr(it.output)}}" } + "]}"
        val body = cues.joinToString("\n") { "[${it.first}] ${it.second}" }
        val user = USER_HEADER
            .replace("{ex_in}", exIn)
            .replace("{ex_out}", exOut)
            .replace("{n}", cues.size.toString())
            .replace("{body}", body)
        return messagesJson(system, user)
    }

    fun buildLineMessages(text: String): String {
        val examples = LINE_EXAMPLES.joinToString("\n") { "输入：${it.first}\n输出：${it.second}" }
        val user = LINE_USER_TEMPLATE.replace("{examples}", examples).replace("{text}", text)
        return messagesJson(LINE_SYSTEM, user)
    }

    private fun messagesJson(system: String, user: String): String =
        "[{\"role\": \"system\", \"content\": ${jsonStr(system)}}, {\"role\": \"user\", \"content\": ${jsonStr(user)}}]"

    // ------------------------------------------------------ thinking / JSON
    fun stripThinking(text: String): String {
        if (text.isEmpty()) return ""
        var t = Regex("<think>.*?</think>", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)).replace(text, "")
        if (Regex("<think>", RegexOption.IGNORE_CASE).containsMatchIn(t) && !Regex("</think>", RegexOption.IGNORE_CASE).containsMatchIn(t)) {
            t = t.split(Regex("<think>", RegexOption.IGNORE_CASE))[0]
        }
        t = Regex("</think>", RegexOption.IGNORE_CASE).replace(t, "")
        t = t.replace("<|im_end|>", "").replace("<|endoftext|>", "").replace("<|im_start|>", "")
        return t
    }

    private fun stripFences(text: String): String {
        var t = text.replace(Regex("```(?:json|JSON)?"), "")
        return t.replace("```", "")
    }

    /** Index just past the bracket closing s[start] ('{' or '['), or -1. */
    private fun balancedEnd(s: String, start: Int): Int {
        val openCh = s[start]
        val closeCh = if (openCh == '{') '}' else ']'
        var depth = 0
        var inStr = false
        var esc = false
        for (i in start until s.length) {
            val ch = s[i]
            if (inStr) {
                if (esc) esc = false
                else if (ch == '\\') esc = true
                else if (ch == '"') inStr = false
                continue
            }
            when {
                ch == '"' -> inStr = true
                ch == openCh -> depth++
                ch == closeCh -> {
                    depth--
                    if (depth == 0) return i + 1
                }
            }
        }
        return -1
    }

    /** Extracts the first JSON object/array from model output; null if none parses. */
    private fun extractJson(text: String): Any? {
        val t = stripFences(stripThinking(text)).trim()
        if (t.isEmpty()) return null
        try {
            if (t.startsWith("{")) return JSONObject(t)
            if (t.startsWith("[")) return JSONArray(t)
        } catch (_: Exception) {
        }
        for (i in t.indices) {
            val ch = t[i]
            if (ch == '{' || ch == '[') {
                val end = balancedEnd(t, i)
                if (end > i) {
                    val sub = t.substring(i, end)
                    try {
                        if (ch == '{') return JSONObject(sub) else return JSONArray(sub)
                    } catch (_: Exception) {
                    }
                }
            }
        }
        return null
    }

    // ---------------------------------------------------------- normalization
    fun normalizeSpacing(input: String): String {
        var t = Regex("[ \\t]+").replace(input, " ").trim()
        t = Regex("(?<=[$CJK]) +(?=[A-Za-z0-9%])").replace(t, "")
        t = Regex("(?<=[A-Za-z0-9%]) +(?=[$CJK])").replace(t, "")
        t = Regex("(?<=\\d) +(?=%)").replace(t, "")
        t = Regex(" +(?=[，。！？；：、])").replace(t, "")
        t = Regex("(?<=[，。！？；：、]) +").replace(t, "")
        return t.trim()
    }

    fun cleanText(input: String): String {
        var t = input.replace('\u3000', ' ').trim()
        t = t.trim { it in QUOTES }
        t = NUM_PREFIX.replaceFirst(t, "")
        t = t.trim { it in QUOTES }
        return normalizeSpacing(t)
    }

    private fun normalizePayload(obj: Any): List<Item> {
        var items: List<Any>? = null
        if (obj is JSONObject) {
            for (key in listOf("corrections", "items", "results", "cues", "data", "output")) {
                val v = obj.opt(key)
                if (v is JSONArray) {
                    items = (0 until v.length()).map { v.opt(it) }
                    break
                }
            }
            if (items == null) {
                val lists = obj.keys().asSequence().map { obj.opt(it) }.filterIsInstance<JSONArray>().toList()
                if (lists.size == 1) {
                    items = (0 until lists[0].length()).map { lists[0].opt(it) }
                } else if (obj.length() > 0 && obj.keys().asSequence().all { obj.opt(it) is String }) {
                    items = obj.keys().asSequence().map { JSONObject().put("id", it).put("text", obj.optString(it)) }.toList()
                }
            }
        } else if (obj is JSONArray) {
            items = (0 until obj.length()).map { obj.opt(it) }
        }
        if (items == null) throw IllegalArgumentException("unsupported JSON shape")
        val out = ArrayList<Item>()
        for (it in items) {
            when (it) {
                is String -> out.add(Item(null, cleanText(it)))
                is JSONObject -> {
                    var id: String? = null
                    for (k in listOf("id", "cueId", "cue_id", "index", "idx")) {
                        val v = it.opt(k)
                        if (v != null && v != JSONObject.NULL) {
                            id = v.toString()
                            break
                        }
                    }
                    var txt: Any? = null
                    for (k in listOf("text", "after", "corrected", "fixed", "correction", "t", "value")) {
                        val v = it.opt(k)
                        if (v != null && v != JSONObject.NULL) {
                            txt = v
                            break
                        }
                    }
                    if (txt == null) throw IllegalArgumentException("item has no text")
                    out.add(Item(id, cleanText(txt.toString())))
                }
                else -> throw IllegalArgumentException("unsupported item")
            }
        }
        return out
    }

    // ------------------------------------------------------------- validation
    private val NUM_RE = Regex("\\d+(?:[.,]\\d+)?%?")
    private val LATIN_RE = Regex("[A-Za-z]+")

    fun numbersSig(s: String): List<String> = NUM_RE.findAll(s).map { it.value }.toList()
    fun latinSig(s: String): List<String> = LATIN_RE.findAll(s).map { it.value.lowercase() }.toList()

    private fun isCjk(ch: Char): Boolean = (ch.code in 0x3400..0x9fff) || (ch.code in 0xf900..0xfaff)

    private fun content(s: String): String {
        val sb = StringBuilder()
        for (ch in s) {
            if (isCjk(ch) || ch in 'a'..'z' || ch in 'A'..'Z' || ch in '0'..'9') sb.append(ch)
        }
        return sb.toString()
    }

    private fun lcsLen(a: String, b: String): Int {
        if (a.isEmpty() || b.isEmpty()) return 0
        val w = b.length + 1
        val dp = IntArray(w)
        for (i in 1..a.length) {
            var prev = 0
            for (j in 1..b.length) {
                val tmp = dp[j]
                dp[j] = if (a[i - 1] == b[j - 1]) prev + 1 else max(dp[j], dp[j - 1])
                prev = tmp
            }
        }
        return dp[b.length]
    }

    fun contentRatio(before: String, after: String): Double {
        val cb = content(before)
        val ca = content(after)
        if (cb.isEmpty() && ca.isEmpty()) return 1.0
        if (cb.isEmpty() || ca.isEmpty()) return 0.0
        // Same formula as difflib.SequenceMatcher.ratio().
        return 2.0 * lcsLen(cb, ca) / (cb.length + ca.length)
    }

    /** Guards against content changes / numeric edits. Returns (ok, reason). */
    fun validateItem(before: String, after: String): Pair<Boolean, String> {
        if (after.isBlank()) return false to "empty"
        if (after.contains('\n') || after.contains('\r')) return false to "multiline"
        if (numbersSig(before) != numbersSig(after)) return false to "numbers changed"
        if (latinSig(before) != latinSig(after)) return false to "english changed"
        val lb = before.length
        val la = after.length
        if (la > lb + max(6, (lb * 0.6).toInt())) return false to "too long ($lb->$la)"
        if (la < lb - max(3, (lb * 0.35).toInt())) return false to "too short ($lb->$la)"
        val cb = content(before)
        val ca = content(after)
        if (ca.length < cb.length - 2) return false to "content removed (${cb.length}->${ca.length})"
        val ratio = contentRatio(before, after)
        val minRatio = when {
            cb.length <= 6 -> 0.75
            cb.length <= 8 -> 0.82
            else -> 0.85
        }
        if (ratio < minRatio) return false to "content changed (ratio ${"%.2f".format(ratio)})"
        return true to "ok"
    }

    /**
     * Parses a batch reply into items aligned 1:1 with [cues] (ids = expected ids).
     * Returns null when JSON parsing, item count or id mapping fails (batch fallback).
     */
    fun parseCorrections(text: String, cues: List<Pair<String, String>>): List<Item>? {
        val obj = extractJson(text) ?: return null
        val items = try {
            normalizePayload(obj)
        } catch (e: Exception) {
            return null
        }
        if (items.size != cues.size) return null
        val expectIds = cues.map { it.first }
        val gotIds = items.map { it.id }
        if (gotIds.any { it != null }) {
            if (gotIds.filterNotNull().toSet() == expectIds.toSet() && gotIds.size == expectIds.size) {
                val byId = items.associateBy { it.id ?: "" }
                return expectIds.map { Item(it, byId[it]?.text ?: "") }
            }
            // The model often renumbers a batch as c1..cN / 1..N; accept that exact sequence.
            val nums = gotIds.map { g ->
                val m = Regex("^[cCeE]?(\\d+)$").matchEntire(g ?: "")
                m?.groupValues?.get(1)?.toIntOrNull()
            }
            if (nums.all { it != null } && nums.filterNotNull().sorted() == (1..cues.size).toList()) {
                val byIdx = HashMap<Int, String>()
                for (i in items.indices) byIdx[nums[i]!!] = items[i].text
                return expectIds.indices.map { Item(expectIds[it], byIdx[it + 1] ?: "") }
            }
            return null
        }
        return expectIds.indices.map { Item(expectIds[it], items[it].text) }
    }

    /** Parses the one-cue fallback reply (plain text). Returns validated text or null. */
    fun parseLine(text: String, before: String): String? {
        val t0 = stripFences(stripThinking(text)).trim()
        if (t0.isEmpty()) return null
        val lines = t0.split('\n').map { it.trim() }.filter { it.isNotEmpty() }
        var t = lines.firstOrNull() ?: return null
        t = Regex("^(?:修正后|修改后|修正|校对后|校对|答案|结果|输出|答)\\s*[:：]\\s*").replace(t, "")
        t = cleanText(t)
        val (ok, _) = validateItem(before, t)
        if (!ok) return null
        return t
    }
}
