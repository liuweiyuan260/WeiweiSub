package com.weiweisu.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Single immersive Activity: hosts a WebView that loads the shared web UI from the
 * app's own loopback HTTP server (127.0.0.1:<random port>). No native controls UI.
 */
class MainActivity : ComponentActivity(), ActivityBridge {
    private val tag = "WeiweiSub/Main"
    private lateinit var core: AppCore
    private lateinit var webView: WebView
    private lateinit var root: FrameLayout
    @Volatile private var pageReady = false
    @Volatile private var pendingImport: JSONObject? = null

    // ---- SAF picker bridge -------------------------------------------------
    private val pickLock = Any()
    @Volatile private var pendingPick: CompletableFuture<Uri?>? = null
    private val pickLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val f = pendingPick
        pendingPick = null
        f?.complete(uri)
    }

    // ---- runtime permissions bridge ---------------------------------------
    private val permLock = Any()
    @Volatile private var pendingPerm: Pair<String, CompletableFuture<Boolean>>? = null
    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val p = pendingPerm
        pendingPerm = null
        p?.second?.complete(granted)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        core = (application as WeiweiApp).core
        core.bridge = this
        setupWindow()

        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        webView = WebView(this)
        configureWebView()
        root.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        // Keep the WebView clear of display cutouts and above the soft keyboard; system
        // bars are hidden, so their insets are not applied (content is truly edge-to-edge).
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(cut.left, cut.top, cut.right, ime.bottom)
            insets
        }
        hideSystemBars()

        val preferredPort = intent?.getIntExtra("port", 0)?.takeIf { it > 0 }
            ?: intent?.getIntExtra("debug_port", 0)?.takeIf { it > 0 }
            ?: 0
        val port = try {
            core.start(preferredPort)
        } catch (e: Throwable) {
            Log.e(tag, "server start failed", e)
            -1
        }
        if (port > 0) {
            val url = "http://127.0.0.1:$port/"
            Log.i(tag, "loading $url")
            webView.loadUrl(url)
        } else {
            webView.loadDataWithBaseURL(null, "<html><body style='background:#0B0D12;color:#fff;font-family:sans-serif;padding:40px'><h2>WeiweiSub 启动失败</h2><p>本机服务未能启动，请重启应用。</p></body></html>", "text/html", "utf-8", null)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        handleIncomingIntent(intent)
    }

    private fun setupWindow() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        if (Build.VERSION.SDK_INT >= 28) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }

    private fun hideSystemBars() {
        try {
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } catch (e: Throwable) {
            Log.w(tag, "hideSystemBars failed: ${JsonUtil.errorMessage(e)}")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(Color.BLACK)
        webView.overScrollMode = View.OVER_SCROLL_NEVER
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            cacheMode = WebSettings.LOAD_DEFAULT
            textZoom = 100
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            setGeolocationEnabled(false)
            userAgentString = userAgentString + " WeiweiSubAndroid/1.0"
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                val port = core.port
                if (port > 0 && (url == "http://127.0.0.1:$port" || url.startsWith("http://127.0.0.1:$port/"))) return false
                // Anything else (external links) opens in the system browser; the app itself stays local-only.
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (e: Throwable) {
                    Log.w(tag, "cannot open external url $url: ${JsonUtil.errorMessage(e)}")
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageReady = true
                Log.i(tag, "page finished: $url")
                deliverPendingImport()
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                Log.w(tag, "web resource error: ${request?.url} -> ${error?.description}")
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                if (consoleMessage != null) {
                    Log.i("WeiweiSub/Console", "${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})")
                }
                return true
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                // The web UI never needs camera/geolocation; microphone is handled natively.
                try {
                    request?.deny()
                } catch (_: Throwable) {
                }
            }
        }
    }

    // ------------------------------------------------------ incoming intents
    private fun handleIncomingIntent(intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_VIEW && action != Intent.ACTION_SEND) return
        Thread({
            val media = core.importIncomingIntent(intent)
            if (media != null) {
                pendingImport = media
                runOnUiThread {
                    if (pageReady) deliverPendingImport()
                }
            }
        }, "weiwei-intent-import").apply { isDaemon = true }.start()
    }

    private fun deliverPendingImport() {
        val m = pendingImport ?: return
        pendingImport = null
        val js = "(function(){var m=$m;try{" +
            "if(window.__weiwei&&typeof window.__weiwei.importMedia==='function'){window.__weiwei.importMedia(m);}" +
            "window.dispatchEvent(new CustomEvent('weiweisu:import',{detail:m}));" +
            "}catch(e){}})();"
        try {
            webView.evaluateJavascript(js, null)
        } catch (_: Throwable) {
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    // -------------------------------------------------------- ActivityBridge
    override fun pickMediaUri(kind: String, timeoutMs: Long): Uri? {
        synchronized(pickLock) {
            if (pendingPick != null) return null
            val future = CompletableFuture<Uri?>()
            pendingPick = future
            val mimes = when (kind.lowercase()) {
                "audio" -> arrayOf("audio/*")
                "video" -> arrayOf("video/*")
                "image" -> arrayOf("image/*")
                else -> arrayOf("audio/*", "video/*")
            }
            runOnUiThread {
                try {
                    pickLauncher.launch(mimes)
                } catch (e: Throwable) {
                    Log.e(tag, "picker launch failed", e)
                    pendingPick?.complete(null)
                    pendingPick = null
                }
            }
            return try {
                future.get(timeoutMs, TimeUnit.MILLISECONDS)
            } catch (e: Throwable) {
                Log.w(tag, "pick cancelled/timed out: ${JsonUtil.errorMessage(e)}")
                null
            } finally {
                if (pendingPick === future) pendingPick = null
            }
        }
    }

    private fun requestPermission(permission: String, timeoutMs: Long): Boolean {
        if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return true
        synchronized(permLock) {
            if (pendingPerm != null) return false
            val future = CompletableFuture<Boolean>()
            pendingPerm = permission to future
            runOnUiThread {
                try {
                    permLauncher.launch(permission)
                } catch (e: Throwable) {
                    Log.e(tag, "permission launch failed", e)
                    pendingPerm?.second?.complete(false)
                    pendingPerm = null
                }
            }
            return try {
                future.get(timeoutMs, TimeUnit.MILLISECONDS)
            } catch (e: Throwable) {
                Log.w(tag, "permission request failed/timed out: ${JsonUtil.errorMessage(e)}")
                false
            } finally {
                if (pendingPerm?.second === future) pendingPerm = null
            }
        }
    }

    override fun ensureRecordPermission(timeoutMs: Long): Boolean =
        requestPermission(Manifest.permission.RECORD_AUDIO, timeoutMs)

    override fun ensureStoragePermission(timeoutMs: Long): Boolean {
        if (Build.VERSION.SDK_INT >= 29) return true
        return requestPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE, timeoutMs)
    }

    override fun launchIntent(intent: Intent): Boolean {
        val latch = CountDownLatch(1)
        val ok = AtomicBoolean(false)
        runOnUiThread {
            try {
                startActivity(intent)
                ok.set(true)
            } catch (e: ActivityNotFoundException) {
                Log.w(tag, "no activity for ${intent.action}: ${JsonUtil.errorMessage(e)}")
            } catch (e: Throwable) {
                Log.w(tag, "launch failed for ${intent.action}: ${JsonUtil.errorMessage(e)}")
            } finally {
                latch.countDown()
            }
        }
        try {
            latch.await(8, TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
        }
        return ok.get()
    }

    // ------------------------------------------------------------ lifecycle
    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.onResume()
            webView.resumeTimers()
        }
        hideSystemBars()
    }

    override fun onPause() {
        if (::webView.isInitialized) {
            try {
                webView.onPause()
            } catch (_: Throwable) {
            }
        }
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onDestroy() {
        if (isFinishing) {
            try {
                core.bridge = null
                core.shutdown()
            } catch (e: Throwable) {
                Log.w(tag, "shutdown error: ${JsonUtil.errorMessage(e)}")
            }
        }
        super.onDestroy()
    }
}
