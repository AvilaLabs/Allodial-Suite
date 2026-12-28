package org.avilalabs.allodialmessages;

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

    void gone() { }

    /** True if the page comes in and goes out in a way of its own. */
    boolean enter() { return false; }

    boolean leave(Runnable then) { return false; }

    /** True if the page did something of its own with it. */
    boolean back() { return false; }

    /** A column with room at the sides, a way back and a title. */
    LinearLayout plain(String title) {
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, Look.dp(on, 8), side, Look.dp(on, 28));
        if (on.deep()) {
            TextView b = Look.pill(on, Look.PLAIN, "Back", on::pop);
            b.setPadding(0, b.getPaddingTop(), Look.dp(on, 22), b.getPaddingBottom());
            Look.add(c, b, 0, LinearLayout.LayoutParams.WRAP_CONTENT, 0);
        }
        Look.add(c, Look.title(on, title), on.deep() ? 6 : 28);
        return c;
    }

    TextView say(LinearLayout to, String words, int above) {
        return Look.add(to, Look.text(on, words, 16, R.color.mid), above);
    }
}
