package com.weiweisu.app

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/** Waveform peaks (normalised 0..1) and duration, decoded with FFmpegKit. */
object Waveform {
    private const val tag = "WeiweiSub/Waveform"

    fun compute(path: String, buckets: Int, workDir: File): JSONObject {
        val file = File(path)
        if (!file.isFile) throw IOException("文件不存在：$path")
        val tmp = File(workDir, "wave_" + JobManager.randomId(8) + ".f32")
        try {
            val res = Ffmpeg.decodeToF32(path, tmp)
            if (!res.success) {
                throw IOException("音频解码失败：${res.output.takeLast(300).trim()}")
            }
            val samples = Ffmpeg.readF32(tmp)
            val b = buckets.coerceIn(32, 2000)
            val n = samples.size
            val o = JSONObject()
            if (n == 0) {
                return o.put("peaks", JSONArray()).put("durationMs", 0)
            }
            val count = minOf(b, n)
            val peaks = FloatArray(count)
            for (i in 0 until count) {
                val start = (i.toLong() * n / count).toInt()
                val end = (((i + 1).toLong() * n / count).toInt()).coerceIn(start + 1, n)
                var m = 0f
                for (j in start until end) {
                    val a = abs(samples[j])
                    if (a > m) m = a
                }
                peaks[i] = m
            }
            val maxV = peaks.maxOrNull() ?: 0f
            val arr = JSONArray()
            for (p in peaks) {
                val v = if (maxV > 0f) (p / maxV).coerceIn(0f, 1f) else 0f
                arr.put((v * 10000f).roundToInt() / 10000.0)
            }
            val durationMs = Math.round(n * 1000.0 / 16000.0)
            return o.put("peaks", arr).put("durationMs", durationMs)
        } finally {
            try {
                tmp.delete()
            } catch (_: Exception) {
            }
        }
    }
}

/**
 * Microphone recorder: AudioRecord 16 kHz mono 16-bit PCM -> WAV file in filesDir/media.
 * Permission is requested by MainActivity before [start] is called from the API layer.
 */
class Recorder(private val mediaDir: File) {
    private val tag = "WeiweiSub/Recorder"
    private val lock = Any()
    @Volatile private var recording = false
    @Volatile private var output: File? = null
    @Volatile private var bytesWritten = 0L
    @Volatile private var lastError: String? = null
    private var thread: Thread? = null
    private var audioRecord: AudioRecord? = null

    val isRecording: Boolean get() = recording

    @SuppressLint("MissingPermission")
    @Throws(IOException::class)
    fun start(): File {
        synchronized(lock) {
            if (recording) return output ?: throw IOException("录音状态异常")
            mediaDir.mkdirs()
            val file = File(mediaDir, "rec_" + JobManager.randomId(10) + ".wav")
            val minBuf = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val bufSize = max(minBuf * 4, 16000 * 2 / 5 * 2)
            val ar = try {
                AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufSize,
                )
            } catch (e: Throwable) {
                throw IOException("无法创建录音器：${JsonUtil.errorMessage(e)}")
            }
            if (ar.state != AudioRecord.STATE_INITIALIZED) {
                try {
                    ar.release()
                } catch (_: Exception) {
                }
                throw IOException("麦克风不可用（无法初始化录音器）")
            }
            lastError = null
            bytesWritten = 0L
            output = file
            audioRecord = ar
            try {
                ar.startRecording()
            } catch (e: Throwable) {
                try {
                    ar.release()
                } catch (_: Exception) {
                }
                audioRecord = null
                throw IOException("无法开始录音：${JsonUtil.errorMessage(e)}")
            }
            recording = true
            val t = Thread({ recordLoop(ar, file) }, "weiwei-recorder").apply { isDaemon = true }
            thread = t
            t.start()
            Log.i(tag, "recording -> ${file.absolutePath}")
            return file
        }
    }

    private fun recordLoop(ar: AudioRecord, file: File) {
        var total = 0L
        try {
            FileOutputStream(file).use { fos ->
                fos.write(wavHeader(0))
                val buf = ByteArray(3200) // 100 ms @ 16 kHz mono 16-bit
                while (recording) {
                    val n = try {
                        ar.read(buf, 0, buf.size)
                    } catch (e: Throwable) {
                        if (recording) lastError = "录音读取失败：${JsonUtil.errorMessage(e)}"
                        break
                    }
                    if (n > 0) {
                        fos.write(buf, 0, n)
                        total += n
                        bytesWritten = total
                    } else if (n < 0) {
                        if (recording) lastError = "录音读取失败（错误码 $n）"
                        break
                    }
                }
                if (total % 2 != 0L) {
                    fos.write(0)
                    total += 1
                }
                // Rewrite RIFF/data sizes now that the real length is known.
                fos.flush()
                val ch = fos.channel
                ch.position(0)
                fos.write(wavHeader(total))
                fos.flush()
            }
        } catch (e: Throwable) {
            lastError = "写入录音文件失败：${JsonUtil.errorMessage(e)}"
            Log.e(tag, "record loop failed", e)
        } finally {
            try {
                ar.stop()
            } catch (_: Exception) {
            }
            try {
                ar.release()
            } catch (_: Exception) {
            }
        }
    }

    /** Stops recording and returns the finished WAV file. */
    @Throws(IOException::class)
    fun stop(): File {
        val file: File
        val t: Thread?
        synchronized(lock) {
            if (!recording) {
                throw IllegalStateException("当前没有在录音")
            }
            recording = false
            file = output ?: throw IOException("录音文件丢失")
            t = thread
            val ar = audioRecord
            try {
                ar?.stop()
            } catch (_: Exception) {
            }
        }
        try {
            t?.join(4000)
        } catch (_: InterruptedException) {
        }
        audioRecord = null
        thread = null
        output = null
        lastError?.let { err ->
            lastError = null
            if (!file.isFile || file.length() <= 44) throw IOException(err)
        }
        if (!file.isFile || file.length() <= 44) {
            throw IOException("录音失败：没有采集到音频数据")
        }
        Log.i(tag, "stopped: ${file.absolutePath} (${file.length()} bytes)")
        return file
    }

    fun cancel() {
        synchronized(lock) {
            recording = false
            try {
                audioRecord?.stop()
            } catch (_: Exception) {
            }
            val f = output
            output = null
            try {
                thread?.join(1000)
            } catch (_: InterruptedException) {
            }
            thread = null
            audioRecord = null
            if (f != null) {
                try {
                    f.delete()
                } catch (_: Exception) {
                }
            }
        }
    }

    companion object {
        const val SAMPLE_RATE = 16000

        /** 44-byte PCM WAV header for 16 kHz mono 16-bit little-endian data of [dataBytes]. */
        fun wavHeader(dataBytes: Long): ByteArray {
            val total = 36 + dataBytes
            val h = ByteArray(44)
            fun putStr(off: Int, s: String) {
                for (i in s.indices) h[off + i] = s[i].code.toByte()
            }
            fun putInt(off: Int, v: Int) {
                h[off] = (v and 0xFF).toByte()
                h[off + 1] = ((v shr 8) and 0xFF).toByte()
                h[off + 2] = ((v shr 16) and 0xFF).toByte()
                h[off + 3] = ((v shr 24) and 0xFF).toByte()
            }
            fun putShort(off: Int, v: Int) {
                h[off] = (v and 0xFF).toByte()
                h[off + 1] = ((v shr 8) and 0xFF).toByte()
            }
            putStr(0, "RIFF")
            putInt(4, total.toInt())
            putStr(8, "WAVE")
            putStr(12, "fmt ")
            putInt(16, 16)
            putShort(20, 1) // PCM
            putShort(22, 1) // mono
            putInt(24, SAMPLE_RATE)
            putInt(28, SAMPLE_RATE * 2) // byte rate
            putShort(32, 2) // block align
            putShort(34, 16) // bits per sample
            putStr(36, "data")
            putInt(40, dataBytes.toInt())
            return h
        }
    }
}
