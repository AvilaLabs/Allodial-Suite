package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Asks for the key when something has to be signed or opened with it. Whoever has words of their own types them, and the phone forgets them
 * right after. With the test words this stands in for a signing device, and shows what that would show, word for word.
 */
final class Device implements Layer {
    private final MainActivity on;
    private final FrameLayout all;
    private final LinearLayout screen;
    private final TextView step, found;
    private final boolean own;
    private String shown = "";
    private boolean busy;

    Device(MainActivity on) {
        this.on = on;
        own = on.state().optBoolean("own");
        all = new FrameLayout(on);
        all.setBackgroundColor(on.getColor(R.color.main));
        all.setClickable(true);
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, own ? side : side * 2, side, side);
        Look.add(c, Look.title(on, own ? "This needs your key" : "Your device"), 0);
        Look.add(c, Look.text(on, own ? "Type the words from your paper. The phone forgets them again right after." : "This page stands in for a signing "
            + "device. The real one has its own screen and buttons, so a phone that somebody has broken into can't press them. This one has test words "
            + "that everybody knows.", 15, R.color.mid), 10);
        found = Look.add(c, Look.text(on, "", 16, R.color.ink), 18);
        screen = Look.column(on);
        screen.setBackground(Look.round(own ? on.getColor(R.color.side) : 0xff0d0d0d, Look.dp(on, 18)));
        int in = own ? Look.dp(on, 16) : side;
        screen.setPadding(in, in, in, in);
        screen.setMinimumHeight(own ? 0 : Look.dp(on, 190));
        screen.setGravity(Gravity.CENTER_VERTICAL);
        Look.add(c, screen, own ? 14 : 24);
        step = Look.add(c, Look.text(on, "", 14, R.color.dim), 10);
        step.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout r = Look.row(on);
        Typing[] t = {null};
        TextView yes = Look.pill(on, Look.FULL, own ? "Confirm" : "Approve", () -> {
            if (!own) on.act(() -> Core.json("approve"), on::fresh);
            else confirm(t[0]);
        });
        Look.add(r, Look.pill(on, Look.SOFT, own ? "Not now" : "Refuse", on::refuse), 0, 0, 1);
        Look.add(r, yes, 0, 0, 1);
        ((LinearLayout.LayoutParams) yes.getLayoutParams()).leftMargin = Look.dp(on, 10);
        if (own) Typing.ready(on, () -> {
            t[0] = new Typing(on, null, () -> {
                int n = t[0].words().size();
                yes.setEnabled(n == 12 || n == 24);
                yes.setAlpha(yes.isEnabled() ? 1 : .4f);
                if (yes.isEnabled()) Typing.reach(yes);
            });
            Start.whole(c, t[0]);
            yes.setEnabled(false);
            yes.setAlpha(.4f);
            Look.add(c, r, 18);
        });
        else Look.add(c, r, 18);
        all.addView(Look.scroll(c));
        on.over().addView(all, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        fit(on.bars(), 0);
        on.hideKeys();
        Look.rise(all, 14);
    }

    private void confirm(Typing t) {
        if (busy) return;
        busy = true;
        String words = String.join(" ", t.words());
        on.act(() -> {
            try {
                Core.run("approve", words);
                return "";
            } catch (Core.Problem e) {
                return e.getMessage();
            }
        }, wrong -> {
            busy = false;
            if (wrong.isEmpty()) on.act(() -> Core.json("state"), on::fresh);
            else on.tell(Character.toUpperCase(wrong.charAt(0)) + wrong.substring(1) + (wrong.endsWith(".") ? "" : "."));
        });
    }

    void show(JSONObject d) {
        if (d.toString().equals(shown)) return;
        shown = d.toString();
        screen.removeAllViews();
        JSONArray lines = d.optJSONArray("lines");
        for (int i = 0; lines != null && i < lines.length(); i++) {
            if (own) {
                Look.add(screen, Look.text(on, lines.optString(i), i == 0 ? 14 : 16, i == 0 ? R.color.dim : R.color.ink), i == 0 ? 0 : 6);
                continue;
            }
            TextView t = new TextView(on);
            t.setText(lines.optString(i));
            t.setTypeface(Typeface.MONOSPACE);
            t.setTextColor(i == 0 ? 0xffffffff : 0xffd0d0d0);
            t.setTextSize(i == 0 ? 15 : 16);
            t.setLineSpacing(0, 1.25f);
            Look.add(screen, t, i == 0 ? 0 : 14);
        }
        JSONObject s = on.state();
        int n = s.optInt("found");
        JSONArray out = s.optJSONArray("left_out");
        found.setVisibility(s.has("found") ? View.VISIBLE : View.GONE);
        found.setText((n == 0 ? "The address book at the server is there, and nobody is in it. Contacts from the last hour before the phone was lost "
            + "are missing, and you have to invite each other again." : n == 1 ? "One contact was found in the address book at the server."
            : n + " contacts were found in the address book at the server.") + (out == null || out.length() == 0 ? ""
            : " These don't agree with what was written when you added them, so they are left out: " + out + "."));
        int of = d.optInt("of");
        step.setText(!own && of > 1 ? d.optInt("step") + " of " + of : "");
        step.setVisibility(step.length() == 0 ? View.GONE : View.VISIBLE);
        Look.rise(screen, 6);
    }

    @Override public void back() { on.refuse(); }

    @Override public void backAt(float p) { all.setTranslationY(Look.dp(on, 48) * p); }

    @Override public void backOff() { all.animate().translationY(0).setDuration(Look.SHORT); }

    @Override public void fit(Insets bars, int keys) {
        all.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keys));
    }

    void close() {
        FrameLayout from = on.over();
        if (!Look.moves()) from.removeView(all);
        else all.animate().alpha(0).setDuration(Look.SHORT).withEndAction(() -> from.removeView(all));
    }
}
