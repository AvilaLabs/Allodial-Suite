package org.avilalabs.allodialmessages;

import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/** The last calls with everybody. */
final class Recent extends Page {
    private LinearLayout c;
    private String shown = "";
    private long version = -1;

    Recent(MainActivity on) { super(on); }

    @Override String tag() { return "calls"; }

    @Override View make() {
        c = Look.column(on);
        return Look.scroll(c);
    }

    @Override void update(JSONObject s) {
        long v = s.optLong("version");
        if (v == version) return;
        version = v;
        on.act(() -> Core.json("calls"), r -> show(s, r.optJSONArray("calls")));
    }

    private void show(JSONObject s, JSONArray all) {
        String now = String.valueOf(all);
        if (now.equals(shown)) return;
        shown = now;
        c.removeAllViews();
        LinearLayout in = plain("Recent calls");
        c.addView(in);
        if (all == null || all.length() == 0) {
            say(in, "There are none yet. The buttons for calling are at the top of each conversation.", 12);
            return;
        }
        LinearLayout k = Look.card(in, 18);
        for (int i = 0; i < all.length(); i++) {
            JSONObject x = all.optJSONObject(i), p = Person.find(s, x.optInt("n"));
            if (p == null) continue;
            int n = x.optInt("n");
            boolean video = x.optBoolean("video");
            long long_ = x.optLong("seconds");
            String who = People.name(p), more = x.optString("text") + (long_ > 0 ? ", " + Voice.time(long_ * 1000) : "") + "\n" + Talk.when(on, x.optLong("at"));
            LinearLayout r = Look.line(k, video ? R.drawable.i_video : R.drawable.i_call, who, more, Look.button(on, video ? R.drawable.i_video : R.drawable.i_call,
                on.getColor(R.color.accent), (video ? "Video call to " : "Call ") + who, () -> Calls.start(on, n, video)), () -> on.push(new Talk(on, n)));
            if (x.optBoolean("missed")) ((TextView) ((LinearLayout) r.getChildAt(1)).getChildAt(1)).setTextColor(on.getColor(R.color.red));
        }
    }
}
