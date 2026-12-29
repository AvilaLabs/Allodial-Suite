package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.text.InputType;
import android.view.MotionEvent;
import android.view.View;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import org.json.JSONArray;

/**
 * The first start: a server, a key and a name. One step is shown at a time, and back leads to the one before. The words of the key are only
 * here, and the core forgets them when it has made what the phone needs from them.
 */
final class Start extends Page {
    private interface Step { View make(); }

    /** Seconds between two blocks. Ten is what it is made for, and nobody wants to wait that long when trying it out. */
    static int pace() { return 1; }

    private final ArrayDeque<Step> steps = new ArrayDeque<>();
    private final Layer layer = this::back;
    /** Where and when somebody touched the screen. It is mixed into a new key, which doesn't depend on it. */
    private final MessageDigest touches;
    private FrameLayout all;
    private String host = "", invitation = "", words = "";
    private boolean lost, busy;
    /** What the one who invited is called, if the words turn out to be in use already. */
    private String inviter = "";
    /** The camera read the invitation, and it was on the phone of the person it is from. Only then nobody can be in between. */
    private boolean scanned, met;

    Start(MainActivity on) {
        super(on);
        try {
            touches = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override boolean secret() { return true; }

    @Override Layer layer() { return steps.size() > 1 ? layer : null; }

    @Override View make() {
        all = new FrameLayout(on) {
            @Override public boolean dispatchTouchEvent(MotionEvent e) {
                touches.update(ByteBuffer.allocate(24).putLong(System.nanoTime()).putLong(e.getEventTime()).putFloat(e.getRawX())
                    .putFloat(e.getRawY()).array());
                return super.dispatchTouchEvent(e);
            }
        };
        go(this::welcome);
        return all;
    }

    @Override void fit(Insets bars, int keys) { super.fit(bars, keys); }

    // -- from step to step

    private void go(Step s) {
        steps.push(s);
        show(18);
    }

    private void back() {
        if (busy || steps.size() < 2) return;
        steps.pop();
        show(-18);
    }

    private void show(float from) {
        on.hideKeys();
        View v = Look.scroll(steps.peek().make());
        all.removeAllViews();
        all.addView(v, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Look.moves()) {
            v.setAlpha(0);
            v.setTranslationX(Look.dp(on, from));
            v.animate().alpha(1).translationX(0).setDuration(220).setInterpolator(Look.EASE);
        }
        on.arm();
    }

    /** A column with a title. What is added after `room` stands at the bottom of the screen. */
    private LinearLayout page(String title, String says) {
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, Look.dp(on, 4), side, Look.dp(on, 22));
        if (steps.size() > 1) {
            View b = Look.button(on, R.drawable.i_back, on.getColor(R.color.ink), "Back", this::back);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48));
            p.leftMargin = -Look.dp(on, 14);
            c.addView(b, p);
        }
        Look.add(c, Look.title(on, title), steps.size() > 1 ? 4 : 52);
        if (says != null) say(c, says, 12);
        return c;
    }

    private void room(LinearLayout c) { c.addView(new View(on), new LinearLayout.LayoutParams(1, Look.dp(on, 24), 1)); }

    /** The words and the letters take all the room there is. */
    static void whole(LinearLayout c, Typing t) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1);
        p.topMargin = Look.dp(t.getContext(), 20);
        c.addView(t, p);
    }

    private static void on(TextView pill, boolean is) {
        pill.setEnabled(is);
        pill.setAlpha(is ? 1 : .4f);
    }

    // -- the server

    private View welcome() {
        lost = false;
        LinearLayout c = page("Allodial Messages", "Messages that only you and the other person can read. The server between you doesn't learn who writes "
            + "to whom.");
        LinearLayout a = Look.card(c, 28);
        Look.line(a, R.drawable.i_scan, "Scan a code", "An invitation from somebody, or the code of a server", null, () -> scan("Point it at the code"));
        Look.line(a, R.drawable.i_edit, "Paste a code", "If somebody sent you the letters", null, this::paste);
        LinearLayout b = Look.card(c, 14);
        Look.line(b, R.drawable.i_undo, "Replace a lost phone", "Your words bring your contacts back", null, () -> {
            lost = true;
            go(this::where);
        });
        room(c);
        Look.add(c, Look.pill(on, Look.PLAIN, "Look around with test words", () -> go(this::tests)), 0);
        return c;
    }

    private View where() {
        LinearLayout c = page("Which server?", "Your contacts are kept there, sealed. Scan or paste the code of the server that you used before. "
            + "Everybody on it finds the code in the settings of the app.");
        LinearLayout a = Look.card(c, 24);
        Look.line(a, R.drawable.i_scan, "Scan the code", null, null, () -> scan("Point it at the code of the server"));
        Look.line(a, R.drawable.i_edit, "Paste the code", null, null, this::paste);
        return c;
    }

    private void scan(String where) { on.camera(() -> on.push(new Scan(on, "Scan the code", where, t -> got(t, true)))); }

    private void paste() {
        Sheet s = new Sheet(on, "Paste a code");
        EditText e = Look.add(s.in, Look.field(on, "allo…", true), 14);
        e.setMaxLines(5);
        Look.add(s.in, Look.pill(on, Look.FULL, "Use it", () -> {
            s.close();
            got(e.getText().toString(), false);
        }), 14);
    }

    private void got(String code, boolean camera) {
        on.act(() -> Core.json("check-host", code), r -> {
            host = code;
            scanned = camera;
            met = false;
            invitation = r.optBoolean("invitation") && !lost ? code : "";
            if (lost) typed();
            else go(this::key);
        });
    }

    // -- the key

    private View key() {
        LinearLayout c = page("Your key", "An Allodial Key is 12 words. It seals and signs what you send, and whoever has the words can be you.");
        LinearLayout a = Look.card(c, 24);
        Look.line(a, R.drawable.i_plus, "Create a key", "Have paper and a pen ready", null, () -> on.act(() -> {
            byte[] more = new byte[64];
            new SecureRandom().nextBytes(more);
            touches.update(more);
            return Core.json("new-words", (Object) touches.digest());
        }, r -> {
            words = r.optString("words");
            go(this::made);
        }));
        Look.line(a, R.drawable.i_edit, "I have an Allodial Key", "Type its 12 or 24 words", null, this::typed);
        say(c, "Use the key that you have in Allodial Drive too, if you like. Neither of the two apps can open the other one.", 18).setTextSize(14);
        return c;
    }

    private View made() {
        LinearLayout c = page("Write these down", "On paper, in this order. They bring your contacts back when you lose this phone, and nobody can "
            + "tell them to you again.");
        String[] w = words.split(" ");
        int[] n = new int[w.length];
        for (int i = 0; i < n.length; i++) n[i] = i + 1;
        Typing.fill(on, Look.add(c, Look.column(on), 22), n, i -> w[i], -1);
        room(c);
        Look.add(c, Look.pill(on, Look.FULL, "I wrote them down", () -> Typing.ready(on, () -> {
            ask = three(w.length);
            go(this::check);
        })), 0);
        return c;
    }

    private int[] ask;

    private static int[] three(int of) {
        return new SecureRandom().ints(0, of).distinct().limit(3).sorted().map(i -> i + 1).toArray();
    }

    private View check() {
        LinearLayout c = page("Look at your paper", "Which words are these?");
        String[] w = words.split(" ");
        Typing[] t = {null};
        t[0] = new Typing(on, ask, () -> {
            if (!t[0].full()) return;
            for (int i = 0; i < ask.length; i++) if (!w[ask[i] - 1].equals(t[0].words().get(i))) {
                on.tell("Word " + ask[i] + " is another one. Look at your paper again, or go back to the words.");
                t[0].clear();
                return;
            }
            go(this::name);
        });
        whole(c, t[0]);
        return c;
    }

    private void typed() { Typing.ready(on, () -> go(this::type)); }

    private View type() {
        LinearLayout c = page("Type your words", null);
        TextView says = Look.text(on, "", 14, R.color.dim);
        says.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        TextView next = Look.pill(on, Look.FULL, "Go on", () -> {
            if (lost) go(this::when);
            else go(this::name);
        });
        Typing[] t = {null};
        t[0] = new Typing(on, null, () -> complete(t[0], says, next));
        whole(c, t[0]);
        Look.add(c, says, 12).setGravity(android.view.Gravity.CENTER_HORIZONTAL);
        Look.add(c, next, 12);
        complete(t[0], says, next);
        return c;
    }

    /** The words are looked at each time there could be enough of them. */
    private void complete(Typing t, TextView says, TextView next) {
        on(next, false);
        int n = t.words().size();
        says.setText(n == 0 ? "The phone's own keyboard isn't used, so no other app sees them." : n < 12 ? n + " of 12" : n == 12 || n == 24 ? "" : n + " of 24");
        if (n != 12 && n != 24) return;
        String all = String.join(" ", t.words());
        on.act(() -> {
            try {
                Core.run("check-words", all);
                return "";
            } catch (Core.Problem e) {
                return e.getMessage();
            }
        }, wrong -> {
            if (!all.equals(String.join(" ", t.words()))) return;
            if (wrong.isEmpty()) words = all;
            on(next, wrong.isEmpty());
            says.setText(wrong.isEmpty() ? "These words fit together." : n == 12 ? "If your key has 24 words, go on typing. If it has 12, " + wrong + "."
                : Character.toUpperCase(wrong.charAt(0)) + wrong.substring(1) + ".");
        });
    }

    // -- the name, and the end

    private View name() {
        boolean invited = !invitation.isEmpty();
        LinearLayout c = page("Your name", "Others see it when you connect with them. The server doesn't.");
        EditText name = Look.add(c, Look.field(on, "Your name", false), 20), them = Look.field(on, "What you call them", false);
        if (invited) {
            say(c, "And who invited you?", 24);
            Look.add(c, them, 12);
            // A picture of a code can come from anybody, so the camera alone doesn't say that they met.
            if (scanned) Toggle.line(Look.card(c, 14), R.drawable.i_shield, "I scanned it on their phone", "Leave this off if somebody sent you the code.", met,
                is -> met = is);
        }
        say(c, "The words are forgotten now. The app asks for them again when you prove that a message is from you, or open messages that are locked.", 22)
            .setTextSize(14);
        room(c);
        TextView go = Look.pill(on, Look.FULL, "Begin", () -> { });
        go.setOnClickListener(v -> {
            String n = name.getText().toString().trim(), t = them.getText().toString().trim();
            if (n.isEmpty() || invited && t.isEmpty()) {
                on.tell(n.isEmpty() ? "Write your name first." : "Write what you call the person who invited you.");
                return;
            }
            String w = words, h = host, i = invitation;
            int near = scanned && met ? 1 : 0;
            wait(go, "One moment");
            on.act(() -> attempt(() -> {
                if (Core.json("begin", w, h, pace(), n).optBoolean("before")) return BEFORE;
                return invited ? Core.json("accept", i, t, near).optInt("n") : 0;
            }), r -> {
                if (r.n == BEFORE) {
                    busy = false;
                    inviter = t;
                    go(this::before);
                } else ended(go, "Begin", r, () -> {
                    if (r.n > 0) on.push(new Person(on, r.n));
                });
            });
        });
        Look.add(c, go, 0);
        return c;
    }

    /** These words have an address book on this server, so there is or was a phone that uses them. */
    private View before() {
        LinearLayout c = page("You've used Messages with this key", "Your list of contacts is on this server. You can bring it to this phone. The other "
            + "phone then stops working with them.");
        say(c, "Messages works on one phone at a time for now. If you still have the other one, you can go on using it and leave this one.", 18);
        room(c);
        Look.add(c, Look.pill(on, Look.FULL, "Move to this phone", () -> go(this::when)), 0);
        return c;
    }

    private View when() {
        LinearLayout c = page("When was it lost?", "Whoever has the old phone may have changed your list of contacts since. With the number of days, the app takes "
            + "the list from before. Leave it empty if nobody else has the phone.");
        EditText days = Look.add(c, Look.field(on, "Days since then", true), 20);
        days.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        say(c, "Your contacts are told that this is your phone now. The messages were only on the old one and don't come back.", 18).setTextSize(14);
        room(c);
        TextView go = Look.pill(on, Look.FULL, "Bring my contacts back", () -> { });
        go.setOnClickListener(v -> {
            String w = words, h = host, d = days.getText().toString().trim();
            String i = invitation, t = inviter;
            int near = scanned && met ? 1 : 0;
            wait(go, "Looking for them");
            on.act(() -> attempt(() -> {
                var r = Core.json("back", w, h, pace(), "", d.isEmpty() ? "0" : d);
                JSONArray out = r.optJSONArray("left_out");
                int k = r.optInt("contacts");
                left = (k == 0 ? "The list is there, and nobody is in it." : k == 1 ? "One contact is back." : k + " contacts are back.")
                    + (out == null || out.length() == 0 ? "" : " " + out.length()
                    + " more didn't agree with what was written when you added them, and are left out.");
                return i.isEmpty() || t.isEmpty() ? 0 : Core.json("accept", i, t, near).optInt("n");
            }), r -> ended(go, "Bring my contacts back", r, () -> {
                on.tell(left);
                if (r.n > 0) on.push(new Person(on, r.n));
            }));
        });
        Look.add(c, go, 0);
        return c;
    }

    private String left = "";

    private static final int BEFORE = -1;

    private record Result(int n, String wrong) { }

    private interface Work { int run() throws Core.Problem; }

    private static Result attempt(Work w) {
        try {
            return new Result(w.run(), null);
        } catch (Core.Problem e) {
            return new Result(0, e.getMessage());
        }
    }

    private void wait(TextView pill, String says) {
        busy = true;
        on.hideKeys();
        pill.setText(says);
        on(pill, false);
    }

    private void ended(TextView pill, String says, Result r, Runnable good) {
        busy = false;
        on.act(() -> Core.json("state"), s -> {
            // An invitation can turn out to be used or too old. The rest is done then, and another one can be answered later.
            if (s.optBoolean("ready")) {
                words = host = invitation = "";
                on.fresh(s);
                good.run();
            } else {
                pill.setText(says);
                on(pill, true);
            }
            if (r.wrong != null) on.tell(r.wrong);
        });
    }

    // -- looking around

    private View tests() {
        LinearLayout c = page("Look around", "These four sets of words are for trying things out. Everybody knows them, so everybody can read what you write. "
            + "Write nothing private, and take another set on each phone.");
        TextView shown = Look.text(on, "", 14, R.color.dim);
        TextView[] pills = new TextView[4];
        int[] person = {0};
        JSONArray people = on.state().optJSONArray("people");
        Runnable mark = () -> {
            for (int i = 0; i < 4; i++) {
                pills[i].setBackground(Look.round(on.getColor(i == person[0] ? R.color.accent : R.color.on), Look.dp(on, 24)));
                pills[i].setTextColor(on.getColor(i == person[0] ? R.color.on_accent : R.color.ink));
                pills[i].setSelected(i == person[0]);
            }
            shown.setText(people == null ? "" : people.optString(person[0]));
        };
        LinearLayout r = Look.row(on);
        for (int i = 0; i < 4; i++) {
            int k = i;
            pills[i] = Look.pill(on, Look.SOFT, "" + (i + 1), () -> {
                person[0] = k;
                mark.run();
            });
            pills[i].setContentDescription("Set of words " + (i + 1));
            Look.add(r, pills[i], 0, 0, 1);
            if (i > 0) ((LinearLayout.LayoutParams) pills[i].getLayoutParams()).leftMargin = Look.dp(on, 8);
        }
        Look.add(c, r, 20);
        Look.add(c, shown, 10);
        mark.run();
        EditText name = Look.add(c, Look.field(on, "Your name, as others will see it", false), 20);
        EditText at = Look.add(c, Look.field(on, "Code or address of the server", true), 10);
        at.setText("127.0.0.1:7600");
        room(c);
        Look.add(c, Look.pill(on, Look.FULL, "Begin", () -> on.act(() ->
            Core.json("setup", person[0], at.getText(), pace(), name.getText()), on::fresh)), 0);
        Look.add(c, Look.pill(on, Look.PLAIN, "This phone replaces another", () -> replace(person[0], at)), 6);
        return c;
    }

    private void replace(int person, EditText at) {
        Sheet s = new Sheet(on, "Replace a phone");
        EditText times = Look.add(s.in, Look.field(on, "How often it was replaced before", true), 16);
        times.setInputType(InputType.TYPE_CLASS_NUMBER);
        EditText days = Look.add(s.in, Look.field(on, "Days since it was lost, or nothing", true), 10);
        days.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        Look.add(s.in, Look.pill(on, Look.FULL, "Go on", () -> {
            s.close();
            String t = times.getText().toString(), d = days.getText().toString();
            on.act(() -> Core.json("replace", person, at.getText(), pace(), "", t.isEmpty() ? "0" : t, d.isEmpty() ? "0" : d), on::fresh);
        }), 20);
    }
}
