package com.weiweisu.app

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToInt

data class StyleSpec(
    val font: String = "sans",
    val fontSize: Double = 46.0,
    val bold: Boolean = true,
    val textColor: String = "#FFFFFF",
    val outlineColor: String = "#000000",
    val outlineWidth: Double = 3.0,
    val shadow: Double = 1.0,
    /** Text glyph opacity, 1.0 = fully opaque. Kept separate from the background box opacity. */
    val textOpacity: Double = 1.0,
    val bgEnabled: Boolean = false,
    val bgColor: String = "#000000",
    val bgOpacity: Double = 0.55,
    val position: String = "bottom",
    val marginV: Double = 56.0,
    val align: String = "center",
    val maxWidth: Double = 84.0,
    val lineHeight: Double = 1.25,
) {
    companion object {
        fun fromJson(o: JSONObject?): StyleSpec {
            if (o == null) return StyleSpec()
            val d = StyleSpec()
            return StyleSpec(
                font = JsonUtil.optString(o, "font", d.font),
                fontSize = JsonUtil.optDouble(o, "fontSize", d.fontSize),
                bold = JsonUtil.optBoolean(o, "bold", d.bold),
                textColor = JsonUtil.optString(o, "textColor", d.textColor),
                outlineColor = JsonUtil.optString(o, "outlineColor", d.outlineColor),
                outlineWidth = JsonUtil.optDouble(o, "outlineWidth", d.outlineWidth),
                shadow = JsonUtil.optDouble(o, "shadow", d.shadow),
                textOpacity = JsonUtil.optDouble(o, "textOpacity", d.textOpacity),
                bgEnabled = JsonUtil.optBoolean(o, "bgEnabled", d.bgEnabled),
                bgColor = JsonUtil.optString(o, "bgColor", d.bgColor),
                bgOpacity = JsonUtil.optDouble(o, "bgOpacity", d.bgOpacity),
                position = JsonUtil.optString(o, "position", d.position).ifBlank { d.position },
                marginV = JsonUtil.optDouble(o, "marginV", d.marginV),
                align = JsonUtil.optString(o, "align", d.align).ifBlank { d.align },
                maxWidth = JsonUtil.optDouble(o, "maxWidth", d.maxWidth),
                lineHeight = JsonUtil.optDouble(o, "lineHeight", d.lineHeight),
            )
        }
    }
}

data class Cue(
    val id: String,
    val start: Int,
    val end: Int,
    val text: String,
    val speaker: String? = null,
)

object Cues {
    fun parse(arr: JSONArray?): List<Cue> {
        if (arr == null) return emptyList()
        val out = ArrayList<Cue>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = JsonUtil.optString(o, "id").ifBlank { "c${i + 1}" }
            val start = JsonUtil.optInt(o, "start", 0).coerceAtLeast(0)
            val end = JsonUtil.optInt(o, "end", start + 1000).coerceAtLeast(start)
            val text = JsonUtil.optString(o, "text").trim()
            val speaker = JsonUtil.optString(o, "speaker").ifBlank { null }
            out.add(Cue(id, start, end, text, speaker))
        }
        return out
    }

    fun toJson(cues: List<FinalCue>): JSONArray {
        val arr = JSONArray()
        for ((i, c) in cues.withIndex()) {
            arr.put(JSONObject().put("id", "c${i + 1}").put("start", c.start).put("end", c.end).put("text", c.text))
        }
        return arr
    }
}

/** ASS generation shared by burn-in and the .ass export. */
object Ass {
    /**
     * libass renders ASS `Fontsize` noticeably smaller than a CSS font-size in em:
     * measured on Android (Noto Sans CJK SC), a burnt font of N px is ~0.69 * N em,
     * so the same numeric font size looked ~45% smaller in the video than in the
     * WebView preview. Multiply the ASS font size by 1/0.69 so "what you see in the
     * preview" (CSS em size) is what gets burnt. Outline/margin/padding values remain
     * in 1080p design pixels and are unaffected.
     */
    private const val LIBASS_FONT_SCALE = 1.45

    /**
     * Font names that exist on Android (Noto CJK family) and that fontconfig inside
     * ffmpeg-kit can resolve. Unavailable families fall back to the sans face.
     */
    fun fontName(family: String): String = when (family.lowercase()) {
        "serif" -> "Noto Serif CJK SC"
        "mono" -> "Noto Sans Mono CJK SC"
        "round" -> "Noto Sans CJK SC"
        else -> "Noto Sans CJK SC"
    }

    private fun rgb(hex: String): Triple<Int, Int, Int> {
        var s = hex.trim().removePrefix("#")
        if (s.length == 8) s = s.substring(2) // AARRGGBB -> RRGGBB
        if (s.length == 3) s = s.map { "$it$it" }.joinToString("")
        return try {
            val v = s.toInt(16)
            Triple((v shr 16) and 0xFF, (v shr 8) and 0xFF, v and 0xFF)
        } catch (e: Exception) {
            Triple(255, 255, 255)
        }
    }

    /** ASS stores colours as &HAABBGGRR (alpha 00 = opaque, FF = transparent). */
    private fun assColor(hex: String, alpha: Int = 0): String {
        val (r, g, b) = rgb(hex)
        return "&H%02X%02X%02X%02X".format(alpha.coerceIn(0, 255), b, g, r)
    }

    fun escapeText(s: String): String {
        val sb = StringBuilder(s.length + 8)
        for (ch in s) {
            when (ch) {
                '\\' -> sb.append("\\\\")
                '{' -> sb.append("\\{")
                '}' -> sb.append("\\}")
                '\r' -> {}
                '\n' -> sb.append("\\N")
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun ts(ms: Int): String {
        val t = ms.coerceAtLeast(0)
        val h = t / 3600000
        val m = (t % 3600000) / 60000
        val s = (t % 60000) / 1000
        val cs = (t % 1000) / 10
        return "%d:%02d:%02d.%02d".format(h, m, s, cs)
    }

    /**
     * Builds a complete ASS script.
     *
     * [videoWidth]/[videoHeight] set PlayResX/PlayResY to the real video canvas, so
     * the 1080p-based design values (fontSize, marginV) are scaled by height/1080
     * and marginV/maxWidth adapt to portrait/landscape correctly. For .ass export
     * pass 1920x1080 and scale=1.
     */
    fun build(cues: List<Cue>, style: StyleSpec, title: String = "", videoWidth: Int = 1920, videoHeight: Int = 1080): String {
        val pw = if (videoWidth > 0) videoWidth else 1920
        val ph = if (videoHeight > 0) videoHeight else 1080
        val scale = ph / 1080.0
        // Design font size in 1080p pixels (also used for the box padding so the box
        // stays proportional to the CSS preview); ASS Fontsize is compensated for
        // libass' smaller glyph metrics.
        val designFont = max(8.0, style.fontSize * scale)
        val fontSize = max(8.0, designFont * LIBASS_FONT_SCALE)
        val outlineWidth = max(0.0, style.outlineWidth * scale)
        val shadowWidth = max(0.0, style.shadow * scale)
        val marginV = max(0.0, style.marginV * scale)
        val sideMargin = (pw * ((100.0 - style.maxWidth.coerceIn(20.0, 100.0)) / 200.0)).roundToInt().coerceAtLeast(0)
        val align = alignment(style.position, style.align)
        val textAlpha = ((1.0 - style.textOpacity.coerceIn(0.0, 1.0)) * 255.0).roundToInt()
        val primary = assColor(style.textColor, textAlpha)
        val bgAlpha = ((1.0 - style.bgOpacity.coerceIn(0.0, 1.0)) * 255.0).roundToInt()
        val borderStyle: Int
        val outline: Double
        val shadow: Double
        val outlineCol: String
        val backCol: String
        if (style.bgEnabled) {
            // ASS BorderStyle=3 ("opaque box") uses OutlineColour for the box fill and
            // Outline as the box padding; BackColour only affects the shadow. The old
            // code put the box colour in BackColour and set Outline=0, which made
            // libass draw NO box at all (text looked washed-out/transparent over busy
            // footage). Keep the box padding proportional to the font size so the
            // preview (CSS box) and the burnt frame match.
            borderStyle = 3
            outline = max(3.0, 0.14 * designFont)
            shadow = 0.0
            outlineCol = assColor(style.bgColor, bgAlpha)
            backCol = assColor("#000000", 140)
        } else {
            borderStyle = 1
            outline = outlineWidth
            shadow = shadowWidth
            outlineCol = assColor(style.outlineColor, 0)
            backCol = assColor("#000000", 140)
        }
        val font = fontName(style.font)
        val bold = if (style.bold) -1 else 0
        val sb = StringBuilder()
        sb.append("[Script Info]\n")
        sb.append("; Generated by WeiweiSub\n")
        sb.append("Title: ").append(title.ifBlank { "WeiweiSub" }.replace("\n", " ")).append("\n")
        sb.append("ScriptType: v4.00+\n")
        sb.append("WrapStyle: 0\n")
        sb.append("ScaledBorderAndShadow: yes\n")
        sb.append("YCbCr Matrix: TV.709\n")
        sb.append("PlayResX: ").append(pw).append("\n")
        sb.append("PlayResY: ").append(ph).append("\n")
        sb.append("Collisions: Normal\n")
        sb.append("\n[V4+ Styles]\n")
        sb.append("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n")
        sb.append("Style: Default,").append(font).append(',')
            .append("%.1f".format(fontSize)).append(',')
            .append(primary).append(',')
            .append(primary).append(',')
            .append(outlineCol).append(',')
            .append(backCol).append(',')
            .append(bold).append(",0,0,0,100,100,0,0,")
            .append(borderStyle).append(',')
            .append("%.1f".format(outline)).append(',')
            .append("%.1f".format(shadow)).append(',')
            .append(align).append(',')
            .append(sideMargin).append(',').append(sideMargin).append(',')
            .append("%.0f".format(marginV)).append(",1\n")
        sb.append("\n[Events]\n")
        sb.append("Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
        for (c in cues.sortedBy { it.start }) {
            val text = escapeText(c.text.ifBlank { " " })
            sb.append("Dialogue: 0,").append(ts(c.start)).append(',').append(ts(c.end)).append(",Default,,0,0,0,,").append(text).append("\n")
        }
        return sb.toString()
    }

    private fun alignment(position: String, align: String): Int {
        val base = when (position.lowercase()) {
            "top" -> 6
            "center", "middle" -> 3
            else -> 0
        }
        val col = when (align.lowercase()) {
            "left" -> 1
            "right" -> 3
            else -> 2
        }
        return base + col
    }
}

/** SRT / VTT / ASS / TXT / LRC generation. */
object Exporter {
    fun build(
        format: String,
        cues: List<Cue>,
        style: StyleSpec,
        title: String,
        includeTimestamps: Boolean,
        includeSpeakers: Boolean,
        videoWidth: Int = 1920,
        videoHeight: Int = 1080,
    ): String {
        val sorted = cues.sortedBy { it.start }
        fun withSpeaker(c: Cue): String {
            val sp = c.speaker
            return if (includeSpeakers && !sp.isNullOrBlank()) "$sp: ${c.text}" else c.text
        }
        return when (format.lowercase()) {
            "srt" -> buildSrt(sorted, ::withSpeaker)
            "vtt" -> buildVtt(sorted, ::withSpeaker)
            "ass" -> {
                val styled = sorted.map { c ->
                    val sp = c.speaker
                    c.copy(text = if (includeSpeakers && !sp.isNullOrBlank()) "$sp: ${c.text}" else c.text)
                }
                Ass.build(styled, style, title, videoWidth, videoHeight)
            }
            "txt" -> buildTxt(sorted, includeTimestamps, includeSpeakers)
            "lrc" -> buildLrc(sorted, includeSpeakers, includeTimestamps, title)
            else -> throw IllegalArgumentException("不支持的导出格式：$format")
        }
    }

    private fun srtTs(ms: Int): String {
        val t = ms.coerceAtLeast(0)
        val h = t / 3600000
        val m = (t % 3600000) / 60000
        val s = (t % 60000) / 1000
        val milli = t % 1000
        return "%02d:%02d:%02d,%03d".format(h, m, s, milli)
    }

    private fun vttTs(ms: Int): String = srtTs(ms).replace(',', '.')

    private fun buildSrt(cues: List<Cue>, textOf: (Cue) -> String): String {
        val sb = StringBuilder()
        for ((i, c) in cues.withIndex()) {
            sb.append(i + 1).append('\n')
            sb.append(srtTs(c.start)).append(" --> ").append(srtTs(c.end)).append('\n')
            sb.append(textOf(c).trim()).append('\n')
            if (i != cues.lastIndex) sb.append('\n')
        }
        return sb.toString()
    }

    private fun buildVtt(cues: List<Cue>, textOf: (Cue) -> String): String {
        val sb = StringBuilder("WEBVTT\n\n")
        for (c in cues) {
            sb.append(vttTs(c.start)).append(" --> ").append(vttTs(c.end)).append('\n')
            sb.append(textOf(c).trim()).append("\n\n")
        }
        return sb.toString()
    }

    private fun buildTxt(cues: List<Cue>, includeTimestamps: Boolean, includeSpeakers: Boolean): String {
        val sb = StringBuilder()
        for (c in cues) {
            val line = StringBuilder()
            if (includeTimestamps) {
                val t = c.start.coerceAtLeast(0)
                val m = t / 60000
                val s = (t % 60000) / 1000
                line.append("[%02d:%02d] ".format(m, s))
            }
            val sp = c.speaker
            if (includeSpeakers && !sp.isNullOrBlank()) line.append(sp).append(": ")
            line.append(c.text.trim())
            sb.append(line).append('\n')
        }
        return sb.toString()
    }

    private fun buildLrc(cues: List<Cue>, includeSpeakers: Boolean, includeTimestamps: Boolean, title: String): String {
        val sb = StringBuilder()
        if (title.isNotBlank()) sb.append("[ti:").append(title.replace("\n", " ")).append("]\n")
        for (c in cues) {
            val t = c.start.coerceAtLeast(0)
            val m = t / 60000
            val s = (t % 60000) / 1000
            val cs = (t % 1000) / 10
            val sp = c.speaker
            val text = if (includeSpeakers && !sp.isNullOrBlank()) "$sp: ${c.text.trim()}" else c.text.trim()
            sb.append("[%02d:%02d.%02d]".format(m, s, cs)).append(text).append('\n')
        }
        return sb.toString()
    }

    fun extension(format: String): String = when (format.lowercase()) {
        "srt", "vtt", "ass", "txt", "lrc" -> format.lowercase()
        else -> throw IllegalArgumentException("不支持的导出格式：$format")
    }

    /**
     * MIME used for the MediaStore Downloads row.
     *
     * Android MediaProvider picks the allowed directory from the MIME type:
     * subtitle MIME types (`application/x-subrip`, `text/vtt`, ...) are routed
     * to Movies/Music and rejected under Download/. Using `text/plain` lets the
     * insert succeed, BUT FileUtils.splitFileName() then force-appends `.txt`
     * to any display name whose extension does not match the MIME — a request
     * for `foo.srt` becomes `foo.srt.txt` (observed on API 30 and on Huawei).
     *
     * `application/octet-stream` is accepted for Download/, has no extension
     * mapping in MimeTypeMap, and therefore preserves the requested display
     * name (`foo.srt`, `foo.vtt`, `foo.ass`, `foo.lrc`). `txt` keeps
     * `text/plain` so it matches `.txt`. The real subtitle MIME for opening /
     * sharing is derived from the file extension (Outputs.mimeFor / Mime.forName).
     */
    fun mime(format: String): String = when (format.lowercase()) {
        "txt" -> "text/plain"
        else -> "application/octet-stream"
    }
}
