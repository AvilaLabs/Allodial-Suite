package org.avilalabs.allodialsuite;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.IBinder;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * A meeting. It runs in a process of its own, which may use the network and never has a key of Drive, only what this one meeting needs. The
 * page is the one inside of this app, and all it can do in the network is to open the line to the server.
 */
public final class Meeting extends Activity {
    private static final String GIVEN = "given", PAGE = Web.PAGE + "meet/";

    private WebView web;
    private PermissionRequest asks;

    /** `given` has the link, the address of the line, a name, and the key that leads the meeting if it is one's own. */
    static void open(Context c, String given) { c.startActivity(new Intent(c, Meeting.class).putExtra(GIVEN, given)); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(null);
        Alone.begin();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setDecorFitsSystemWindows(false);
        setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
        show();
    }

    /** Another meeting takes the place of one that is over. As long as somebody is in one, that one comes to the front. */
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (!i.hasExtra(GIVEN)) return;
        inside(is -> {
            if (is) return;
            setIntent(i);
            web.destroy();
            show();
        });
    }

    private void inside(Consumer<Boolean> then) {
        web.evaluateJavascript("!!document.querySelector('.room, .wait')", is -> then.accept("true".equals(is)));
    }

    private void show() {
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSafeBrowsingEnabled(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        web.setBackgroundColor(getColor(R.color.main));
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        root.setOnApplyWindowInsetsListener((v, all) -> {
            Insets i = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        web.loadUrl(PAGE);
    }

    /** A meeting goes on while somebody looks at something else. When it is over, this closes the window. */
    @Override public void onBackPressed() {
        inside(is -> {
            if (is) moveTaskToBack(true);
            else finishAndRemoveTask();
        });
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        web.destroy();
        stopService(new Intent(this, Stay.class));
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String to = r.getUrl().toString();
            if (!to.startsWith(Web.PAGE) || !"GET".equals(r.getMethod())) return Web.nothing();
            if (to.equals(PAGE + "given")) {
                String given = getIntent().getStringExtra(GIVEN);
                return given == null ? Web.nothing() : Web.bytes(new ByteArrayInputStream(Core.bytes(given)));
            }
            String path = r.getUrl().getPath();
            // The rest of Drive has nothing to do here.
            return path.startsWith("/meet/") || path.equals("/font/inter.woff2") ? Web.file(path, null) : Web.nothing();
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !r.getUrl().toString().equals(PAGE); }

        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            finishAndRemoveTask();
            return true;
        }
    }

    // -- camera and microphone

    private static final String CAMERA = PermissionRequest.RESOURCE_VIDEO_CAPTURE, SOUND = PermissionRequest.RESOURCE_AUDIO_CAPTURE;

    private boolean has(String what) { return checkSelfPermission(what) == PackageManager.PERMISSION_GRANTED; }

    private static String named(String resource) {
        return CAMERA.equals(resource) ? Manifest.permission.CAMERA : SOUND.equals(resource) ? Manifest.permission.RECORD_AUDIO : null;
    }

    private final class Chrome extends WebChromeClient {
        /** Android asks somebody when it is needed for the first time. The page asks for one of them after the other. */
        @Override public void onPermissionRequest(PermissionRequest r) {
            List<String> ask = new ArrayList<>();
            for (String what : r.getResources()) if (named(what) != null && !has(named(what))) ask.add(named(what));
            if (ask.isEmpty()) {
                give(r);
                return;
            }
            asks = r;
            requestPermissions(ask.toArray(new String[0]), 1);
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest r) { if (asks == r) asks = null; }
    }

    private void give(PermissionRequest r) {
        List<String> may = new ArrayList<>();
        for (String what : r.getResources()) if (named(what) != null && has(named(what))) may.add(what);
        if (may.isEmpty()) r.deny();
        else r.grant(may.toArray(new String[0]));
        if (may.contains(SOUND)) startForegroundService(new Intent(this, Stay.class));
    }

    @Override public void onRequestPermissionsResult(int request, String[] what, int[] how) {
        super.onRequestPermissionsResult(request, what, how);
        PermissionRequest r = asks;
        asks = null;
        if (r != null) give(r);
    }

    /** What the two processes must not share: the view keeps its things in a folder that only one of them can have. */
    private static final class Alone {
        private static boolean done;

        static void begin() {
            if (!done) WebView.setDataDirectorySuffix("meeting");
            done = true;
        }
    }

    /** Says that there is a meeting, so that Android leaves the microphone on while another app is in front. */
    public static final class Stay extends Service {
        @Override public int onStartCommand(Intent i, int flags, int id) {
            NotificationManager m = getSystemService(NotificationManager.class);
            NotificationChannel c = new NotificationChannel("meeting", getString(R.string.meetings), NotificationManager.IMPORTANCE_LOW);
            m.createNotificationChannel(c);
            PendingIntent back = PendingIntent.getActivity(this, 0, new Intent(this, Meeting.class), PendingIntent.FLAG_IMMUTABLE);
            Notification n = new Notification.Builder(this, "meeting").setSmallIcon(R.drawable.meeting).setContentTitle(getString(R.string.meeting))
                .setContentText(getString(R.string.meeting_on)).setContentIntent(back).setOngoing(true).setCategory(Notification.CATEGORY_CALL).build();
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            return START_NOT_STICKY;
        }

        @Override public IBinder onBind(Intent i) { return null; }
    }
}
