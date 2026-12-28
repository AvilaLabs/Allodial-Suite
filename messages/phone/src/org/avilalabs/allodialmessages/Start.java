package org.avilalabs.allodialmessages;

import android.text.InputType;
import android.view.View;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;

/** The first page. It chooses one of the made-up people and where the host is. */
final class Start extends Page {
    private int person;
    private TextView words;
    private final TextView[] pills = new TextView[4];

    Start(MainActivity on) { super(on); }

    @Override View make() {
        LinearLayout c = plain("Messages");
        say(c, "This is a try-out. An Allodial Key device should hold your keys, and here a page of the app stands in for it. So the app "
            + "only takes these four sets of words. Everybody knows them, so everybody can read what you write. Write nothing private.", 14);
        LinearLayout r = Look.row(on);
        for (int i = 0; i < 4; i++) {
            int k = i;
            pills[i] = Look.pill(on, Look.SOFT, "" + (i + 1), () -> choose(k));
            pills[i].setContentDescription("Set of words " + (i + 1));
            Look.add(r, pills[i], 0, 0, 1);
            if (i > 0) ((LinearLayout.LayoutParams) pills[i].getLayoutParams()).leftMargin = Look.dp(on, 8);
        }
        Look.add(c, r, 20);
        words = Look.add(c, Look.text(on, "", 14, R.color.dim), 10);
        say(c, "Take another number on each phone.", 10);
        EditText name = Look.add(c, Look.field(on, "Your name, as others will see it", false), 22);
        EditText host = Look.add(c, Look.field(on, "Address of the host", true), 10);
        host.setText("127.0.0.1:7600");
        CheckBox near = near(on);
        Look.add(c, near, 10);
        Look.add(c, Look.pill(on, Look.FULL, "Begin", () -> on.act(() ->
            Core.json("setup", person, host.getText(), near.isChecked() ? 1 : 0, pace(), name.getText()), on::fresh)), 24);
        Look.add(c, Look.pill(on, Look.SOFT, "This phone replaces another", () -> replace(host, near)), 10);
        choose(0);
        return Look.scroll(c);
    }

    /** Seconds between two blocks. Ten is what it is made for, and nobody wants to wait that long when trying it out. */
    static int pace() { return 1; }

    static CheckBox near(MainActivity on) {
        CheckBox b = new CheckBox(on);
        b.setText("The host is in my own network. The connection has no protection of its own, so whoever runs the network sees "
            + "what the host sees.");
        b.setTextSize(14);
        b.setTextColor(on.getColor(R.color.mid));
        b.setPadding(Look.dp(on, 8), 0, 0, 0);
        return b;
    }

    private void choose(int k) {
        person = k;
        for (int i = 0; i < 4; i++) {
            pills[i].setBackground(Look.round(on.getColor(i == k ? R.color.accent : R.color.on), Look.dp(on, 24)));
            pills[i].setTextColor(on.getColor(i == k ? R.color.on_accent : R.color.ink));
            pills[i].setSelected(i == k);
        }
        JSONArray p = on.state().optJSONArray("people");
        words.setText(p == null ? "" : p.optString(k));
    }

    private void replace(EditText host, CheckBox near) {
        Sheet s = new Sheet(on, "Replace a phone");
        Look.add(s.in, Look.text(on, "Your contacts come back, and they are told by your device that this is your phone now. Messages were only "
            + "on the old one and don't come back.", 15, R.color.mid), 8);
        EditText times = Look.add(s.in, Look.field(on, "How often it was replaced before", true), 16);
        times.setInputType(InputType.TYPE_CLASS_NUMBER);
        EditText days = Look.add(s.in, Look.field(on, "Days since it was lost, or nothing", true), 10);
        days.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        Look.add(s.in, Look.pill(on, Look.FULL, "Go on", () -> {
            s.close();
            String t = times.getText().toString(), d = days.getText().toString();
            on.act(() -> Core.json("replace", person, host.getText(), near.isChecked() ? 1 : 0, pace(), "",
                t.isEmpty() ? "0" : t, d.isEmpty() ? "0" : d), on::fresh);
        }), 20);
    }
}
