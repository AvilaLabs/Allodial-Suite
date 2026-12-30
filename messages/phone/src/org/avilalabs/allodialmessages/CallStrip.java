package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** The line at the top of the app during a call that isn't in the small window. It leads back to the call. */
final class CallStrip extends LinearLayout implements Calls.Seer {
    private final MainActivity on;
    private final LinearLayout top;
    private final CallFaces faces;
    private final TextView words, time;
    private final Runnable clock = this::clock;
    private long since;
    private String of = "";

    CallStrip(MainActivity on) {
        super(on);
        this.on = on;
        setOrientation(VERTICAL);
        setVisibility(GONE);
        top = Look.row(on);
        top.setGravity(Gravity.CENTER);
        top.setBackgroundColor(on.getColor(R.color.accent));
        faces = new CallFaces(on);
        words = Look.weight(Look.text(on, "", 14.5f, R.color.on_accent), 550);
        words.setSingleLine();
        words.setEllipsize(android.text.TextUtils.TruncateAt.END);
        words.setMaxWidth(Look.dp(on, 260));
        time = Look.text(on, "", 14.5f, R.color.on_accent);
        time.setFontFeatureSettings("tnum");
        time.setPadding(Look.dp(on, 8), 0, 0, 0);
        // It would be read out each second.
        time.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        top.addView(words);
        top.addView(time);
        addView(top, new LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        addView(faces, new LayoutParams(LayoutParams.MATCH_PARENT, CallFaces.high(this)));
        setAccessibilityDelegate(Look.BUTTON);
        setOnClickListener(v -> on.startActivity(new android.content.Intent(on, CallPage.class)));
        setLayoutParams(new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, Gravity.TOP));
        Calls.see(this);
    }

    private int high() { return Math.max(Look.dp(on, 34), Math.round(words.getTextSize() * 1.9f)); }

    /** All pages begin below it. */
    Insets under(Insets bars) {
        top.setPadding(bars.left, bars.top, bars.right, 0);
        int all = bars.top + high() + (faces.getVisibility() == VISIBLE ? CallFaces.high(this) : 0);
        getLayoutParams().height = all;
        return getVisibility() == VISIBLE ? Insets.of(bars.left, all, bars.right, bars.bottom) : bars;
    }

    /** Whether the app is in front, where the camera may be open. */
    void front(boolean is) {
        faces.front(is);
        requestApplyInsets();
    }

    @Override public void call(JSONObject s) {
        boolean is = (Calls.is("talking") || Calls.is("calling") || Calls.is("rings")) && (Calls.shows == null || !Calls.shows.isSmall());
        String id = s.optString("id");
        if (!id.equals(of)) since = 0;
        of = id;
        if (faces.call(s)) requestApplyInsets();
        if (is) {
            words.setText(s.optString("name") + (s.optBoolean("held") || s.optBoolean("their_held") ? ", on hold" : ""));
            setContentDescription("Back to the call with " + s.optString("name"));
            clock();
        } else removeCallbacks(clock);
        if (is == (getVisibility() == VISIBLE)) return;
        setVisibility(is ? VISIBLE : GONE);
        requestApplyInsets();
        // The signs of the status bar have to be seen on the green, too.
        // Asked through the decor view: this also runs while the activity is being made, before there is one.
        var c = on.getWindow().getDecorView().getWindowInsetsController();
        int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
        if (c != null) c.setSystemBarsAppearance(is || !Look.light(on) ? 0 : light, light);
    }

    private void clock() {
        removeCallbacks(clock);
        if (!Calls.is("talking")) {
            time.setText(Calls.is("rings") ? "Ringing" : "Calling");
            return;
        }
        if (since == 0) since = SystemClock.elapsedRealtime() - Calls.now().optLong("seconds") * 1000;
        long t = SystemClock.elapsedRealtime() - since;
        time.setText(Voice.time(t / 1000 * 1000));
        if (Stay.front) postDelayed(clock, 1000 - t % 1000);
    }

    @Override protected void onWindowVisibilityChanged(int v) {
        super.onWindowVisibilityChanged(v);
        if (v == View.VISIBLE && getVisibility() == VISIBLE) clock();
        else removeCallbacks(clock);
    }
}
