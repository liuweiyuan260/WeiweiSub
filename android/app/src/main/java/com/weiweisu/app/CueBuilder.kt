package com.weiweisu.app

import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Text -> cue split / align / merge pipeline, ported from the validated reference
 * implementation `weiweiSub/tests/asr_pipeline_ref.py`:
 *
 *  - split on hard sentence punctuation (。！？!?…), prefer soft punctuation (，、；：),
 *    balanced hard split of long clauses without cutting inside ASCII words/numbers;
 *  - align chars to model token timestamps via LCS (SequenceMatcher-like), falling
 *    back to proportional distribution when tokens/timestamps are unusable;
 *  - merge short fragments, split overly long cues, extend short cues for reading
 *    speed, enforce monotonic non-overlapping integer-millisecond times.
 */
data class CueOptions(
    val maxChars: Int = 18,
    val minChars: Int = 4,
    val mergeGapMs: Int = 250,
    val maxDurMs: Int = 6500,
    val minDurMs: Int = 650,
    val maxCps: Double = 9.0,
    val stripTrailingSoft: Boolean = true,
)

data class FinalCue(val start: Int, val end: Int, val text: String)

/** One VAD segment's ASR output, with segment-relative token timestamps (seconds). */
data class AsrSegmentResult(
    val text: String,
    val tokens: List<String>,
    val timestamps: List<Float>,
    val segStart: Float,
    val segEnd: Float,
    val lang: String = "",
)

object CueBuilder {
    private const val SENT_END = "。！？!?…"
    private const val SOFT_PUNCT = "，,、；;：:"
    private const val CLOSERS = "”’」』）)]】》〉\"'"
    private const val ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    private val PUNCT_SET: Set<Char> = "。！？!?…，,、；;：:\\.\\-—–~～\"'“”‘’（）()\\[\\]【】《》〈〉「」『』".toSet()
    private val SPECIALS = setOf("<s>", "</s>", "<pad>", "<unk>")

    private class RawCue(
        var text: String,
        var charTimes: FloatArray,
        var start: Float,
        var end: Float,
        var seg: Int = 0,
    )

    fun visibleLen(text: String): Int {
        var n = 0
        for (ch in text) {
            if (ch.isWhitespace() || ch in PUNCT_SET) continue
            n++
        }
        return n
    }

    private fun cutInWord(t: String, k: Int): Boolean {
        if (k <= 0 || k >= t.length) return false
        val a = t[k - 1]
        val b = t[k]
        if (a in ALNUM && b in ALNUM) return true
        if (a in ALNUM && (b == '.' || b == '%') && k + 1 < t.length && t[k + 1] in ALNUM) return true
        if ((a == '.' || a == '%') && b in ALNUM && k - 2 >= 0 && t[k - 2] in ALNUM) return true
        return false
    }

    private fun hardSplit(text: String, maxChars: Int): List<String> {
        val n = text.length
        if (n <= maxChars) return listOf(text)
        val parts = ceil(n.toDouble() / maxChars).toInt()
        val target = ceil(n.toDouble() / parts).toInt()
        val out = ArrayList<String>()
        var i = 0
        while (i < n) {
            if (n - i <= maxChars) {
                out.add(text.substring(i))
                break
            }
            val j = min(i + target, n)
            var k = j
            while (k > i + 1 && cutInWord(text, k)) k--
            var m = k
            while (m < n && text[m] in CLOSERS) m++
            if (m - i > maxChars) m = j
            if (m <= i) m = j
            out.add(text.substring(i, m))
            i = m
        }
        while (out.size >= 2 && out[out.size - 1].length <= 2 && out[out.size - 2].length + out[out.size - 1].length <= maxChars + 2) {
            out[out.size - 2] = out[out.size - 2] + out[out.size - 1]
            out.removeAt(out.size - 1)
        }
        return out
    }

    private fun splitSentence(sentence: String, maxChars: Int): List<String> {
        val s = sentence.trim()
        if (s.isEmpty()) return emptyList()
        val atoms = ArrayList<String>()
        var cur = StringBuilder()
        for (ch in s) {
            if (cur.isEmpty() && ch in CLOSERS && atoms.isNotEmpty()) {
                atoms[atoms.size - 1] = atoms[atoms.size - 1] + ch
                continue
            }
            cur.append(ch)
            if (ch in SOFT_PUNCT || ch in SENT_END) {
                atoms.add(cur.toString())
                cur = StringBuilder()
            }
        }
        if (cur.toString().trim().isNotEmpty()) atoms.add(cur.toString())

        val cues = ArrayList<String>()
        val buf = StringBuilder()
        for (rawAtom in atoms) {
            val atom = rawAtom.trim()
            if (atom.isEmpty()) continue
            if (atom.length > maxChars) {
                if (buf.isNotEmpty()) {
                    cues.add(buf.toString())
                    buf.setLength(0)
                }
                cues.addAll(hardSplit(atom, maxChars))
                continue
            }
            if (buf.length + atom.length <= maxChars) {
                buf.append(atom)
            } else {
                if (buf.isNotEmpty()) cues.add(buf.toString())
                buf.setLength(0)
                buf.append(atom)
            }
        }
        if (buf.isNotEmpty()) cues.add(buf.toString())
        return cues.map { it.trim() }.filter { it.isNotEmpty() }
    }

    private fun splitSentences(text: String): List<String> {
        val sents = ArrayList<String>()
        var cur = StringBuilder()
        for (ch in text) {
            if (cur.isEmpty() && ch in CLOSERS && sents.isNotEmpty()) {
                sents[sents.size - 1] = sents[sents.size - 1] + ch
                continue
            }
            cur.append(ch)
            if (ch in SENT_END) {
                sents.add(cur.toString())
                cur = StringBuilder()
            }
        }
        if (cur.toString().trim().isNotEmpty()) sents.add(cur.toString())
        return sents.map { it.trim() }.filter { it.isNotEmpty() }
    }

    fun splitText(text: String, maxChars: Int): List<String> {
        val cleaned = text.replace(Regex("\\s+"), " ").trim()
        if (cleaned.isEmpty()) return emptyList()
        val cues = ArrayList<String>()
        for (s in splitSentences(cleaned)) cues.addAll(splitSentence(s, maxChars))
        return cues.map { c ->
            if (c.isNotEmpty() && c.last() in SOFT_PUNCT) c.dropLast(1).trimEnd() else c
        }.filter { it.isNotEmpty() }
    }

    private fun isSpecialToken(tok: String): Boolean =
        (tok.startsWith("<|") && tok.endsWith("|>")) || tok in SPECIALS

    /**
     * Per-character start times for [segText]. Uses token timestamps when they
     * cover the text (LCS match ratio >= 0.6), proportional allocation otherwise.
     * Returns (charTimes, mode).
     */
    fun buildCharTimes(
        segText: String,
        tokens: List<String>,
        timestamps: List<Float>,
        segStart: Float,
        segEnd: Float,
    ): Pair<FloatArray, String> {
        val n = segText.length
        if (n == 0) return FloatArray(0) to "proportional"
        val fallback = FloatArray(n) { segStart + (segEnd - segStart) * (it.toFloat() / n) }
        if (tokens.isEmpty() || timestamps.isEmpty()) return fallback to "proportional"

        // Filter special tokens, pairing each with its timestamp (when present).
        val pair = ArrayList<Pair<String, Float?>>()
        for (i in tokens.indices) {
            val t = tokens[i]
            if (isSpecialToken(t)) continue
            pair.add(t to (if (i < timestamps.size) timestamps[i] else null))
        }
        if (pair.isEmpty()) return fallback to "proportional"

        val dur = segEnd - segStart
        val nums = timestamps.filter { it.isFinite() }
        val shift = if (nums.isNotEmpty() && nums.max() <= dur + 1.0f) segStart else 0f

        val tokChars = StringBuilder()
        val tokTimes = ArrayList<Float>()
        for (i in pair.indices) {
            val t = pair[i].first
            val ts = pair[i].second ?: continue
            val t0 = shift + ts
            var next: Float? = null
            for (k in i + 1 until pair.size) {
                val v = pair[k].second
                if (v != null) {
                    next = v
                    break
                }
            }
            val t1Raw = if (next != null) shift + next else max(segEnd, t0 + 0.08f)
            var t1 = t1Raw
            var s0 = t0
            if (t1 <= s0) t1 = s0 + 0.08f
            if (segEnd > segStart) {
                s0 = s0.coerceIn(segStart, segEnd)
                t1 = t1.coerceIn(s0 + 0.04f, max(segEnd, s0 + 0.04f))
            }
            val chars = t.filter { !it.isWhitespace() }
            for ((k, ch) in chars.withIndex()) {
                tokChars.append(ch)
                tokTimes.add(s0 + (t1 - s0) * (k.toFloat() / chars.length))
            }
        }
        if (tokChars.isEmpty()) return fallback to "proportional"

        val tokStr = tokChars.toString()
        // LCS alignment between token characters and the segment text.
        val aLen = tokStr.length
        val bLen = n
        val w = bLen + 1
        val dp = IntArray((aLen + 1) * w)
        for (i in 1..aLen) {
            val ai = tokStr[i - 1]
            for (j in 1..bLen) {
                dp[i * w + j] = if (ai == segText[j - 1]) dp[(i - 1) * w + (j - 1)] + 1
                else max(dp[(i - 1) * w + j], dp[i * w + (j - 1)])
            }
        }
        val matches = ArrayList<IntArray>()
        var i = aLen
        var j = bLen
        while (i > 0 && j > 0) {
            if (tokStr[i - 1] == segText[j - 1]) {
                matches.add(intArrayOf(i - 1, j - 1))
                i--
                j--
            } else if (dp[(i - 1) * w + j] >= dp[i * w + (j - 1)]) {
                i--
            } else {
                j--
            }
        }
        matches.reverse()
        val matched = matches.size
        if (matched < 0.6 * min(aLen, bLen)) return fallback to "proportional"

        val out = FloatArray(n) { Float.NaN }
        for (m in matches) out[m[1]] = tokTimes[m[0]]
        var lastIdx = -1
        var lastT = segStart
        for (k in 0 until n) {
            if (!out[k].isNaN()) {
                lastIdx = k
                lastT = out[k]
                continue
            }
            var nextIdx = k + 1
            while (nextIdx < n && out[nextIdx].isNaN()) nextIdx++
            val nextT = if (nextIdx < n) out[nextIdx] else segEnd
            val span = (nextIdx - lastIdx).coerceAtLeast(1)
            out[k] = lastT + (nextT - lastT) * ((k - lastIdx).toFloat() / span)
        }
        for (k in 0 until n) {
            if (out[k] < segStart) out[k] = segStart
            if (out[k] > segEnd) out[k] = segEnd
            if (k > 0 && out[k] < out[k - 1]) out[k] = out[k - 1]
        }
        return out to "tokens"
    }

    private fun findCueSpans(segText: String, cueTexts: List<String>): List<Pair<Int, Int>> {
        val spans = ArrayList<Pair<Int, Int>>()
        var cur = 0
        for (ct in cueTexts) {
            val idx = segText.indexOf(ct, cur)
            if (idx < 0) return emptyList()
            spans.add(idx to (idx + ct.length))
            cur = idx + ct.length
        }
        return spans
    }

    private fun buildSegmentCues(
        segTextRaw: String,
        tokens: List<String>,
        timestamps: List<Float>,
        segStart: Float,
        segEnd: Float,
        opts: CueOptions,
        modelHasTs: Boolean,
    ): List<RawCue> {
        val segText = segTextRaw.replace(Regex("\\s+"), " ").trim()
        val cueTexts = splitText(segText, opts.maxChars)
        if (cueTexts.isEmpty()) return emptyList()
        var mode = "proportional"
        var charTimes: FloatArray
        if (modelHasTs) {
            val (ct, m) = buildCharTimes(segText, tokens, timestamps, segStart, segEnd)
            charTimes = ct
            mode = m
        } else {
            val (ct, m) = buildCharTimes(segText, emptyList(), emptyList(), segStart, segEnd)
            charTimes = ct
            mode = m
        }
        var spans = findCueSpans(segText, cueTexts)
        if (spans.isEmpty()) {
            val total = cueTexts.sumOf { max(1, it.length) }
            var acc = 0
            val tmp = ArrayList<Pair<Int, Int>>()
            for (c in cueTexts) {
                val a = Math.round(segText.length * acc.toDouble() / total).toInt()
                acc += max(1, c.length)
                val b = Math.round(segText.length * acc.toDouble() / total).toInt()
                val aa = min(a, max(0, segText.length - 1))
                tmp.add(aa to max(aa + 1, min(b, segText.length)))
            }
            spans = tmp
            mode = "proportional"
        }
        val out = ArrayList<RawCue>()
        for ((idx, span) in spans.withIndex()) {
            val (a, b) = span
            val ct = cueTexts[idx]
            val ctTimes = if (b <= charTimes.size) charTimes.copyOfRange(a, b) else FloatArray(0)
            val end = if (idx + 1 < spans.size) {
                val ns = spans[idx + 1].first
                if (ns < charTimes.size) charTimes[ns] else segEnd
            } else segEnd
            val start = if (ctTimes.isNotEmpty()) ctTimes[0] else segStart
            var e = end
            if (e <= start) e = if (segEnd > start) min(segEnd, start + 0.25f) else start + 0.25f
            out.add(RawCue(ct, ctTimes, start, e, 0))
        }
        return out
    }

    private fun endsSentence(t: String): Boolean {
        val s = t.trimEnd().trimEnd { it in CLOSERS }
        return s.isNotEmpty() && s.last() in SENT_END
    }

    private fun mergeShortCues(cues: MutableList<RawCue>, opts: CueOptions): MutableList<RawCue> {
        var i = 0
        while (i < cues.size - 1) {
            val a = cues[i]
            val b = cues[i + 1]
            val gapMs = (b.start - a.end) * 1000f
            val combText = a.text + b.text
            val durMs = (b.end - a.start) * 1000f
            val shortA = visibleLen(a.text) < opts.minChars
            val shortB = visibleLen(b.text) < opts.minChars
            val okLen = combText.length <= opts.maxChars
            val okTime = gapMs <= opts.mergeGapMs && durMs <= opts.maxDurMs
            if ((shortA || shortB) && okLen && okTime) {
                a.text = combText
                a.charTimes = a.charTimes + b.charTimes
                a.end = b.end
                cues.removeAt(i + 1)
            } else {
                i++
            }
        }
        return cues
    }

    private fun splitLongCues(cues: List<RawCue>, opts: CueOptions): MutableList<RawCue> {
        val out = ArrayList<RawCue>()
        for (c in cues) {
            val durMs = (c.end - c.start) * 1000f
            if (durMs <= opts.maxDurMs || c.text.length < 6) {
                out.add(c)
                continue
            }
            val text = c.text
            val n = text.length
            val lo = (n * 0.3).toInt()
            val hi = max(lo + 1, (n * 0.7).toInt())
            var best: Int? = null
            for (j in lo..min(hi, n - 2)) {
                if (j - 1 >= 0 && text[j - 1] in (SOFT_PUNCT + SENT_END)) {
                    best = j
                    break
                }
            }
            var cut = best ?: (n / 2)
            if (cut <= 0 || cut >= n) cut = n / 2
            val ct = c.charTimes
            var tSplit = if (ct.isNotEmpty() && cut < ct.size) ct[cut]
            else c.start + (c.end - c.start) * cut / n
            tSplit = tSplit.coerceIn(c.start + 0.2f, max(c.start + 0.2f, c.end - 0.2f))
            var leftText = text.substring(0, cut).trim()
            val rightText = text.substring(cut).trim()
            if (leftText.isNotEmpty() && leftText.last() in SOFT_PUNCT) leftText = leftText.dropLast(1).trimEnd()
            val lt = if (cut <= ct.size) ct.copyOfRange(0, cut) else FloatArray(0)
            val rt = if (cut <= ct.size) ct.copyOfRange(cut, ct.size) else FloatArray(0)
            if (leftText.isNotEmpty()) out.add(RawCue(leftText, lt, c.start, tSplit, c.seg))
            if (rightText.isNotEmpty()) out.add(RawCue(rightText, rt, tSplit, c.end, c.seg))
        }
        return out
    }

    private fun enforceTiming(cues: List<RawCue>, opts: CueOptions, audioEnd: Float?): List<FinalCue> {
        if (cues.isEmpty()) return emptyList()
        val n = cues.size
        val starts = FloatArray(n) { max(0f, cues[it].start) }
        val ends = FloatArray(n) { max(cues[it].start + 0.08f, cues[it].end) }
        for (i in 0 until n) {
            val chars = max(1, visibleLen(cues[i].text))
            val want = max(opts.minDurMs / 1000.0, chars / max(0.1, opts.maxCps)).toFloat()
            if (ends[i] - starts[i] < want) {
                val limit = if (i + 1 < n) starts[i + 1] else (audioEnd ?: 1e9f)
                ends[i] = min(max(ends[i], starts[i] + want), max(starts[i] + 0.08f, limit))
            }
        }
        val out = ArrayList<FinalCue>()
        var prevEnd = 0
        for (i in 0 until n) {
            var s = Math.round(starts[i] * 1000f)
            var e = Math.round(ends[i] * 1000f)
            if (s < prevEnd) s = prevEnd
            if (e < s + 80) e = s + 80
            out.add(FinalCue(s, e, cues[i].text))
            prevEnd = e
        }
        return out
    }

    /** Builds final cues from per-segment ASR results (in segment order). */
    fun build(segments: List<AsrSegmentResult>, opts: CueOptions, audioEndSec: Float, modelHasTs: Boolean): List<FinalCue> {
        val all = ArrayList<RawCue>()
        for ((idx, seg) in segments.withIndex()) {
            val raw = buildSegmentCues(seg.text, seg.tokens, seg.timestamps, seg.segStart, seg.segEnd, opts, modelHasTs)
            for (c in raw) c.seg = idx
            all.addAll(raw.filter { it.text.isNotBlank() })
        }
        var cues: MutableList<RawCue> = mergeShortCues(all, opts)
        cues = splitLongCues(cues, opts)
        return enforceTiming(cues, opts, audioEndSec)
    }
}
