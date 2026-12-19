# WeiweiSub release builds keep minification disabled (huge bundled model; JNI-heavy stack).
# Rules kept as a safety net if minification is ever enabled.
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keep class com.arthenica.ffmpegkit.** { *; }
-keep class com.microsoft.onnxruntime.** { *; }
-keep class ai.onnxruntime.** { *; }
-keep class org.json.** { *; }
-dontwarn org.slf4j.**
