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
 * right after. Whoever has a signing device confirms on that. With the test words this stands in for a signing device, and shows what that
 * would show, word for word.
 */
final class Device implements Layer {
    private final MainActivity on;
    private final FrameLayout all;
    private final LinearLayout screen;
    private final TextView step, found;
    private final boolean own, signer;
    private String shown = "";
    private boolean busy;

    Device(MainActivity on) {
        this.on = on;
        signer = on.state().optBoolean("signer") || on.state().optJSONObject("device") != null
            && on.state().optJSONObject("device").optBoolean("signer");
        own = on.state().optBoolean("own") && !signer;
        all = new FrameLayout(on);
        all.setBackgroundColor(on.getColor(R.color.main));
        all.setClickable(true);
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, own ? side : side * 2, side, side);
        Look.add(c, Look.title(on, signer ? "Confirm on your device" : own ? "This needs your key" : "Your device"), 0);
        String missing = signer ? Signer.missing(on) : null;
        Look.add(c, Look.text(on, missing != null ? missing : signer ? "Connect it to this phone with a cable." : own ? "Enter the words from your paper. They aren\'t "
            + "saved on this phone." : "This page stands in for a signing device, for testing. It uses public test words.", 15, R.color.mid), 10);
        found = Look.add(c, Look.text(on, "", 16, R.color.ink), 18);
        screen = Look.column(on);
        screen.setBackground(Look.round(own ? on.getColor(R.color.side) : 0xff0d0d0d, Look.dp(on, 18)));
        int in = own ? Look.dp(on, 16) : side;
        screen.setPadding(in, in, in, in);
        screen.setMinimumHeight(own ? 0 : Look.dp(on, 190));
        screen.setGravity(Gravity.CENTER_VERTICAL);
        Look.add(c, screen, own ? 14 : 24);
        screen.setVisibility(signer ? View.GONE : View.VISIBLE);
        step = Look.add(c, Look.text(on, "", 14, R.color.dim), 10);
        step.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout r = Look.row(on);
        Typing[] t = {null};
        TextView yes = Look.pill(on, Look.FULL, signer ? "Continue" : own ? "Confirm" : "Approve", () -> {
            if (signer) Signer.go(on);
            else if (!own) on.act(() -> Core.json("approve"), on::fresh);
            else confirm(t[0]);
        });
        Look.add(r, Look.pill(on, Look.SOFT, own || signer ? "Not now" : "Refuse", this::back), 0, 0, 1);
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
        if (signer) {
            found.setVisibility(View.GONE);
            step.setVisibility(View.GONE);
            return;
        }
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
        found.setText((n == 0 ? "Your address book is empty. Contacts added in the last hour before you lost the phone are missing. Invite "
            + "them again." : n == 1 ? "1 contact restored."
            : n + " contacts restored.") + (out == null || out.length() == 0 ? ""
            : " These were left out because their details changed after you added them: " + out + "."));
        int of = d.optInt("of");
        step.setText(!own && of > 1 ? d.optInt("step") + " of " + of : "");
        step.setVisibility(step.length() == 0 ? View.GONE : View.VISIBLE);
        Look.rise(screen, 6);
    }

    @Override public void back() {
        if (signer) Signer.stop(on);
        else on.refuse();
    }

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
