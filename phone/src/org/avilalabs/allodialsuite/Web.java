package org.avilalabs.allodialsuite;

import android.content.Context;
import android.net.Uri;
import android.os.Message;
import android.text.InputType;
import android.util.Base64;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Shows the page, which is inside of this app. Every request that it makes is answered in here and none reaches the network, so
 * there is no port and no server, and nothing else can ever load in it. `.invalid` is a name that nobody can have.
 */
final class Web extends WebView {
    static final String ORIGIN = "https://allodial.invalid", PAGE = ORIGIN + "/";
    private static final String NOTHING = "default-src 'none'";
    /** What the first byte of an answer stands for. phone/native and web/phone/send.js have the same list. */
    private static final int[] STATUS = {200, 400, 404, 409, 500, 401, 403, 421, 503, 507};

    private final MainActivity on;
    private WebMessagePort port;
    private boolean fresh, secret;

    Web(MainActivity on) {
        super(on);
        this.on = on;
        WebSettings s = getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSafeBrowsingEnabled(false);
        s.setBlockNetworkLoads(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setSupportMultipleWindows(true);
        s.setSupportZoom(false);
        // Pages of documents are measured in points. Letters of another size would break their lines in other places, so the whole
        // page is enlarged instead, by the width that it asks for.
        s.setTextZoom(100);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        setOverScrollMode(OVER_SCROLL_NEVER);
        setDefaultFocusHighlightEnabled(false);
        setBackgroundColor(on.getColor(R.color.main));
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return answer(r); }
        });
        setWebViewClient(new Client());
        setWebChromeClient(new Chrome());
    }

    /** The viewport of the page. With large letters it is narrower than the screen and scaled up to fill it, as a browser does when it
     *  zooms. The layouts hold down to 320, so the short side of the screen isn't less than that, however the phone is held. */
    String viewport() {
        android.content.res.Configuration c = on.getResources().getConfiguration();
        float by = Math.max(1, Math.min(Math.min(2, c.fontScale), c.smallestScreenWidthDp / 320f));
        int w = Math.round(c.screenWidthDp / by);
        return (w < c.screenWidthDp ? "width=" + w : "width=device-width, initial-scale=1") + ", interactive-widget=resizes-content";
    }

    /** The words of a key are being typed. The keyboard treats them as a password then, and suggests and keeps nothing. */
    void secret(boolean on) {
        if (secret == on) return;
        secret = on;
        getContext().getSystemService(android.view.inputmethod.InputMethodManager.class).restartInput(this);
    }

    /** What is typed here isn't for the keyboard to learn from. */
    @Override public InputConnection onCreateInputConnection(EditorInfo about) {
        InputConnection c = super.onCreateInputConnection(about);
        about.imeOptions |= EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
        if (secret) about.inputType = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS | (about.inputType & InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        return c;
    }

    void begin() { loadUrl(PAGE); }

    void say(String json) { if (port != null) port.postMessage(new WebMessage(json)); }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            try {
                return answer(r);
            } catch (RuntimeException e) {
                return nothing();
            }
        }

        /** The view stays with its page. A link that somebody presses opens in the browser. */
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            String to = r.getUrl().toString();
            if (r.isForMainFrame() ? to.equals(PAGE) : to.startsWith("blob:" + PAGE) || to.startsWith("about:")) return false;
            if (r.hasGesture()) on.outside(r.getUrl());
            return true;
        }

        @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
            fresh = true;
            port = null;
        }

        /** The page gets its end of the channel. Nobody else can be there to take it, and the view only gives it to our own page. */
        @Override public void onPageFinished(WebView v, String url) {
            if (!fresh || !PAGE.equals(url)) return;
            fresh = false;
            WebMessagePort[] ends = createWebMessageChannel();
            WebMessagePort mine = port = ends[0];
            port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort p, WebMessage m) { if (port == mine) on.heard(m.getData()); }
            });
            postWebMessage(new WebMessage("allodial", new WebMessagePort[] {ends[1]}), Uri.parse(ORIGIN));
        }

        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            on.again();
            return true;
        }
    }

    // -- requests

    private static WebResourceResponse give(int status, String kind, String rules, InputStream body) {
        Map<String, String> h = new HashMap<>();
        h.put("Content-Security-Policy", rules);
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Referrer-Policy", "no-referrer");
        h.put("Cache-Control", "no-store");
        h.put("Cross-Origin-Resource-Policy", "same-origin");
        h.put("Cross-Origin-Opener-Policy", "same-origin");
        String[] k = kind.split("; charset=");
        return new WebResourceResponse(k[0], k.length > 1 ? k[1] : null, status, status == 200 ? "OK" : "No", h, body);
    }

    static WebResourceResponse nothing() { return give(404, "text/plain", NOTHING, new ByteArrayInputStream(Core.NONE)); }

    static WebResourceResponse bytes(InputStream b) { return give(200, "application/octet-stream", NOTHING, b); }

    private WebResourceResponse answer(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!u.toString().startsWith(PAGE)) return nothing();
        String path = u.getPath() == null ? "/" : u.getPath();
        if ("POST".equals(r.getMethod())) return posted(path, r.getRequestHeaders());
        if (!"GET".equals(r.getMethod())) return nothing();
        if (path.equals("/lock")) return bytes(new Later(on::lock));
        if (path.startsWith("/given/")) {
            InputStream in = on.files.take(path.substring(7));
            return in == null ? nothing() : bytes(in);
        }
        return on.opened() ? file(path, viewport()) : nothing();
    }

    /** One of the files of the page, with its rules. */
    static WebResourceResponse file(String path, String viewport) {
        byte[] f = Core.good(Core.FILE, Core.bytes(path), Core.NONE);
        if (f == null) return nothing();
        int a = zero(f, 0), b = zero(f, a + 1);
        InputStream body = new ByteArrayInputStream(f, b + 1, f.length - b - 1);
        // The page has its width before anything is drawn.
        if (path.equals("/")) {
            String page = new String(f, b + 1, f.length - b - 1, java.nio.charset.StandardCharsets.UTF_8);
            body = new ByteArrayInputStream(page.replace("width=device-width, initial-scale=1, interactive-widget=resizes-content", viewport)
                .getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        return give(200, new String(f, 0, a), new String(f, a + 1, b - a - 1), body);
    }

    private static int zero(byte[] b, int from) {
        while (b[from] != 0) from++;
        return from;
    }

    /** The body is in a header, since Android doesn't show the real one. A page from elsewhere couldn't send such a header. */
    private WebResourceResponse posted(String path, Map<String, String> head) {
        String given = null, origin = null;
        boolean waits = false;
        for (Map.Entry<String, String> h : head.entrySet()) switch (h.getKey().toLowerCase(java.util.Locale.ROOT)) {
            case "x-body" -> given = h.getValue();
            case "x-waits" -> waits = true;
            case "origin" -> origin = h.getValue();
            default -> { }
        }
        if (origin != null && !origin.equals(ORIGIN)) return nothing();
        byte[] body = given == null ? Core.NONE : Base64.decode(given, Base64.NO_WRAP);
        if (path.startsWith("/taken/")) {
            String[] p = path.substring(7).split("/", 2);
            return bytes(new Later(() -> on.files.taken(p[0], p.length > 1 ? p[1] : "", body)));
        }
        if (!on.opened()) return nothing();
        if (path.equals("/server")) return bytes(new Later(() -> Core.run(Core.SERVER, Core.NONE, body)));
        if (path.equals("/mail")) return bytes(new Later(() -> Line.ask(on, body)));
        // An answer without anything in it means that the app isn't ready, and the page would ask again and again.
        if (!path.equals("/")) return waits ? nothing() : bytes(new ByteArrayInputStream(new byte[] {2}));
        if (!waits) return bytes(new Later(() -> Core.run(Core.ASK, Core.NONE, body)));
        byte[] a = Core.run(Core.ASK, Core.NONE, body);
        return give(STATUS[a[0]], "application/octet-stream", NOTHING, new ByteArrayInputStream(a, 1, a.length - 1));
    }

    // -- what the page asks the browser around it for

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> then, FileChooserParams p) {
            on.choose(then, p);
            return true;
        }

        @Override public void onShowCustomView(android.view.View v, CustomViewCallback then) { on.whole(v, then); }

        @Override public void onHideCustomView() { on.whole(null, null); }

        /** Only the picture of the camera, and only for our own page. Whoever wants the sound as well gets nothing. */
        @Override public void onPermissionRequest(PermissionRequest r) {
            String[] what = r.getResources();
            if (ORIGIN.equals(r.getOrigin().toString().replaceFirst("/$", "")) && what.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(what[0]))
                on.film(yes -> { if (yes) r.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else r.deny(); });
            else r.deny();
        }

        /** A link for a new window. The view for it only finds out where it goes. */
        @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message result) {
            if (!gesture) return false;
            WebView w = new WebView((Context) on);
            w.getSettings().setBlockNetworkLoads(true);
            w.setWebViewClient(new WebViewClient() {
                @Override public WebResourceResponse shouldInterceptRequest(WebView x, WebResourceRequest r) { return nothing(); }

                @Override public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) {
                    on.outside(r.getUrl());
                    x.post(x::destroy);
                    return true;
                }
            });
            ((WebViewTransport) result.obj).setWebView(w);
            result.sendToTarget();
            return true;
        }
    }
}
