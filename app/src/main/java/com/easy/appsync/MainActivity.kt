package com.easy.appsync

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.webkit.CookieManager
import android.webkit.JsPromptResult
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.Toast
import java.io.File
import java.io.FileOutputStream

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingExportFile: File? = null
    private var pendingExportMimeType: String = "text/html"
    private var pendingExportFileName: String = "easy-export.html"
    private var exportTempFile: File? = null
    private var exportOutputStream: FileOutputStream? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.rgb(232, 127, 176)
        window.navigationBarColor = Color.rgb(253, 242, 247)

        webView = WebView(this)
        webView.setBackgroundColor(Color.rgb(253, 242, 247))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = false
            displayZoomControls = false
            allowFileAccess = false
            allowContentAccess = true
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            cacheMode = android.webkit.WebSettings.LOAD_DEFAULT
        }
        CookieManager.getInstance().setAcceptCookie(true)
        webView.addJavascriptInterface(EasyFileBridge(), "EasyFileBridge")
        webView.webViewClient = WebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                return try {
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "image/*"
                    }
                    startActivityForResult(
                        Intent.createChooser(intent, "Выберите фотографию"),
                        FILE_CHOOSER_REQUEST
                    )
                    true
                } catch (e: Exception) {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = null
                    false
                }
            }

            override fun onJsPrompt(
                view: WebView?,
                url: String?,
                message: String?,
                defaultValue: String?,
                result: JsPromptResult?
            ): Boolean {
                val field = EditText(this@MainActivity).apply {
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                    setSingleLine(true)
                    setText(defaultValue.orEmpty())
                    setSelection(text.length)
                    hint = "Наименование товара"
                }
                AlertDialog.Builder(this@MainActivity)
                    .setTitle(message ?: "Введите значение")
                    .setView(field)
                    .setPositiveButton("Сохранить") { _, _ -> result?.confirm(field.text.toString()) }
                    .setNegativeButton("Отмена") { _, _ -> result?.cancel() }
                    .setOnCancelListener { result?.cancel() }
                    .show()
                return true
            }
        }
        setContentView(webView)

        if (savedInstanceState == null) {
            webView.loadUrl(APP_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    private inner class EasyFileBridge {
        private fun isTrustedPage(): Boolean {
            if (!::webView.isInitialized) return false
            val uri = Uri.parse(webView.url.orEmpty())
            return uri.host == "titan1997kostik.github.io" && uri.path.orEmpty().startsWith("/easy/")
        }

        @JavascriptInterface
        fun beginTextSave(fileName: String, mimeType: String): Boolean {
            if (!isTrustedPage()) return false
            return try {
                exportOutputStream?.close()
                exportTempFile?.delete()
                val temp = File.createTempFile("easy-export-", ".html", cacheDir)
                exportTempFile = temp
                exportOutputStream = FileOutputStream(temp)
                pendingExportMimeType = mimeType.takeIf { it.contains("/") } ?: "text/html"
                pendingExportFileName = fileName.replace(Regex("[/\\\\\\\\:*?\\"<>|]"), "_").take(120)
                    .ifBlank { "easy-export.html" }
                true
            } catch (_: Exception) {
                exportOutputStream = null
                exportTempFile?.delete()
                exportTempFile = null
                false
            }
        }

        @JavascriptInterface
        fun appendText(chunk: String): Boolean {
            if (!isTrustedPage()) return false
            return try {
                val stream = exportOutputStream ?: return false
                if (chunk.length > 32 * 1024) return false
                stream.write(chunk.toByteArray(Charsets.UTF_8))
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun finishTextSave() {
            if (!isTrustedPage()) return
            try {
                exportOutputStream?.flush()
                exportOutputStream?.close()
                exportOutputStream = null
            } catch (_: Exception) {
                cancelTextSave()
                return
            }
            runOnUiThread {
                val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = pendingExportMimeType
                    putExtra(Intent.EXTRA_TITLE, pendingExportFileName)
                }
                try {
                    startActivityForResult(intent, FILE_SAVE_REQUEST)
                } catch (_: Exception) {
                    exportTempFile?.delete()
                    exportTempFile = null
                    Toast.makeText(this@MainActivity, "Не удалось открыть окно сохранения.", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun cancelTextSave() {
            try { exportOutputStream?.close() } catch (_: Exception) {}
            exportOutputStream = null
            exportTempFile?.delete()
            exportTempFile = null
        }
    }

    @Deprecated("Deprecated in Android API; retained for compatibility with the platform back button")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    @Deprecated("Deprecated in Android API; retained for compatibility with the platform file picker")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == FILE_SAVE_REQUEST) {
            val tempFile = exportTempFile
            exportTempFile = null
            val uri = data?.data
            if (resultCode == RESULT_OK && uri != null && tempFile != null && tempFile.exists()) {
                try {
                    contentResolver.openOutputStream(uri)?.use { output ->
                        tempFile.inputStream().use { input -> input.copyTo(output) }
                    } ?: throw IllegalStateException("Не удалось открыть файл для записи.")
                    Toast.makeText(this, "Каталог EASY сохранён.", Toast.LENGTH_LONG).show()
                } catch (e: Exception) {
                    Toast.makeText(this, "Ошибка сохранения: \${e.message ?: "неизвестная ошибка"}", Toast.LENGTH_LONG).show()
                } finally {
                    tempFile.delete()
                }
            } else {
                tempFile?.delete()
                Toast.makeText(this, "Сохранение отменено.", Toast.LENGTH_SHORT).show()
            }
            return
        }
                if (requestCode == FILE_CHOOSER_REQUEST) {
            val callback = fileChooserCallback ?: return
            fileChooserCallback = null
            val result = if (resultCode == RESULT_OK) {
                val uri = data?.data
                if (uri != null) arrayOf(uri) else null
            } else null
            callback.onReceiveValue(result)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
        try { exportOutputStream?.close() } catch (_: Exception) {}
        exportTempFile?.delete()
        exportTempFile = null
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val APP_URL = "https://titan1997kostik.github.io/easy/"
        private const val FILE_CHOOSER_REQUEST = 1001
        private const val FILE_SAVE_REQUEST = 1002
    }
}
