package org.avilalabs.allodialmessages;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.ArrayDeque;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Holds the pages, and asks the program again and again what is new. */
public final class MainActivity extends Activity {
    interface Job<T> { T run() throws Core.Problem; }

    private static final int PICK = 7;
    /** Commands run one after the other, away from the screen. Pictures have a thread of their own. */
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    static final ExecutorService PICTURES = Executors.newSingleThreadExecutor();

    final Handler main = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Page> pages = new ArrayDeque<>();
    private FrameLayout root, over;
    private TextView said;
    private Sheet sheet;
    private Device device;
    private JSONObject state = new JSONObject();
    private volatile Thread watch;
    private Consumer<Uri> picked;
    private Runnable allowed;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        // Test builds can be looked at from outside. Others show nothing in screenshots and in the list of apps.
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0)
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setDecorFitsSystemWindows(false);
        root = new FrameLayout(this);
        over = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.main));
        root.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            android.graphics.Insets i = in.getInsets(
                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        root.addView(over);
        setContentView(root);
        act(() -> {
            Core.open(this);
            return Core.json("state");
        }, s -> {
            state = s;
            push(s.optBoolean("ready") ? new People(this) : new Start(this));
            // Android builds everything anew when the theme changes. Whoever was writing goes on there.
            int n = b == null ? 0 : b.getInt("talk");
            if (Person.find(s, n) != null) push(new Talk(this, n));
            fresh(s);
        });
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        if (pages.peek() instanceof Talk t) b.putInt("talk", t.n);
    }

    @Override protected void onResume() {
        super.onResume();
        Thread t = new Thread(() -> {
            long version = Long.MAX_VALUE;
            boolean asked = false;
            while (watch == Thread.currentThread()) {
                try {
                    JSONObject s = Core.json("wait", version, 2000);
                    // Between two changes there is nothing to do, except when the device is asked for something.
                    long v = s.optLong("version", 0);
                    boolean asks = s.has("device");
                    if (v != version || asks != asked) main.post(() -> { if (watch != null) fresh(s); });
                    version = v;
                    asked = asks;
                    if (!s.optBoolean("ready")) Thread.sleep(300);
                } catch (Core.Problem | InterruptedException e) {
                    try { Thread.sleep(300); } catch (InterruptedException x) { return; }
                }
            }
        }, "watch");
        watch = t;
        t.start();
    }

    @Override protected void onPause() {
        super.onPause();
        watch = null;
    }

    void fresh(JSONObject s) {
        state = s;
        if (s.optBoolean("ready") && pages.peek() instanceof Start) only(new People(this));
        else if (!pages.isEmpty()) pages.peek().update(s);
        JSONObject d = s.optJSONObject("device");
        if (d == null && device != null) {
            device.close();
            device = null;
        } else if (d != null) {
            if (device == null) device = new Device(this);
            device.show(d);
        }
        cover();
    }

    JSONObject state() { return state; }

    // -- pages

    boolean deep() { return !pages.isEmpty(); }

    void push(Page p) {
        hideKeys();
        Page before = pages.peek();
        p.view = p.make();
        root.addView(p.view, root.indexOfChild(over),
            new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        p.view.setBackgroundColor(getColor(R.color.main));
        pages.push(p);
        p.update(state);
        boolean own = p.enter();
        if (!own) Look.rise(p.view, 14);
        if (before != null) {
            View v = before.view;
            main.postDelayed(() -> { if (pages.peek() != before) v.setVisibility(View.GONE); }, own ? 700 : Look.SHORT);
        }
    }

    void pop() {
        if (pages.size() < 2) return;
        hideKeys();
        Page p = pages.pop();
        p.gone();
        Page now = pages.peek();
        now.view.setVisibility(View.VISIBLE);
        now.update(state);
        View v = p.view;
        if (p.leave(() -> root.removeView(v))) return;
        if (!Look.moves()) {
            root.removeView(v);
            return;
        }
        v.animate().alpha(0).translationY(Look.dp(this, 14)).setDuration(Look.SHORT).setInterpolator(Look.EASE)
            .withEndAction(() -> root.removeView(v));
    }

    /** Leaves everything and begins with this one. */
    void only(Page p) {
        while (!pages.isEmpty()) {
            Page old = pages.pop();
            old.gone();
            root.removeView(old.view);
        }
        push(p);
    }

    @Override public void onBackPressed() {
        if (device != null) refuse();
        else if (sheet != null) sheet.close();
        else if (!pages.isEmpty() && pages.peek().back()) return;
        else if (pages.size() > 1) pop();
        else moveTaskToBack(true);
    }

    void refuse() { act(() -> Core.json("refuse"), this::fresh); }

    void open(Sheet s) {
        if (sheet != null) sheet.close();
        sheet = s;
        cover();
        over.addView(s, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
    }

    void closed(Sheet s) {
        if (sheet == s) sheet = null;
        cover();
    }

    /** What lies under something else is left out when the screen is read aloud. */
    private void cover() {
        for (Page p : pages) p.view.setImportantForAccessibility(sheet == null && device == null
            ? View.IMPORTANT_FOR_ACCESSIBILITY_AUTO : View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
    }

    FrameLayout over() { return over; }

    void hideKeys() {
        View f = getCurrentFocus();
        if (f == null) return;
        f.clearFocus();
        getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(f.getWindowToken(), 0);
    }

    // -- work

    /** Does something away from the screen and comes back with it. What goes wrong is said in words. */
    <T> void act(Job<T> job, Consumer<T> then) {
        WORK.execute(() -> {
            try {
                T t = job.run();
                main.post(() -> { if (!isDestroyed()) then.accept(t); });
            } catch (Core.Problem e) {
                main.post(() -> { if (!isDestroyed()) tell(e.getMessage()); });
            }
        });
    }

    void command(Object... args) { act(() -> Core.run(args), r -> { }); }

    void tell(String words) {
        if (said != null) over.removeView(said);
        TextView t = Look.text(this, words, 15, R.color.main);
        t.setBackground(Look.round(getColor(R.color.ink), Look.dp(this, 18)));
        int side = Look.dp(this, 18), up = Look.dp(this, 12);
        t.setPadding(side, up, side, up);
        t.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        p.setMargins(side, up, side, Look.dp(this, 76));
        over.addView(t, p);
        said = t;
        Look.rise(t, 10);
        t.setOnClickListener(v -> over.removeView(t));
        main.postDelayed(() -> over.removeView(t), 2500 + 60L * words.length());
    }

    // -- other parts of the phone

    void pick(Intent i, Consumer<Uri> then) {
        picked = then;
        try {
            startActivityForResult(i, PICK);
        } catch (android.content.ActivityNotFoundException e) {
            tell("This phone has nothing to choose files with.");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Consumer<Uri> then = picked;
        picked = null;
        if (request != PICK || result != RESULT_OK || data == null || data.getData() == null) return;
        if (then != null) then.accept(data.getData());
        else tell("Android closed this page in between. Choose the file again.");
    }

    void camera(Runnable then) {
        if (checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            then.run();
            return;
        }
        allowed = then;
        requestPermissions(new String[] {android.Manifest.permission.CAMERA}, PICK);
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        Runnable then = allowed;
        allowed = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED && then != null) then.run();
        else tell("Without the camera, use the letters of the invitation.");
    }
}
