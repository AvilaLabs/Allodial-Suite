package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** One screen. */
abstract class Page {
    final MainActivity on;
    View view;

    Page(MainActivity on) { this.on = on; }

    abstract View make();

    /** Something changed. */
    void update(JSONObject state) { }

    /** It is in front now, and nothing moves any more. */
    void settled() { }

    void gone() { }

    /** What is open inside the page and closes first. Null if there is nothing. */
    Layer layer() { return null; }

    /** How it is found again after Android has ended the app, or null. */
    String tag() { return null; }

    /** Whether it shows the words of a key. Then no picture of the screen can be taken, whatever the settings say. */
    boolean secret() { return this instanceof Start; }

    /** Where the system draws, and how high the keyboard stands. It is called for each step while the keyboard moves. */
    void fit(Insets bars, int keys) { view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keys)); }

    /** True if the page comes in and goes out in a way of its own. It says when it is done. */
    boolean enter(Runnable then) { return false; }

    boolean leave(Runnable then) { return false; }

    /** True if it follows the back gesture in a way of its own, from 0 to 1. */
    boolean follow(float p) { return false; }

    /** The gesture turned round. */
    void unfollow(Runnable then) { then.run(); }

    /** A column with room at the sides, a way back and a title. */
    LinearLayout plain(String title) {
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, Look.dp(on, 4), side, Look.dp(on, 28));
        if (on.deep()) {
            View b = Look.button(on, R.drawable.i_back, on.getColor(R.color.ink), "Back", on::back);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48));
            p.leftMargin = -Look.dp(on, 14);
            c.addView(b, p);
        }
        Look.add(c, Look.title(on, title), on.deep() ? 4 : 28);
        return c;
    }

    TextView say(LinearLayout to, String words, int above) {
        return Look.add(to, Look.text(on, words, 16, R.color.mid), above);
    }
}
