package com.weiweisu.app

import org.json.JSONArray
import org.json.JSONObject

/** Small helpers around org.json (built into Android) so call sites stay terse. */
object JsonUtil {
    fun parseObject(s: String?): JSONObject? = try {
        if (s.isNullOrBlank()) null else JSONObject(s)
    } catch (e: Exception) {
        null
    }

    fun parseArray(s: String?): JSONArray? = try {
        if (s.isNullOrBlank()) null else JSONArray(s)
    } catch (e: Exception) {
        null
    }

    fun optString(o: JSONObject?, key: String, def: String = ""): String {
        if (o == null || o.isNull(key)) return def
        val v = o.opt(key)
        return when (v) {
            null, JSONObject.NULL -> def
            is String -> v
            else -> v.toString()
        }
    }

    fun optInt(o: JSONObject?, key: String, def: Int = 0): Int {
        if (o == null || o.isNull(key)) return def
        return when (val v = o.opt(key)) {
            is Number -> v.toInt()
            is String -> v.toIntOrNull() ?: def
            else -> def
        }
    }

    fun optLong(o: JSONObject?, key: String, def: Long = 0L): Long {
        if (o == null || o.isNull(key)) return def
        return when (val v = o.opt(key)) {
            is Number -> v.toLong()
            is String -> v.toLongOrNull() ?: def
            else -> def
        }
    }

    fun optDouble(o: JSONObject?, key: String, def: Double = 0.0): Double {
        if (o == null || o.isNull(key)) return def
        return when (val v = o.opt(key)) {
            is Number -> v.toDouble()
            is String -> v.toDoubleOrNull() ?: def
            else -> def
        }
    }

    fun optBoolean(o: JSONObject?, key: String, def: Boolean = false): Boolean {
        if (o == null || o.isNull(key)) return def
        return when (val v = o.opt(key)) {
            is Boolean -> v
            is String -> v == "true" || v == "1"
            is Number -> v.toInt() != 0
            else -> def
        }
    }

    fun optObject(o: JSONObject?, key: String): JSONObject? = if (o == null || o.isNull(key)) null else o.optJSONObject(key)

    fun optArray(o: JSONObject?, key: String): JSONArray? = if (o == null || o.isNull(key)) null else o.optJSONArray(key)

    fun errorMessage(e: Throwable): String {
        val m = e.message
        return if (!m.isNullOrBlank()) m else e.javaClass.simpleName
    }

    fun jsonArrayOfStrings(list: List<String>): JSONArray {
        val a = JSONArray()
        list.forEach { a.put(it) }
        return a
    }
}
