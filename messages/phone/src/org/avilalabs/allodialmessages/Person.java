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
            + p.optLong("kept_at") + p.optBoolean("second") + p.optString("name") + p.optString("letters") + p.optString("their_name")
            + p.optInt("drawn") + p.optString("face") + p.optBoolean("muted") + p.optInt("pin");
        if (key.equals(shown)) return;
        shown = key;
        c.removeAllViews();
        LinearLayout in = plain(People.name(p));
        c.addView(in);
        head(in, p);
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
        Look.add(in, Look.pill(on, Look.PLAIN, "Remove, with all messages", () -> remove(on, p)), 6);
    }

    /** The picture, and what is wanted most. */
    private void head(LinearLayout in, JSONObject p) {
        LinearLayout r = Look.row(on);
        Face f = new Face(on);
        f.set(p);
        f.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        f.setContentDescription("Change the picture");
        f.setAccessibilityDelegate(Look.BUTTON);
        f.setOnClickListener(v -> picture(p));
        r.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 92), Look.dp(on, 92)));
        r.addView(new View(on), new LinearLayout.LayoutParams(0, 1, 1));
        boolean muted = p.optBoolean("muted"), pin = p.optInt("pin") > 0;
        int ink = on.getColor(R.color.ink), soft = on.getColor(R.color.on), full = on.getColor(R.color.accent), white = on.getColor(R.color.on_accent);
        View[] all = {Look.button(on, R.drawable.i_search, ink, "Search in this conversation", () -> { }),
            Look.button(on, R.drawable.i_pin, pin ? white : ink, pin ? "Take it down from the top" : "Keep it at the top", () -> { }),
            Look.button(on, R.drawable.i_mute, muted ? white : ink, muted ? "Say when something comes" : "Don't say when something comes", () -> { })};
        for (int i = 0; i < all.length; i++) {
            Look.press(all[i], Look.round(i == 1 && pin || i == 2 && muted ? full : soft, Look.dp(on, 25)), Look.dp(on, 25), tap(i, pin, muted));
            LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 50), Look.dp(on, 50));
            q.leftMargin = Look.dp(on, 10);
            r.addView(all[i], q);
        }
        Look.add(in, r, 16);
    }

    private Runnable tap(int i, boolean pin, boolean muted) {
        return switch (i) {
            case 0 -> () -> on.push(new Find(on, n));
            case 1 -> () -> on.command("pin", n, pin ? 0 : 1);
            default -> () -> on.command("mute", n, muted ? 0 : 1);
        };
    }

    /** A photo, a drawn face, or the letter. */
    private void picture(JSONObject p) {
        Sheet s = new Sheet(on, "Picture of " + People.name(p));
        Look.add(s.in, Look.text(on, "Only you see it. It stays on this phone, sealed like the messages.", 14, R.color.dim), 6);
        LinearLayout[] rows = {Look.row(on), Look.row(on)};
        Runnable[] more = {null};
        more[0] = () -> {
            for (LinearLayout r : rows) {
                r.removeAllViews();
                for (int i = 0; i < 4; i++) {
                    int k = 1 + new java.util.Random().nextInt(Face.ALL);
                    Face f = new Face(on);
                    f.draw(k);
                    f.setPadding(0, 0, 0, 0);
                    f.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
                    f.setContentDescription("A drawn face");
                    f.setAccessibilityDelegate(Look.BUTTON);
                    f.setOnClickListener(v -> {
                        s.close();
                        on.command("set-face", n, k, new byte[0]);
                    });
                    LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, Look.dp(on, 68), 1);
                    q.setMargins(Look.dp(on, 4), Look.dp(on, 5), Look.dp(on, 4), Look.dp(on, 5));
                    r.addView(f, q);
                    if (!Look.moves()) continue;
                    f.setScaleX(.6f);
                    f.setScaleY(.6f);
                    f.animate().scaleX(1).scaleY(1).setStartDelay(i * 25L).setDuration(260)
                        .setInterpolator(new android.view.animation.OvershootInterpolator(1.8f));
                }
            }
        };
        more[0].run();
        Look.add(s.in, rows[0], 14);
        Look.add(s.in, rows[1], 0);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Other faces", more[0]), 12);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Take a photo from this phone", () -> {
            s.close();
            Intent i = android.os.Build.VERSION.SDK_INT >= 33 ? new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*")
                : new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
            on.pick(i, u -> Pictures.setFace(on, n, u));
        }), 8);
        if (p.optInt("drawn") > 0 || p.has("face")) Look.add(s.in, Look.pill(on, Look.PLAIN, "Only the letter", () -> {
            s.close();
            on.command("set-face", n, 0, new byte[0]);
        }), 4);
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
                Look.add(s.in, Look.pill(on, Look.FULL, "Remove", () -> gone(on, s, n)), 18);
            }), 4);
            if (p.has("confirm")) {
                say(in, "Or let them scan this, if you are in one room.", 24);
                code(in, p.optString("confirm"));
            } else Look.add(in, Look.pill(on, Look.SOFT, "Scan their code instead", this::scan), 10);
        }
        Look.add(in, Look.pill(on, Look.SOFT, "Write", () -> {
            // Often it was opened from there.
            on.pop();
            if (!(on.front() instanceof Talk)) on.push(new Talk(on, n));
        }), 24);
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

    static void remove(MainActivity on, JSONObject p) {
        Sheet s = new Sheet(on, "Remove " + People.name(p));
        Look.add(s.in, Look.text(on, "All messages with them go from this phone. Theirs stay on their phone.", 16, R.color.mid), 10);
        Look.add(s.in, Look.pill(on, Look.FULL, "Remove", () -> gone(on, s, p.optInt("n"))), 18);
    }

    private static void gone(MainActivity on, Sheet s, int n) {
        s.close();
        on.act(() -> Core.run("remove", n), r -> { if (!(on.front() instanceof People)) on.only(new People(on)); });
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
