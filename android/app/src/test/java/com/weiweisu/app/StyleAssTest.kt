package com.weiweisu.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Regression tests for v1.0.4 subtitle styling:
 *  - the opaque-box mode must put the box colour into OutlineColour (libass
 *    BorderStyle=3) with padding > 0, otherwise no box is drawn at all;
 *  - text alpha must come from textOpacity (1.0 = fully opaque) and stay
 *    independent from the background box opacity;
 *  - plain outline mode keeps Outline = outlineWidth and Shadow = shadow.
 */
class StyleAssTest {
    private val cues = listOf(Cue("c1", 0, 1500, "测试字幕 Test"))

    private fun styleLine(ass: String): String =
        ass.lineSequence().first { it.startsWith("Style: Default,") }

    @Test
    fun defaultTextIsFullyOpaque() {
        val ass = Ass.build(cues, StyleSpec(fontSize = 46.0), "", 1920, 1080)
        val line = styleLine(ass)
        // PrimaryColour &H00FFFFFF = alpha 00 (opaque) + white; 46 * 1.45 = 66.7.
        assertTrue(line, line.contains("66.7,&H00FFFFFF,&H00FFFFFF,&H00000000,"))
        // Outline-only mode: BorderStyle=1, Outline=outlineWidth (3.0), Shadow=1.0.
        assertTrue(line, line.contains(",1,3.0,1.0,2,"))
    }

    @Test
    fun textOpacityMapsToAssAlpha() {
        // 70% opacity -> alpha = round((1 - 0.7) * 255) = 77 = 0x4D.
        val ass = Ass.build(cues, StyleSpec(fontSize = 46.0, textOpacity = 0.7), "", 1920, 1080)
        val line = styleLine(ass)
        assertTrue(line, line.contains("66.7,&H4DFFFFFF,&H4DFFFFFF,"))
        // The outline colour must remain opaque even when the text is translucent.
        assertTrue(line, line.contains(",&H00000000,&H8C000000,"))
    }

    @Test
    fun opaqueBoxUsesOutlineColourAndNonZeroPadding() {
        val style = StyleSpec(
            fontSize = 42.0,
            bold = false,
            textColor = "#FFFFFF",
            bgEnabled = true,
            bgColor = "#05070B",
            bgOpacity = 0.72,
        )
        val ass = Ass.build(cues, style, "", 1920, 1080)
        val line = styleLine(ass)
        // bgOpacity 0.72 -> alpha 71 = 0x47; #05070B -> BB=0B, GG=07, RR=05.
        assertTrue(line, line.contains(",&H470B0705,"))
        // BorderStyle=3, outline padding = 0.14 * 42 = 5.9 (design px, NOT multiplied
        // by the libass font compensation), shadow 0.0.
        assertTrue(line, line.contains(",3,5.9,0.0,2,"))
        // Primary text stays fully opaque in box mode too; ASS font = 42 * 1.45 = 60.9.
        assertTrue(line, line.contains("60.9,&H00FFFFFF,&H00FFFFFF,&H470B0705,"))
        assertFalse("box padding must never be zero", line.contains(",3,0.0,"))
    }

    @Test
    fun boxAndOutlineModesAreMutuallyExclusive() {
        val box = Ass.build(cues, StyleSpec(bgEnabled = true, bgColor = "#05070B"), "", 1920, 1080)
        val boxLine = styleLine(box)
        // No glyph outline/shadow in box mode; the box is the background.
        assertTrue(boxLine, boxLine.contains(",3,6.4,0.0,"))

        val outline = Ass.build(cues, StyleSpec(outlineWidth = 8.0, shadow = 2.0), "", 1920, 1080)
        val outlineLine = styleLine(outline)
        assertTrue(outlineLine, outlineLine.contains(",1,8.0,2.0,"))
    }

    @Test
    fun defaultTextOpacityIsOne() {
        // org.json is stubbed in local JVM tests, so verify the data-class default here;
        // the parsing path is the same JsonUtil helper used by every other style field.
        assertEquals(1.0, StyleSpec().textOpacity, 0.0001)
    }

    @Test
    fun pixelScaleStillAppliesToBoxPadding() {
        val ass = Ass.build(cues, StyleSpec(fontSize = 42.0, bgEnabled = true, bgColor = "#05070B", bgOpacity = 0.72), "", 1080, 1920)
        val line = styleLine(ass)
        // Portrait: design font 42 * 1920/1080 = 74.7 -> ASS font 74.7 * 1.45 = 108.3,
        // box padding (0.14 * design font) = 10.5.
        assertTrue(line, line.contains("108.3,"))
        assertTrue(line, line.contains(",3,10.5,0.0,"))
    }
}
