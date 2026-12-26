package com.chs.ping

import android.animation.ObjectAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject
import kotlin.concurrent.thread

/** Shows the web game full screen, from the newest version on this phone. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private lateinit var updater: Updater
    @Volatile private var folder: java.io.File? = null // null = the version inside the app
    private var ready: String? = null // downloaded, but not running yet

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        volumeControlStream = AudioManager.STREAM_MUSIC

        updater = Updater(this)
        folder = updater.newest()
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true // stage progress and settings
            settings.mediaPlaybackRequiresUserGesture = false
            settings.textZoom = 100
            isVerticalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER
            addJavascriptInterface(Shell(), "Shell")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = serve(request)
                override fun onPageFinished(view: WebView, url: String) = offer()
            }
        }
        root = FrameLayout(this)
        root.setBackgroundColor(getColor(R.color.icon_background)) // the title screen's colour
        root.addView(web)
        root.setOnApplyWindowInsetsListener { view, insets -> // keep clear of the camera hole
            val cut = insets.getInsets(WindowInsets.Type.displayCutout())
            view.setPadding(cut.left, cut.top, cut.right, cut.bottom)
            WindowInsets.CONSUMED
        }
        setContentView(root)
        web.loadUrl("https://$HOST/index.html")
        thread {
            val new = runCatching { updater.fetch() }.getOrNull()
            if (new != null) runOnUiThread { ready = new; offer() }
        }

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goBack() }
        }
    }

    /** Answers every request from local files. The fixed address keeps saved settings across updates. */
    private fun serve(request: WebResourceRequest): WebResourceResponse {
        val name = request.url.lastPathSegment ?: "index.html"
        val type = when (name.substringAfterLast('.')) {
            "html" -> "text/html"
            "js" -> "text/javascript"
            "png" -> "image/png"
            else -> "application/octet-stream"
        }
        val data = if (request.url.host != HOST) null else runCatching {
            folder?.let { java.io.File(it, name).inputStream() } ?: assets.open(name)
        }.getOrNull()
        return if (data != null) WebResourceResponse(type, "utf-8", data)
        else WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
    }

    private fun offer() {
        if (isDestroyed) return
        ready?.let { web.evaluateJavascript("updateReady(${JSONObject.quote(it)})", null) }
    }

    /** Called by the UPDATE button in the game. */
    inner class Shell {
        @JavascriptInterface
        fun update() = runOnUiThread {
            ready = null
            folder = updater.newest()
            web.reload()
        }

        /** Gives the strip beside the camera hole the colour of the stage, as fast as the page changes. */
        @JavascriptInterface
        fun background(color: String) = runOnUiThread {
            val to = runCatching { Color.parseColor(color) }.getOrNull() ?: return@runOnUiThread
            val from = (root.background as? ColorDrawable)?.color ?: to
            ObjectAnimator.ofArgb(root, "backgroundColor", from, to).setDuration(350).start()
        }
    }

    /** Pauses the match, then returns to the menu, then leaves the app. */
    private fun goBack() = web.evaluateJavascript("back()") { if (it == "false") finish() }

    @Deprecated("Only called on Android 12")
    override fun onBackPressed() = goBack()

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) window.insetsController?.let {
            it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            it.hide(WindowInsets.Type.systemBars())
        }
    }

    override fun onPause() {
        web.evaluateJavascript("pause()", null)
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    private companion object {
        const val HOST = "ping.game.invalid" // never resolves, everything is answered by serve()
    }
}
