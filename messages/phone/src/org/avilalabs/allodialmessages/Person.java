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
    /** How one came here: to look something up, beside the other person, or with an invitation to send. */
    static final int LOOK = 0, NEAR = 1, FAR = 2;

    private final int n;
    private int way;
    private LinearLayout c;
    private String shown = "";

    Person(MainActivity on, int n) { this(on, n, LOOK); }

    Person(MainActivity on, int n, int way) {
        super(on);
        this.n = n;
        this.way = way;
    }

    @Override String tag() { return "person:" + n; }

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
        String st = p.optString("standing");
        if (way == FAR && was.equals("invited") && st.equals("connected") && on.front() == this) {
            // They have answered. The conversation is what one was waiting for.
            way = LOOK;
            on.main.post(() -> { if (on.front() == this) on.swap(new Talk(on, n)); });
            return;
        }
        String key = st + p.optString("words") + p.optBoolean("met") + p.optBoolean("compared") + p.optBoolean("strange") + p.optBoolean("many") + p.optBoolean("newer")
            + p.optLong("kept_at") + p.optBoolean("second") + p.optString("name") + p.optString("letters") + p.optString("their_name")
            + p.optInt("drawn") + p.optString("face") + p.optBoolean("muted") + p.optInt("pin") + p.optInt("gone") + p.has("confirm") + way;
        if (key.equals(shown)) return;
        boolean again = !shown.isEmpty();
        // While both stand there, their answer is the moment to go on.
        if (again && way == NEAR && !st.equals(was) && st.equals("connected")) Look.thump(c);
        was = st;
        shown = key;
        c.removeAllViews();
        boolean met = p.optBoolean("met"), known = st.equals("connected") || st.equals("answered");
        LinearLayout in;
        if (n == People.SELF) in = self(p);
        else if (way == NEAR && st.equals("invited")) in = show(p);
        else if (way == NEAR && known && met && p.has("confirm")) in = back(p);
        else if (way == NEAR && known && !met && !p.optString("words").isEmpty()) in = theirs(p);
        else if (way == NEAR && met) in = done(p);
        else in = all(p, st);
        c.addView(in);
        if (again && way != LOOK) Look.rise(in, 12);
    }

    private String was = "";

    // -- beside each other

    /** The first step for the one who invites. */
    private LinearLayout show(JSONObject p) {
        String who = People.name(p);
        LinearLayout in = plain("Let " + who + " scan this");
        steps(in, 0, who + " scans you", "You scan " + who);
        code(in, p.optString("letters"));
        TextView t = say(in, who + " taps Add someone, then Scan their code.", 18);
        t.setGravity(Gravity.CENTER);
        Look.add(in, Look.pill(on, Look.FULL, "Next: scan " + who + "'s code", this::scan), 20);
        Look.add(in, Look.pill(on, Look.PLAIN, "Not together? Send it instead", () -> {
            way = FAR;
            update(on.state());
        }), 4);
        return in;
    }

    /** The second one for them, after the other phone was heard from. */
    private LinearLayout theirs(JSONObject p) {
        String who = People.name(p);
        LinearLayout in = plain("Now scan " + who + "'s code");
        steps(in, 1, who + " scanned you", "You scan " + who);
        View v = Look.small(on, R.drawable.i_scan, R.color.accent);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 120), Look.dp(on, 120));
        q.gravity = Gravity.CENTER_HORIZONTAL;
        q.topMargin = Look.dp(on, 44);
        in.addView(v, q);
        TextView t = say(in, "It's on " + who + "'s phone now.", 26);
        t.setGravity(Gravity.CENTER);
        Look.add(in, Look.pill(on, Look.FULL, "Open the camera", this::scan), 26);
        Look.add(in, Look.pill(on, Look.PLAIN, "Compare four words instead", () -> {
            way = LOOK;
            update(on.state());
        }), 4);
        return in;
    }

    /** The second one for the one who scanned first. */
    private LinearLayout back(JSONObject p) {
        String who = People.name(p);
        LinearLayout in = plain("Now let " + who + " scan this");
        steps(in, 1, "You scanned " + who, who + " scans you");
        code(in, p.optString("confirm"));
        TextView t = say(in, who + "'s phone asks for it by itself.", 18);
        t.setGravity(Gravity.CENTER);
        Look.add(in, Look.pill(on, Look.FULL, "Done", () -> on.swap(new Talk(on, n))), 20);
        return in;
    }

    private LinearLayout done(JSONObject p) {
        String who = People.name(p);
        LinearLayout in = plain("You're connected");
        Done d = new Done(on);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 132), Look.dp(on, 132));
        q.gravity = Gravity.CENTER_HORIZONTAL;
        q.topMargin = Look.dp(on, 56);
        in.addView(d, q);
        TextView t = say(in, "You and " + who + " scanned each other's codes, so nobody is in between.", 30);
        t.setGravity(Gravity.CENTER);
        Look.add(in, Look.pill(on, Look.FULL, "Write to " + who, () -> on.swap(new Talk(on, n))), 28);
        return in;
    }

    /** A check that is written once. */
    private static final class Done extends View {
        private final Ink ink;
        private final Spring at = new Spring(0, .003f, v -> invalidate());

        Done(MainActivity on) {
            super(on);
            ink = new Ink(on);
            at.like(.55f, .7f);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            postDelayed(() -> at.go(1), 120);
        }

        @Override protected void onDraw(Canvas c) {
            float v = at.now(), x = getWidth() / 2f, y = getHeight() / 2f;
            ink.fill.setColor(ink.accent);
            c.drawCircle(x, y, x * .82f * Math.max(0, v), ink.fill);
            Prove.check(c, x, y, x * .36f, Look.clamp(v, 0, 1), ink.onAccent, ink);
        }
    }

    private void steps(LinearLayout in, int now, String a, String b) {
        LinearLayout r = Look.row(on);
        for (int i = 0; i < 2; i++) {
            boolean past = i < now, is = i == now;
            TextView k = Look.weight(Look.text(on, past ? "" : "" + (i + 1), 13, is ? R.color.on_accent : R.color.mid), 620);
            k.setGravity(Gravity.CENTER);
            k.setBackground(Look.round(on.getColor(is ? R.color.accent : R.color.on), Look.dp(on, 12)));
            if (past) k.setForeground(Look.icon(on, R.drawable.i_check, on.getColor(R.color.accent)));
            LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 24), Look.dp(on, 24));
            if (i > 0) q.leftMargin = Look.dp(on, 18);
            r.addView(k, q);
            TextView t = Look.text(on, i == 0 ? a : b, 14.5f, is ? R.color.ink : R.color.dim);
            if (is) Look.weight(t, 550);
            t.setPadding(Look.dp(on, 8), 0, 0, 0);
            r.addView(t, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }
        r.setContentDescription("Step " + (now + 1) + " of 2, " + (now == 0 ? a : b));
        Look.add(in, r, 14);
    }

    // -- the page itself

    private LinearLayout all(JSONObject p, String st) {
        String who = People.name(p), theirs = p.optString("their_name");
        LinearLayout in = plain("");
        in.removeViewAt(in.getChildCount() - 1);
        Face f = new Face(on);
        f.set(p);
        f.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        f.setContentDescription("Change the picture");
        f.setAccessibilityDelegate(Look.BUTTON);
        f.setOnClickListener(v -> picture(p));
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 112), Look.dp(on, 112));
        q.gravity = Gravity.CENTER_HORIZONTAL;
        in.addView(f, q);
        TextView name = Look.title(on, who);
        name.setGravity(Gravity.CENTER);
        Look.add(in, name, 14);
        if (!theirs.isEmpty() && !theirs.equals(p.optString("name"))) {
            TextView t = Look.add(in, Look.text(on, "Goes by " + theirs, 15, R.color.dim), 3);
            t.setGravity(Gravity.CENTER);
        }
        boolean known = switch (st) {
            case "invited", "answered", "used", "expired", "copied", "needs-device" -> false;
            default -> true;
        };
        if (known) tools(in, p);
        switch (st) {
            case "invited" -> invited(in, p);
            case "answered" -> {
                LinearLayout k = note(in, R.drawable.i_clock, "Almost there", "Your answer is on its way to " + who + ". If you're together, let them scan this now.");
                if (p.has("confirm")) code(k, p.optString("confirm"));
            }
            case "used" -> note(in, R.drawable.i_info, "This invitation was used", "Someone answered it before you did. Tell " + who + ", and ask for a new one. Better "
                + "yet, meet and scan each other's codes.");
            case "expired" -> note(in, R.drawable.i_clock, "This invitation has expired", "Nobody answered it in 14 days. Delete it and make a new one.");
            case "copied" -> {
                LinearLayout k = note(in, R.drawable.i_info, "Someone else is using your key", "Something was written with your key for " + who + ", and not by this phone. "
                    + "Either an old copy of the app's data was put back, or somebody copied your phone. Their phone could do it too, if it isn't as it should be. "
                    + "Nothing is sent until you decide.");
                Look.add(k, Look.pill(on, Look.FULL, "It was me, continue", () -> on.command("go-on", n)), 16);
                say(k, "If it wasn't you, set up a new phone with your key. Your contacts then drop this one.", 14);
            }
            case "needs-device" -> note(in, R.drawable.i_shield, "Your key has to sign", "It tells " + who + " that this is your phone now.");
            default -> trust(in, p);
        }
        if (known) more(in, p);
        LinearLayout k = Look.card(in, known ? 12 : 22);
        Look.line(k, R.drawable.i_edit, "Rename", null, null, () -> rename(p));
        LinearLayout out = Look.line(k, R.drawable.i_trash, known ? "Delete contact and messages" : "Delete", null, null, () -> remove(on, p));
        ((TextView) ((LinearLayout) out.getChildAt(1)).getChildAt(0)).setTextColor(on.getColor(R.color.red));
        ((android.widget.ImageView) out.getChildAt(0)).setImageDrawable(Look.icon(on, R.drawable.i_trash, on.getColor(R.color.red)));
        if (known) {
            TextView t = say(in, "Your key knows them as " + p.optString("context") + ". They can see this name.", 18);
            t.setTextSize(13.5f);
            t.setTextColor(on.getColor(R.color.dim));
            t.setPadding(Look.dp(on, 4), 0, Look.dp(on, 4), 0);
        }
        return in;
    }

    /** What there is to set for notes to oneself. */
    private LinearLayout self(JSONObject p) {
        LinearLayout in = plain("");
        in.removeViewAt(in.getChildCount() - 1);
        Face f = new Face(on);
        f.set(p);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 112), Look.dp(on, 112));
        q.gravity = Gravity.CENTER_HORIZONTAL;
        in.addView(f, q);
        TextView name = Look.title(on, People.name(p));
        name.setGravity(Gravity.CENTER);
        Look.add(in, name, 14);
        tools(in, p);
        LinearLayout k = Look.card(in, 22);
        kept(k, p);
        LinearLayout out = Look.line(Look.card(in, 12), R.drawable.i_trash, "Delete all notes", null, null, () -> remove(on, p));
        ((TextView) ((LinearLayout) out.getChildAt(1)).getChildAt(0)).setTextColor(on.getColor(R.color.red));
        ((android.widget.ImageView) out.getChildAt(0)).setImageDrawable(Look.icon(on, R.drawable.i_trash, on.getColor(R.color.red)));
        return in;
    }

    private void tools(LinearLayout in, JSONObject p) {
        boolean muted = p.optBoolean("muted"), pin = p.optInt("pin") > 0;
        LinearLayout r = Look.row(on);
        tool(r, R.drawable.i_chat, "Write", false, () -> {
            // Often it was opened from there.
            on.pop();
            if (!(on.front() instanceof Talk)) on.push(new Talk(on, n));
        });
        tool(r, R.drawable.i_search, "Search", false, () -> on.push(new Find(on, n)));
        tool(r, R.drawable.i_pin, pin ? "Pinned" : "Pin", pin, () -> on.command("pin", n, pin ? 0 : 1));
        if (!People.alone(p)) tool(r, muted ? R.drawable.i_mute : R.drawable.i_bell, muted ? "Muted" : "Mute", muted, () -> on.command("mute", n, muted ? 0 : 1));
        Look.add(in, r, 20);
    }

    private void tool(LinearLayout to, int icon, String words, boolean is, Runnable tap) {
        LinearLayout b = Look.column(on);
        b.setGravity(Gravity.CENTER);
        b.setPadding(0, Look.dp(on, 11), 0, Look.dp(on, 9));
        b.addView(Look.small(on, icon, is ? R.color.on_accent : R.color.ink), new LinearLayout.LayoutParams(Look.dp(on, 24), Look.dp(on, 24)));
        TextView t = Look.weight(Look.text(on, words, 13, is ? R.color.on_accent : R.color.ink), 480);
        t.setSingleLine();
        t.setGravity(Gravity.CENTER);
        Look.add(b, t, 4);
        Look.press(b, Look.round(on.getColor(is ? R.color.accent : R.color.on), Look.dp(on, 18)), Look.dp(on, 18), tap);
        Look.gives(b);
        b.setContentDescription(words);
        b.setSelected(is);
        b.setAccessibilityDelegate(Look.BUTTON);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
        if (to.getChildCount() > 0) q.leftMargin = Look.dp(on, 8);
        to.addView(b, q);
    }

    /** Something that has to be said, on a ground of its own. */
    private LinearLayout note(LinearLayout in, int icon, String title, String words) {
        LinearLayout k = Look.card(in, 22);
        int side = Look.dp(on, 18);
        k.setPadding(side, side, side, side);
        LinearLayout r = Look.row(on);
        r.addView(Look.small(on, icon, R.color.accent), new LinearLayout.LayoutParams(Look.dp(on, 26), Look.dp(on, 26)));
        TextView t = Look.weight(Look.text(on, title, 18, R.color.ink), 560);
        t.setPadding(Look.dp(on, 11), 0, 0, 0);
        t.setAccessibilityHeading(true);
        Look.add(r, t, 0, 0, 1);
        k.addView(r);
        if (words != null) say(k, words, 9).setTextSize(15.5f);
        return k;
    }

    /** Whether it is certain who is at the other end, and what to do if it isn't. */
    private void trust(LinearLayout in, JSONObject p) {
        String who = People.name(p);
        boolean met = p.optBoolean("met"), compared = p.optBoolean("compared");
        if (p.optBoolean("second") && !met && !compared) note(in, R.drawable.i_info, "Two people answered", "Your invitation was answered twice. Compare the words before you "
            + "write anything.");
        if (p.optBoolean("strange")) note(in, R.drawable.i_info, "Other keys than on the day you met", who + "'s app has sent other keys for Pay and Drive than back then. "
            + "The ones from that day stay in use. Ask " + who + " about it when you meet.");
        if (p.optBoolean("newer")) note(in, R.drawable.i_info, "This app needs an update", who + " has a new phone with a newer version. Update this app, so that it can check that it's really "
            + who + "'s.");
        if (p.optBoolean("many")) note(in, R.drawable.i_info, "Several keys together", who + " keeps their key on several devices. This version can't follow them to a new phone yet. "
            + "If they get one, you add each other again.");
        if (met || compared) {
            LinearLayout k = note(in, R.drawable.i_shield, met ? "Checked in person" : "Checked by phone", met ? "You scanned the code on " + who + "'s phone, so nobody is in between."
                : "You both had the same four words, so nobody is in between.");
            say(k, "Your messages are only on your two phones. If you lose this one, your key brings back your contacts for up to 90 days, and not the messages.", 9)
                .setTextSize(13.5f);
            if (met && p.has("confirm")) Look.add(k, Look.pill(on, Look.SOFT, "Let " + who + " scan you too", () -> {
                Sheet s = new Sheet(on, "Let " + who + " scan this");
                code(s.in, p.optString("confirm"));
            }), 14);
            if (!met) Look.add(k, Look.pill(on, Look.SOFT, "Show the words again", () -> {
                Sheet s = new Sheet(on, "Your four words");
                words(s.in, p.optString("words"));
                Look.add(s.in, Look.pill(on, Look.PLAIN, "Mark as not checked", () -> {
                    s.close();
                    on.command("compared", n, 0);
                }), 8);
            }), 14);
        } else if (!p.optString("words").isEmpty()) {
            LinearLayout k = note(in, R.drawable.i_shield, "Is it really " + who + "?", "Call " + who + " and read these four words to each other. If yours are the same, nobody "
                + "is in between.");
            words(k, p.optString("words"));
            Look.add(k, Look.pill(on, Look.FULL, "They're the same", () -> {
                Look.thump(view);
                on.command("compared", n, 1);
            }), 16);
            Look.add(k, Look.pill(on, Look.PLAIN, "They're different", () -> {
                Sheet s = new Sheet(on, "Someone is in between");
                Look.add(s.in, Look.text(on, "They can read along and change what you write. Delete this contact and add each other again, if you can while "
                    + "you're together.", 16, R.color.mid), 10);
                Look.add(s.in, Look.pill(on, Look.FULL, "Delete contact", () -> gone(on, s, n)), 18);
                Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
            }), 2);
            LinearLayout m = Look.card(in, 12);
            Look.line(m, R.drawable.i_scan, "You're together? Scan instead", null, Look.small(on, R.drawable.i_next, R.color.dim), this::scan);
        }
    }

    /** Two and two, large enough to be read aloud over the phone. */
    private void words(LinearLayout in, String all) {
        String[] w = all.trim().split("[\\s,]+");
        LinearLayout g = Look.column(on);
        for (int i = 0; i < w.length; i += 2) {
            LinearLayout r = Look.row(on);
            for (int j = i; j < i + 2; j++) {
                TextView t = Look.weight(Look.text(on, j < w.length ? w[j] : "", 23, R.color.accent), 520);
                t.setGravity(Gravity.CENTER);
                t.setSingleLine();
                t.setAutoSizeTextTypeUniformWithConfiguration(12, 23, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
                t.setBackground(Look.round(on.getColor(R.color.main), Look.dp(on, 16)));
                t.setPadding(Look.dp(on, 6), 0, Look.dp(on, 6), 0);
                LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, Look.dp(on, 62), 1);
                if (j > i) q.leftMargin = Look.dp(on, 8);
                r.addView(t, q);
            }
            Look.add(g, r, i == 0 ? 0 : 8);
        }
        g.setContentDescription("Your four words: " + String.join(", ", w));
        Look.add(in, g, 16);
    }

    private void more(LinearLayout in, JSONObject p) {
        String who = People.name(p);
        LinearLayout k = Look.card(in, 12);
        Look.line(k, R.drawable.i_spark, "Check that it's really " + who, who + " confirms it with their key. Somebody who only has " + who + "'s phone can't.",
            Look.small(on, R.drawable.i_next, R.color.dim), () -> Prove.ask(on, n, who));
        kept(k, p);
        if (p.has("kept_at")) {
            TextView t = say(in, who + " isn't in your address book at the host yet. If you lose this phone before " + Talk.clock(on, p.optLong("kept_at"))
                + ", you have to add each other again.", 14);
            t.setTextSize(13.5f);
            t.setPadding(Look.dp(on, 4), 0, Look.dp(on, 4), 0);
        }
    }

    /** How long messages stay, and what lies there. */
    private void kept(LinearLayout k, JSONObject p) {
        int gone = p.optInt("gone");
        Look.line(k, R.drawable.i_clock, "Disappearing messages", gone == 0 ? "Off" : "After " + Talk.timeName(gone), Look.small(on, R.drawable.i_next, R.color.dim),
            () -> Talk.times(on, n, gone));
        Look.line(k, R.drawable.i_picture, "Photos and files", null, Look.small(on, R.drawable.i_next, R.color.dim), () -> on.push(new Storage(on, n)));
    }

    /** A photo, a drawn face, or the letter. */
    private void picture(JSONObject p) {
        Sheet s = new Sheet(on, "Picture of " + People.name(p));
        Look.add(s.in, Look.text(on, "Only you see it.", 14, R.color.dim), 6);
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
        Look.add(s.in, Look.pill(on, Look.SOFT, "More faces", more[0]), 12);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Choose a photo", () -> {
            s.close();
            Intent i = android.os.Build.VERSION.SDK_INT >= 33 ? new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*")
                : new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
            on.pick(i, u -> Pictures.setFace(on, n, u));
        }), 8);
        if (p.optInt("drawn") > 0 || p.has("face")) Look.add(s.in, Look.pill(on, Look.PLAIN, "Use the letter", () -> {
            s.close();
            on.command("set-face", n, 0, new byte[0]);
        }), 4);
    }

    private void invited(LinearLayout in, JSONObject p) {
        String l = p.optString("letters"), who = People.name(p);
        LinearLayout k = note(in, R.drawable.i_forward, "Send " + who + " the invitation", "It works once, and for 14 days. When " + who + " has used it, you compare four words "
            + "on a call. Somebody who sees it on the way could be faster.");
        LinearLayout r = Look.row(on);
        Look.add(r, Look.pill(on, Look.FULL, "Send", () -> on.startActivity(Intent.createChooser(
            new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, Draft.message(l)), null))), 0, 0, 1);
        TextView b = Look.add(r, Look.pill(on, Look.SOFT, "Copy", () -> {
            People.copy(on, Draft.message(l));
            on.tell("Copied");
        }), 0, 0, 1);
        ((LinearLayout.LayoutParams) b.getLayoutParams()).leftMargin = Look.dp(on, 10);
        Look.add(k, r, 16);
        LinearLayout m = Look.card(in, 12);
        Look.line(m, R.drawable.i_code, "You're together? Show the code", null, Look.small(on, R.drawable.i_next, R.color.dim), () -> {
            way = NEAR;
            update(on.state());
        });
    }

    private void scan() {
        String who = People.name(find(on.state(), n));
        on.camera(() -> on.push(new Scan<>(on, "Scan " + who + "'s code", "It's on " + who + "'s phone, right after they scanned yours.", t ->
            Core.json("confirm", n, t), r -> {
                way = NEAR;
                if (!r.optBoolean("met")) on.tell("Got it. Waiting for " + who + "'s phone.");
                update(on.state());
            })));
    }

    private void rename(JSONObject p) {
        Sheet s = new Sheet(on, "Rename");
        EditText e = Look.add(s.in, Look.field(on, "Name", false), 14);
        e.setSingleLine();
        e.setText(p.optString("name"));
        Look.add(s.in, Look.text(on, "Your key keeps using the first name.", 14, R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Save", () -> {
            s.close();
            on.command("rename", n, e.getText());
        }), 16);
    }

    static void remove(MainActivity on, JSONObject p) {
        Sheet s = new Sheet(on, People.alone(p) ? "Delete all notes?" : "Delete " + People.name(p) + "?");
        Look.add(s.in, Look.text(on, People.alone(p) ? "There is no other copy." : "The contact and all messages are deleted from this phone. " + People.name(p) + " keeps a copy.", 16, R.color.mid), 10);
        Look.add(s.in, Look.pill(on, Look.FULL, "Delete", () -> gone(on, s, p.optInt("n"))), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    private static void gone(MainActivity on, Sheet s, int n) {
        s.close();
        on.act(() -> Core.run("remove", n), r -> { if (!(on.front() instanceof People)) on.only(new People(on)); });
    }

    private void code(LinearLayout in, String letters) {
        if (letters.isEmpty()) return;
        Code v = new Code(on);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 288), Look.dp(on, 288));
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
