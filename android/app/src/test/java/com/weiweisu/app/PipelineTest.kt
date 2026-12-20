package com.weiweisu.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** JVM unit tests for the pure-Kotlin parts of the Android pipeline (no Android framework needed). */
class CueBuilderTest {
    @Test
    fun splitTextKeepsSentencesAndSplitsAtSoftPunctuation() {
        val text = "今天天气真不错，我们一起去公园玩吧。我们明天再讨论这个问题。"
        val cues = CueBuilder.splitText(text, 18)
        assertEquals(listOf("今天天气真不错，我们一起去公园玩吧。", "我们明天再讨论这个问题。"), cues)
    }

    @Test
    fun splitTextHardSplitsLongClausesBalanced() {
        val text = "一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十"
        val cues = CueBuilder.splitText(text, 18)
        assertEquals(2, cues.size)
        assertTrue(cues.all { it.length <= 18 })
        assertEquals(text, cues.joinToString(""))
    }

    @Test
    fun splitTextDoesNotCutInsideAsciiWord() {
        val text = "这是一个非常长的hello world测试文本需要被合理切分"
        val cues = CueBuilder.splitText(text, 12)
        assertTrue(cues.all { it.length <= 13 })
        assertTrue(cues.none { it.endsWith("hel") || it.startsWith("lo") })
        assertEquals(text.replace(" ", ""), cues.joinToString("").replace(" ", ""))
    }

    @Test
    fun proportionalCharTimes() {
        val (times, mode) = CueBuilder.buildCharTimes("你好世界", emptyList(), emptyList(), 0f, 2f)
        assertEquals("proportional", mode)
        assertEquals(4, times.size)
        assertEquals(0f, times[0], 0.001f)
        assertEquals(0.5f, times[1], 0.001f)
        assertEquals(1.0f, times[2], 0.001f)
        assertEquals(1.5f, times[3], 0.001f)
    }

    @Test
    fun tokenTimestampsDriveCharTimes() {
        val (times, mode) = CueBuilder.buildCharTimes("你好世界", listOf("你", "好", "世", "界"), listOf(0f, 0.5f, 1.0f, 1.5f), 0f, 2f)
        assertEquals("tokens", mode)
        assertEquals(0f, times[0], 0.01f)
        assertEquals(0.5f, times[1], 0.01f)
        assertEquals(1.0f, times[2], 0.01f)
        assertEquals(1.5f, times[3], 0.01f)
    }

    @Test
    fun partialTokenTimestampsInterpolateTail() {
        val (times, mode) = CueBuilder.buildCharTimes("你好世界", listOf("你", "好"), listOf(0f, 1.0f), 0f, 2f)
        assertEquals("tokens", mode)
        assertEquals(0f, times[0], 0.01f)
        assertEquals(1.0f, times[1], 0.01f)
        assertTrue(times[2] > 1.0f && times[2] < 2.0f)
        assertTrue(times[3] > times[2] && times[3] <= 2.0f)
    }

    @Test
    fun unusableTokensFallBackToProportional() {
        val (_, mode) = CueBuilder.buildCharTimes("你好世界", listOf("abc"), listOf(0f), 0f, 2f)
        assertEquals("proportional", mode)
    }

    @Test
    fun singleSegmentProducesOneCueWithSegmentBounds() {
        val seg = AsrSegmentResult("大家好，欢迎来到本期节目。", emptyList(), emptyList(), 0f, 3f)
        val cues = CueBuilder.build(listOf(seg), CueOptions(maxChars = 18), 3f, false)
        assertEquals(1, cues.size)
        assertEquals("大家好，欢迎来到本期节目。", cues[0].text)
        assertEquals(0, cues[0].start)
        assertEquals(3000, cues[0].end)
    }

    @Test
    fun twoSentencesSplitAtSentenceBoundaryWithProportionalTimes() {
        val seg = AsrSegmentResult("欢迎大家。今天聊聊AI。", emptyList(), emptyList(), 0f, 4f)
        val cues = CueBuilder.build(listOf(seg), CueOptions(maxChars = 18), 4f, false)
        assertEquals(2, cues.size)
        assertEquals("欢迎大家。", cues[0].text)
        assertEquals("今天聊聊AI。", cues[1].text)
        assertEquals(0, cues[0].start)
        assertEquals(1667, cues[0].end)
        assertEquals(1667, cues[1].start)
        assertEquals(4000, cues[1].end)
    }

    @Test
    fun shortFragmentIsMergedWithNextCue() {
        val segs = listOf(
            AsrSegmentResult("嗯。", emptyList(), emptyList(), 0f, 0.5f),
            AsrSegmentResult("大家好欢迎来到本期节目。", emptyList(), emptyList(), 0.6f, 3.0f),
        )
        val cues = CueBuilder.build(segs, CueOptions(maxChars = 18), 3f, false)
        assertEquals(1, cues.size)
        assertEquals("嗯。大家好欢迎来到本期节目。", cues[0].text)
        assertEquals(0, cues[0].start)
        assertEquals(3000, cues[0].end)
    }

    @Test
    fun longCueIsSplitAtPunctuation() {
        // One sentence with an internal soft comma; maxChars forces two cues.
        val seg = AsrSegmentResult("今天天气真不错，我们一起去公园玩吧。", emptyList(), emptyList(), 0f, 6f)
        val cues = CueBuilder.build(listOf(seg), CueOptions(maxChars = 12), 6f, false)
        assertEquals(2, cues.size)
        assertEquals("今天天气真不错", cues[0].text)
        assertEquals("我们一起去公园玩吧。", cues[1].text)
        assertTrue(cues[0].end <= cues[1].start)
    }

    @Test
    fun overlappingSegmentsAreMadeMonotonic() {
        val segs = listOf(
            AsrSegmentResult("大家好欢迎来到本期节目。", emptyList(), emptyList(), 0f, 2f),
            AsrSegmentResult("我们明天再讨论这个问题。", emptyList(), emptyList(), 1.5f, 3f),
        )
        val cues = CueBuilder.build(segs, CueOptions(maxChars = 18), 3f, false)
        assertEquals(2, cues.size)
        assertTrue(cues[1].start >= cues[0].end)
        assertTrue(cues[1].end > cues[1].start)
    }

    @Test
    fun noDefaultSpeakerIsAttached() {
        // v1 has no speaker diarization: FinalCue carries only start/end/text, and every
        // exporter only prefixes a speaker when includeSpeakers=true and the cue has one.
        val cues = CueBuilder.build(
            listOf(AsrSegmentResult("大家好。", emptyList(), emptyList(), 0f, 1f)),
            CueOptions(), 1f, false,
        )
        assertEquals("大家好。", cues[0].text)
        val ass = Ass.build(cues.map { Cue("c1", it.start, it.end, it.text) }, StyleSpec(), "", 1920, 1080)
        assertFalse(ass.contains("S1"))
        assertFalse(Exporter.build("srt", cues.map { Cue("c1", it.start, it.end, it.text) }, StyleSpec(), "", false, false).contains("S1:"))
    }
}

class SubtitleExportTest {
    private val cues = listOf(
        Cue("c1", 1000, 2500, "大家好，欢迎来到本期节目。"),
        Cue("c2", 3661500, 3663000, "我们下期再见。"),
    )

    @Test
    fun srtFormat() {
        val srt = Exporter.build("srt", cues, StyleSpec(), "demo", false, false)
        assertTrue(srt.startsWith("1\n00:00:01,000 --> 00:00:02,500\n大家好，欢迎来到本期节目。\n"))
        assertTrue(srt.contains("2\n01:01:01,500 --> 01:01:03,000\n我们下期再见。"))
    }

    @Test
    fun vttFormat() {
        val vtt = Exporter.build("vtt", cues, StyleSpec(), "demo", false, false)
        assertTrue(vtt.startsWith("WEBVTT\n\n"))
        assertTrue(vtt.contains("00:00:01.000 --> 00:00:02.500\n大家好，欢迎来到本期节目。\n"))
    }

    @Test
    fun txtPlainDoesNotPrefixSpeakerOrTimestampByDefault() {
        val txt = Exporter.build("txt", cues, StyleSpec(), "demo", false, false)
        assertEquals("大家好，欢迎来到本期节目。\n我们下期再见。\n", txt)
    }

    @Test
    fun txtTimestampAndSpeakerOnlyWhenRequested() {
        val withTs = Exporter.build("txt", cues, StyleSpec(), "demo", true, false)
        assertTrue(withTs.startsWith("[00:01] 大家好，欢迎来到本期节目。\n[61:01] 我们下期再见。\n"))
        val spoken = cues.map { it.copy(speaker = "S1") }
        val withSp = Exporter.build("txt", spoken, StyleSpec(), "demo", false, true)
        assertTrue(withSp.startsWith("S1: 大家好，欢迎来到本期节目。\n"))
        // Without includeSpeakers, the speaker field must never leak into output.
        val noSp = Exporter.build("txt", spoken, StyleSpec(), "demo", false, false)
        assertFalse(noSp.contains("S1"))
    }

    @Test
    fun lrcFormat() {
        val lrc = Exporter.build("lrc", cues, StyleSpec(), "demo", false, false)
        assertTrue(lrc.contains("[ti:demo]"))
        assertTrue(lrc.contains("[00:01.00]大家好，欢迎来到本期节目。"))
        assertTrue(lrc.contains("[61:01.50]我们下期再见。"))
    }

    @Test
    fun assFormatHasStyleAndDialogue() {
        val ass = Exporter.build("ass", cues, StyleSpec(fontSize = 46.0, position = "bottom", align = "center"), "demo", false, false)
        assertTrue(ass.contains("PlayResX: 1920"))
        assertTrue(ass.contains("PlayResY: 1080"))
        // ASS Fontsize is compensated for libass' smaller glyph metrics (46 * 1.45 = 66.7).
        assertTrue(ass.contains("Style: Default,Noto Sans CJK SC,66.7,&H00FFFFFF,&H00FFFFFF,&H00000000,"))
        assertTrue(ass.contains("Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,大家好，欢迎来到本期节目。"))
        assertFalse(ass.contains("S1:"))
    }

    @Test
    fun assScalesDesignForPortraitVideo() {
        val ass = Ass.build(cues, StyleSpec(fontSize = 46.0, marginV = 56.0), "", 1080, 1920)
        assertTrue(ass.contains("PlayResX: 1080"))
        assertTrue(ass.contains("PlayResY: 1920"))
        // 1080p design values scale by 1920/1080 = 1.777.., then libass font compensation 1.45:
        // 46 * 1.7778 * 1.45 = 118.6.
        assertTrue(ass.contains(",118.6,"))
        assertEquals(2, Regex("Dialogue:").findAll(ass).count())
        assertTrue(ass.contains("大家好，欢迎来到本期节目。"))
    }

    @Test
    fun assEscapesBracesAndBackslashes() {
        val odd = listOf(Cue("c1", 0, 1000, "a{b}\\c"))
        val ass = Ass.build(odd, StyleSpec(), "", 1920, 1080)
        assertTrue(ass.contains("a\\{b\\}\\\\c"))
    }

    @Test
    fun exportRejectsUnknownFormat() {
        try {
            Exporter.build("docx", cues, StyleSpec(), "", false, false)
            throw AssertionError("expected IllegalArgumentException")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message!!.contains("不支持的导出格式"))
        }
    }
}

class QwenTextTest {
    @Test
    fun normalizeSpacingRemovesModelInsertedSpaces() {
        assertEquals("2025年，AI助手和60%的受访者", QwenText.normalizeSpacing("2025 年，AI 助手和 60% 的受访者"))
        assertEquals("2025年", QwenText.normalizeSpacing("2025 年"))
        assertEquals("AI助手", QwenText.normalizeSpacing("AI 助手"))
        assertEquals("60%的", QwenText.normalizeSpacing("60% 的"))
        assertEquals("你好，世界。", QwenText.normalizeSpacing(" 你好 ， 世界 。 "))
    }

    @Test
    fun cleanTextStripsNumberingAndQuotesButKeepsDecimals() {
        assertEquals("你好，世界。", QwenText.cleanText("1. 你好，世界。"))
        assertEquals("你好。", QwenText.cleanText("[c4] 你好。"))
        assertEquals("3.5亿", QwenText.cleanText("3.5亿"))
        assertEquals("你好。", QwenText.cleanText("“你好。”"))
    }

    @Test
    fun signaturesForNumbersAndEnglish() {
        assertEquals(listOf("2025", "60%"), QwenText.numbersSig("2025年增长60%"))
        assertEquals(listOf("app", "ai"), QwenText.latinSig("这个APP和AI助手"))
    }

    @Test
    fun validateAcceptsPunctuationAndTypoFixes() {
        assertTrue(QwenText.validateItem("今天天气真不错我们一起去公园完吧", "今天天气真不错，我们一起去公园玩吧。").first)
        assertTrue(QwenText.validateItem("这个方案已经做废了", "这个方案已经作废了。").first)
        assertTrue(QwenText.validateItem("这份报告需要你在明天下午三点前提交。", "这份报告需要你在明天下午三点前提交。").first)
        assertTrue(QwenText.validateItem("另外有60%的受访者表示他们更愿意用语音来搜索信息", "另外，有60%的受访者表示，他们更愿意用语音来搜索信息。").first)
        assertTrue(QwenText.validateItem("这个APP的界面很简洁不过功能还不够完善", "这个APP的界面很简洁，不过功能还不够完善。").first)
    }

    @Test
    fun validateRejectsContentOrNumberChanges() {
        assertFalse(QwenText.validateItem("另外有60%的受访者", "另外有50%的受访者").first)
        assertFalse(QwenText.validateItem("这个APP很好用", "这个应用很好用").first)
        assertFalse(QwenText.validateItem("大家好", "大家好，欢迎来到本期节目，今天我们来聊很多很多话题。").first)
        // Rewrite that drops content ("不要迟到") must be rejected.
        assertFalse(QwenText.validateItem("记得带伞不要迟到", "记得带伞。").first)
        // Empty / multiline are rejected.
        assertFalse(QwenText.validateItem("你好", "  ").first)
        assertFalse(QwenText.validateItem("你好", "你\n好").first)
    }

    @Test
    fun stripThinkingDropsReasoningBlocks() {
        assertEquals("{\"corrections\":[]}", QwenText.stripThinking("<think>先想一想</think>{\"corrections\":[]}"))
        assertEquals("", QwenText.stripThinking("<think>被截断的推理").trim())
        assertEquals("{\"a\":1}", QwenText.stripThinking("</think>{\"a\":1}"))
    }

    @Test
    fun parseLineAcceptsPrefixedReplyAndRejectsNumericEdit() {
        val after = QwenText.parseLine("输出：今天天气真不错，我们一起去公园玩吧。", "今天天气真不错我们一起去公园完吧")
        assertNotNull(after)
        assertEquals("今天天气真不错，我们一起去公园玩吧。", after)
        assertNull(QwenText.parseLine("输出：另外有50%的受访者", "另外有60%的受访者"))
    }

    @Test
    fun promptContainsFewShotExamplesAndBatchBody() {
        val msgs = QwenText.buildBatchMessages(listOf("c1" to "大家好欢迎收听本期节目", "c2" to "今天我们来聊一聊人工智能"), "standard")
        assertTrue(msgs.contains("示例输入"))
        assertTrue(msgs.contains("[e1] 今天天气真不错我们一起去公园完吧"))
        assertTrue(msgs.contains("[c1] 大家好欢迎收听本期节目"))
        assertTrue(msgs.contains("请按示例修改下面 2 条字幕"))
        assertTrue(msgs.contains("corrections"))
        val strict = QwenText.buildBatchMessages(listOf("c1" to "测试"), "strict")
        assertTrue(strict.contains("更隐蔽的同音字误用"))
    }

    @Test
    fun lineMessagesAskForSingleLine() {
        val msgs = QwenText.buildLineMessages("他唱的非常好听")
        assertTrue(msgs.contains("输入：他唱的非常好听"))
        assertTrue(msgs.contains("输出："))
        assertTrue(msgs.contains("只输出修改后的那一句文本"))
    }
}
