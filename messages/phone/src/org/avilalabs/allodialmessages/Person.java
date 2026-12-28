package org.avilalabs.allodialmessages;

import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/** One of them: the invitation, the words to compare, and what else there is to do. */
final class Person extends Page {
    private final int n;
    private LinearLayout c;
    private String shown = "";

    Person(MainActivity on, int n) {
        super(on);
        this.n = n;
    }

    static JSONObject find(JSONObject s, int n) {
        JSONArray all = s.optJSONArray("contacts");
        for (int i = 0; all != null && i < all.length(); i++)
            if (all.optJSONObject(i).optInt("n") == n) return all.optJSONObject(i);
        return null;
    }

    @Override View make() {
        c = Look.column(on);
        return Look.scroll(c);
    }

    @Override void update(JSONObject s) {
        JSONObject p = find(s, n);
        if (p == null) return;
        String key = p.optString("standing") + p.optString("words") + p.optBoolean("met") + p.optBoolean("compared")
            + p.optLong("kept_at") + p.optBoolean("second") + p.optString("name") + p.optString("letters") + p.optString("their_name");
        if (key.equals(shown)) return;
        shown = key;
        c.removeAllViews();
        LinearLayout in = plain(People.name(p));
        c.addView(in);
        String st = p.optString("standing"), theirs = p.optString("their_name");
        if (!theirs.isEmpty() && !theirs.equals(p.optString("name"))) say(in, "They call themselves " + theirs + ".", 6);
        switch (st) {
            case "invited" -> invited(in, p);
            case "answered" -> {
                say(in, "Your answer is on its way. If you are in one room, let them scan this code now. Then they know that the answer is "
                    + "yours.", 10);
                code(in, p.optString("confirm"));
            }
            case "used" -> say(in, "Somebody has answered this invitation before you. Tell the person who sent it, and ask for a new one. "
                + "Better, meet and scan it.", 10);
            case "expired" -> say(in, "Nobody answered it in 14 days. Remove it and make a new one.", 10);
            case "copied" -> {
                say(in, "Something at the host was written with your key for this person, and not by this phone. Either an old copy "
                    + "of the app's notes was put back, or somebody has copied your phone. Their phone could do it too, if it isn't as it should "
                    + "be. Nothing is sent until you decide.", 10);
                Look.add(in, Look.pill(on, Look.FULL, "It was me, go on", () -> on.command("go-on", n)), 18);
                say(in, "If it wasn't you, set up a new phone with your device. Your contacts then drop this one.", 14);
            }
            case "needs-device" -> say(in, "Your device has to sign that this is your phone now.", 10);
            default -> known(in, p);
        }
        Look.add(in, Look.pill(on, Look.SOFT, "Change the name", () -> rename(p)), 34);
        Look.add(in, Look.pill(on, Look.PLAIN, "Remove, with all messages", () -> remove(p)), 6);
    }

    private void invited(LinearLayout in, JSONObject p) {
        String l = p.optString("letters");
        say(in, "Let them scan this code with their phone. It works once.", 10);
        code(in, l);
        Look.add(in, Look.pill(on, Look.FULL, "Scan their code after that", this::scan), 20);
        say(in, "If you can't meet, send them the letters. Whoever sees them on the way can answer first, so compare the four words by "
            + "voice afterwards.", 24);
        LinearLayout r = Look.row(on);
        Look.add(r, Look.pill(on, Look.SOFT, "Copy", () -> {
            People.copy(on, l);
            on.tell("Copied.");
        }), 0, 0, 1);
        TextView b = Look.add(r, Look.pill(on, Look.SOFT, "Send", () -> on.startActivity(Intent.createChooser(
            new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, l), null))), 0, 0, 1);
        ((LinearLayout.LayoutParams) b.getLayoutParams()).leftMargin = Look.dp(on, 10);
        Look.add(in, r, 12);
    }

    private void known(LinearLayout in, JSONObject p) {
        if (p.optBoolean("second")) {
            TextView t = say(in, "Somebody else has answered the same invitation. Compare the words before you write anything.", 10);
            t.setTextColor(on.getColor(R.color.red));
        }
        if (p.optBoolean("met")) {
            say(in, "You have scanned the code on their phone, so nobody is in between.", 10);
            if (p.has("confirm")) {
                say(in, "Let them scan this one, so that they are sure too.", 10);
                code(in, p.optString("confirm"));
            }
        } else if (!p.optString("words").isEmpty()) {
            say(in, "Call them and read these words to each other. If they are the same on both phones, nobody is in between.", 10);
            TextView w = Look.weight(Look.text(on, p.optString("words"), 24, R.color.accent), 450);
            w.setGravity(Gravity.CENTER);
            w.setTextIsSelectable(true);
            w.setPadding(0, Look.dp(on, 22), 0, Look.dp(on, 22));
            w.setBackground(Look.round(on.getColor(R.color.side), Look.dp(on, 20)));
            Look.add(in, w, 16);
            boolean done = p.optBoolean("compared");
            Look.add(in, Look.pill(on, done ? Look.SOFT : Look.FULL, done ? "They were the same" : "They are the same",
                () -> on.command("compared", n, done ? 0 : 1)), 14);
            if (!done) Look.add(in, Look.pill(on, Look.PLAIN, "They are different", () -> {
                Sheet s = new Sheet(on, "Somebody is in between");
                Look.add(s.in, Look.text(on, "Then somebody reads along and can change what you write. Remove this contact and invite "
                    + "each other again, best in one room.", 16, R.color.mid), 10);
                Look.add(s.in, Look.pill(on, Look.FULL, "Remove", () -> gone(s)), 18);
            }), 4);
            if (p.has("confirm")) {
                say(in, "Or let them scan this, if you are in one room.", 24);
                code(in, p.optString("confirm"));
            } else Look.add(in, Look.pill(on, Look.SOFT, "Scan their code instead", this::scan), 10);
        }
        Look.add(in, Look.pill(on, Look.SOFT, "Write", () -> on.push(new Talk(on, n))), 24);
        if (p.has("kept_at")) say(in, "They aren't in your address book at the host yet. If you lose this phone before "
            + Talk.clock(on, p.optLong("kept_at")) + ", you have to invite each other again.", 24);
        TextView t = say(in, "Your device calls them " + p.optString("context") + ". They see this name too.", 24);
        t.setTextSize(14);
        t.setTextColor(on.getColor(R.color.dim));
    }

    private void scan() {
        on.camera(() -> on.push(new Scan(on, "Point it at their phone", t ->
            on.act(() -> Core.json("confirm", n, t), r -> on.tell(r.optBoolean("met") ? "It fits. Nobody is in between."
                : "Noted. When their answer comes, only the one with this code counts.")))));
    }

    private void rename(JSONObject p) {
        Sheet s = new Sheet(on, "Change the name");
        EditText e = Look.add(s.in, Look.field(on, "What you call them", false), 14);
        e.setText(p.optString("name"));
        Look.add(s.in, Look.text(on, "Your device keeps showing the first one.", 14, R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Change", () -> {
            s.close();
            on.command("rename", n, e.getText());
        }), 16);
    }

    private void remove(JSONObject p) {
        Sheet s = new Sheet(on, "Remove " + People.name(p));
        Look.add(s.in, Look.text(on, "All messages with them go from this phone. Theirs stay on their phone.", 16, R.color.mid), 10);
        Look.add(s.in, Look.pill(on, Look.FULL, "Remove", () -> gone(s)), 18);
    }

    private void gone(Sheet s) {
        s.close();
        Talk.keepTime(on, n, 0);
        Talk.UNSENT.remove(n);
        on.act(() -> Core.run("remove", n), r -> on.only(new People(on)));
    }

    private void code(LinearLayout in, String letters) {
        if (letters.isEmpty()) return;
        Code v = new Code(on);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 290), Look.dp(on, 290));
        p.gravity = Gravity.CENTER_HORIZONTAL;
        p.topMargin = Look.dp(on, 18);
        in.addView(v, p);
        on.act(() -> Core.run("code", letters), v::set);
    }

    /** A code to scan. It is dark on white in the dark theme too, since not every camera reads the other way round. */
    static final class Code extends View {
        private byte[] dots;
        private final Paint ink = new Paint();

        Code(MainActivity on) {
            super(on);
            setBackground(Look.round(-1, Look.dp(on, 20)));
            setContentDescription("A code to scan");
            ink.setColor(0xff0d0d0d);
        }

        void set(byte[] b) {
            dots = b;
            invalidate();
        }

        @Override protected void onDraw(Canvas c) {
            if (dots == null) return;
            int side = dots[0], one = getWidth() / (side + 8), at = (getWidth() - one * side) / 2;
            for (int y = 0; y < side; y++)
                for (int x = 0; x < side; x++)
                    if (dots[1 + y * side + x] != 0) c.drawRect(at + x * one, at + y * one, at + (x + 1) * one, at + (y + 1) * one, ink);
        }
    }
}
