package org.avilalabs.allodialmessages;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsetsController;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.stream.IntStream;
import org.avilalabs.allodialhandover.Ask;
import org.avilalabs.allodialhandover.Kin;
import org.avilalabs.allodialhandover.Part;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The first start: a key, then an invitation or a server, and the names. Whoever begins with an invitation gets the key last. One step is shown at a time, and back leads to the one before. The words of the key
 * are only here, and the core forgets them when it has made what the phone needs from them. docs/WELCOME.md has the pages and the reasons.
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
    /** What the pages look like, which is another thing where the key is than in the app. */
    private Context look;
    private Draft draft = new Draft();
    private boolean lost, busy;
    /** The key is there, and has been proven or looked at. */
    private boolean has;
    /**
     * The words, and what their drawing is made from. They are only in memory, and they stay there when Android builds the window anew, for example because
     * it gets dark outside. Somebody may have them on paper already.
     */
    private static String words = "", drawing = "";
    /** Whether they were made here, and whether somebody has seen them come. */
    private static boolean fresh, seen;
    /** What Drive gave instead of words, or null. */
    private static byte[] given;
    /** The key is on a signing device, so there are no words. */
    private static boolean device;

    Start(MainActivity on) {
        super(on);
        look = on;
        try {
            touches = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Only what shows words, or takes them or a code. The drawing of a key tells nothing about the key, and the other pages are the same for everybody. */
    private boolean secret, code;

    @Override boolean secret() { return secret || code; }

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
        // Somebody brought an invitation, and then the app was closed.
        if (Draft.is(on)) on.act(() -> Draft.kept(on), d -> {
            if (d == null || steps.size() > 1) return;
            draft = d;
            go(this::names);
        });
        return all;
    }

    @Override void gone() { bars(on, Look.light(on)); }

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
        secret = false;
        ScrollView v = goesOn(Look.scroll(steps.peek().make()));
        on.hide(); // before anything of it can be seen
        all.removeAllViews();
        all.addView(v, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Look.moves()) {
            v.setAlpha(0);
            v.setTranslationX(Look.dp(on, from));
            v.animate().alpha(1).translationX(0).setDuration(220).setInterpolator(Look.EASE);
        }
        on.arm();
    }

    /** Where a page goes on below the edge there is a shade, so that anybody can see it. */
    static ScrollView goesOn(ScrollView s) {
        s.setVerticalFadingEdgeEnabled(true);
        s.setFadingEdgeLength(Look.dp(s.getContext(), 56));
        return s;
    }

    /** Whoever is busy with their key is with Allodial Key, and it is dark there. The app and its light come back afterwards. */
    private void room(boolean ofKey) {
        if (ofKey == (look != on)) return;
        look = ofKey ? dark(on) : on;
        light(all, on.getColor(R.color.main), look.getColor(R.color.main), ofKey);
        bars(on, Look.light(look));
    }

    /** The colors of Allodial Key, which are kept for a country that isn't there. Everything else is as on this phone. */
    static Context dark(MainActivity on) {
        var c = new android.view.ContextThemeWrapper(on, R.style.App);
        Configuration is = new Configuration();
        is.fontScale = 0; // as it is
        is.mcc = 999;
        c.applyOverrideConfiguration(is);
        return c;
    }

    /** The light goes out, or comes back. */
    static void light(View v, int app, int key, boolean out) {
        ValueAnimator a = ValueAnimator.ofFloat(0, 1).setDuration(700);
        int to = out ? key : app;
        if (!Look.moves()) {
            v.setBackgroundColor(to);
            return;
        }
        int from = v.getBackground() instanceof ColorDrawable d ? d.getColor() : app;
        a.addUpdateListener(x -> v.setBackgroundColor(Look.mix(from, to, x.getAnimatedFraction())));
        a.setInterpolator(Look.EASE);
        a.start();
    }

    private static void bars(MainActivity on, boolean light) {
        int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        var c = on.getWindow().getInsetsController();
        if (c != null) c.setSystemBarsAppearance(light ? both : 0, both);
    }

    // -- what a page is made of

    /** How high the page is, in dp. The drawings are smaller where there isn't much room. */
    private float high() {
        float px = all.getHeight() == 0 ? on.getResources().getDisplayMetrics().heightPixels * .92f : all.getHeight() - all.getPaddingTop() - all.getPaddingBottom();
        return px / on.getResources().getDisplayMetrics().density;
    }

    private int room(int large, int less, int small) { return high() <= 700 ? small : high() <= 790 ? less : large; }

    /** A page with the sign of the app at the top, or that of Allodial Key. */
    private LinearLayout page() { return page(look, look != on, draft.invitation && steps.size() > 1 && !lost); }

    static LinearLayout page(Context c, boolean ofKey, boolean kept) {
        LinearLayout p = Look.column(c), top = Look.row(c);
        p.setPadding(Look.dp(c, 22), Look.dp(c, 18), Look.dp(c, 22), Look.dp(c, 18));
        p.setClipToPadding(false);
        ImageView i = Look.small(c, ofKey ? R.drawable.key : R.drawable.app_messages, ofKey ? R.color.key : R.color.accent);
        top.addView(i, new LinearLayout.LayoutParams(Look.dp(c, 24), Look.dp(c, 24)));
        TextView name = Look.weight(Look.text(c, ofKey ? "Allodial Key" : "Allodial Messages", 14, R.color.ink), 520);
        name.setPadding(Look.dp(c, 10), 0, 0, 0);
        Look.add(top, name, 0, 0, 1);
        if (kept) {
            TextView k = Look.text(c, "Invitation saved", 13, R.color.mid);
            k.setBackground(Look.round(c.getColor(R.color.on), Look.dp(c, 14)));
            k.setPadding(Look.dp(c, 12), Look.dp(c, 4), Look.dp(c, 12), Look.dp(c, 4));
            top.addView(k);
        }
        top.setMinimumHeight(Look.dp(c, 28));
        top.setZ(1); // the drawing of the sites lies under it
        p.addView(top);
        return p;
    }

    private void title(LinearLayout c, String words, int above) { title(c, words, above, high() <= 700); }

    static void title(LinearLayout c, String words, int above, boolean small) {
        TextView t = Look.title(c.getContext(), words);
        t.setTextSize(small ? 24 : 28);
        Look.add(c, t, above);
    }

    private void text(LinearLayout c, String words) { text(c, words, high() <= 790); }

    static void text(LinearLayout c, String words, boolean small) {
        TextView t = Look.add(c, Look.text(c.getContext(), words, small ? 14.5f : 15.5f, R.color.mid), small ? 8 : 10);
        t.setLineSpacing(0, small ? 1.2f : 1.28f);
    }

    static TextView note(LinearLayout c, CharSequence words) { return Look.add(c, Look.text(c.getContext(), words, 13, R.color.dim), 12); }

    private void picture(LinearLayout c, View v, int height) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Look.dp(look, height));
        p.topMargin = Look.dp(look, 14);
        c.addView(v, p);
    }

    /** Its height is fixed, since a bare view would take all the room that is left on the page. */
    private void gap(LinearLayout c) { c.addView(new View(on), new LinearLayout.LayoutParams(1, Look.dp(on, 6))); }

    /** One of several ways to go on. */
    private void way(LinearLayout c, String words, String more, Runnable tap) { way(c, words, more, high() <= 700, tap); }

    static void way(LinearLayout c, String words, String more, boolean small, Runnable tap) {
        Context look = c.getContext();
        LinearLayout w = Look.column(look);
        int side = Look.dp(look, 18), up = Look.dp(look, small ? 10 : 14);
        w.setPadding(side, up, side, up);
        Look.add(w, Look.weight(Look.text(look, words, 16, R.color.ink), 520), 0);
        if (more != null) Look.add(w, Look.text(look, more, 14, R.color.mid), 2);
        GradientDrawable shape = Look.round(look.getColor(R.color.side), Look.dp(look, 16));
        shape.setStroke(Look.dp(look, 1), look.getColor(R.color.line));
        Look.press(w, shape, Look.dp(look, 16), tap);
        w.setAccessibilityDelegate(Look.BUTTON);
        Look.gives(w);
        Look.add(c, w, 8);
    }

    /** What a page of web/first.js says. `does` has what its choices and links do. */
    private static void body(LinearLayout c, First.One p, boolean small, boolean less, java.util.Map<String, Runnable> does) {
        Context x = c.getContext();
        for (First.Bit b : p.body()) switch (b.kind()) {
            case "why" -> {
                LinearLayout r = Look.row(x);
                ImageView i = new ImageView(x);
                i.setImageDrawable(x.getDrawable(switch (b.words()) {
                    case "number" -> R.drawable.why_number;
                    case "sealed" -> R.drawable.why_sealed;
                    case "apart" -> R.drawable.why_apart;
                    default -> throw new IllegalStateException(b.words());
                }));
                i.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                int size = Look.dp(x, small ? 34 : 44);
                r.addView(i, new LinearLayout.LayoutParams(size, size));
                var t = new android.text.SpannableStringBuilder(b.title() + " " + b.more());
                t.setSpan(new android.text.style.ForegroundColorSpan(x.getColor(R.color.ink)), 0, b.title().length(), 0);
                TextView says = Look.text(x, t, small ? 13.5f : less ? 14.5f : 15, R.color.mid);
                says.setPadding(Look.dp(x, 14), 0, 0, 0);
                Look.add(r, says, 0, 0, 1);
                Look.add(c, r, small ? 7 : 11);
            }
            case "way" -> way(c, b.words(), b.more(), small, does.get(b.does()));
            case "strong" -> {
                text(c, b.words(), less);
                ((TextView) c.getChildAt(c.getChildCount() - 1)).setTextColor(x.getColor(R.color.ink));
            }
            case "ask" -> Look.add(c, Look.text(x, b.words(), 15.5f, R.color.ink), small ? 8 : less ? 12 : 16);
            case "note" -> note(c, b.words());
            case "link" -> Look.add(c, link(x, b.words(), 14.5f, R.color.mid, does.get(b.does())), 0, LinearLayout.LayoutParams.WRAP_CONTENT, 0);
            default -> text(c, b.words(), less);
        }
    }

    private static TextView link(Context x, String words, float size, int color, Runnable tap) {
        TextView t = Look.text(x, words, size, color);
        t.setGravity(android.view.Gravity.CENTER_VERTICAL);
        t.setMinHeight(Look.dp(x, 48));
        t.setPaintFlags(t.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
        t.setAccessibilityDelegate(Look.BUTTON);
        t.setOnClickListener(v -> tap.run());
        return t;
    }

    /** The way back at the left, and the way on at the right or null. They stand at the bottom. */
    private void ends(LinearLayout c, String words, Runnable next) { ends(c, steps.size() > 1 ? "Back" : null, this::back, words, next); }

    static TextView ends(LinearLayout c, String left, Runnable back, String words, Runnable next) {
        Context x = c.getContext();
        c.addView(new View(x), new LinearLayout.LayoutParams(1, Look.dp(x, 16), 1));
        LinearLayout r = Look.row(x);
        if (left != null) {
            TextView b = Look.pill(x, Look.PLAIN, left, back);
            b.setTextColor(x.getColor(R.color.mid));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            p.leftMargin = -Look.dp(x, 14);
            r.addView(b, p);
        }
        var rest = new android.widget.FrameLayout(x); // so that long words on the button have only the room that is left
        r.addView(rest, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        TextView n = null;
        if (words != null) {
            n = Look.pill(x, Look.FULL, words, next);
            Look.press(n, Look.round(x.getColor(R.color.ink), Look.dp(x, 25)), Look.dp(x, 25), next);
            n.setTextColor(x.getColor(R.color.main));
            n.setPadding(Look.dp(x, 26), Look.dp(x, 10), Look.dp(x, 26), Look.dp(x, 10));
            rest.addView(n, new android.widget.FrameLayout.LayoutParams(android.widget.FrameLayout.LayoutParams.WRAP_CONTENT, android.widget.FrameLayout.LayoutParams.WRAP_CONTENT, android.view.Gravity.END));
        }
        Look.add(c, r, 0);
        return n;
    }

    private static void on(TextView pill, boolean is) {
        pill.setEnabled(is);
        pill.setAlpha(is ? 1 : .4f);
    }

    /** The words and the letters have the room that they need, and nearly all that is left. */
    static void whole(LinearLayout c, Typing t) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT, 9);
        p.topMargin = Look.dp(t.getContext(), 14);
        c.addView(t, p);
        t.keep(c);
    }

    // -- the server and the invitation

    private View welcome() {
        room(false);
        lost = has = false;
        LinearLayout c = page();
        title(c, "Private messages", 28);
        text(c, "No email and no phone number. You sign in to every Allodial app with one key that only you have.");
        gap(c);
        way(c, "I’ve used an Allodial app before", "Sign in with the same key", () -> go(Ask.can(on, Kin.DRIVE) ? this::mine : this::have));
        way(c, "I’m new", "Create your key", this::first);
        way(c, "I have an invitation", "Scan or paste it", () -> go(this::bring));
        if (ours()) Look.add(c, link(look, "Advanced", 13, R.color.dim, () -> go(this::own)), 4, LinearLayout.LayoutParams.WRAP_CONTENT, 0);
        else note(c, "To message people, you’ll need an invitation or a server code.");
        TextView t = note(c, "This is an early version that hasn’t had an outside review.");
        // Only a build for testing goes on to the page with the test words.
        if ((on.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            t.setMinHeight(Look.dp(on, 48));
            t.setOnClickListener(v -> go(this::tests));
            t.setAccessibilityDelegate(Look.BUTTON);
        }
        return c;
    }

    private boolean ours() { return !Server.ours(on).isEmpty(); }

    /** For somebody who runs a server. Nobody else has to know that there is one. */
    private View own() {
        room(false);
        LinearLayout c = page();
        title(c, "Use your own server", 28);
        text(c, "Messages uses our server unless you choose another one. If you run your own, add its code here.");
        gap(c);
        way(c, "Scan the code", null, () -> scan("Scan the server code"));
        way(c, "Paste the code", null, this::paste);
        ends(c, null, null);
        return c;
    }

    /** The key is there. Only a build without a server of ours has to ask for one. */
    private View connect() {
        room(false);
        lost = false;
        LinearLayout c = page();
        title(c, "Connect with people", 28);
        gap(c);
        way(c, "I have an invitation", "Scan or paste it", () -> go(this::bring));
        if (!fresh) way(c, "I’ve used Messages before", "Restore your contacts", () -> {
            lost = true;
            go(this::where);
        });
        way(c, "I have a server code", "Then you can invite people yourself", () -> go(this::server));
        note(c, "No invitation yet? Ask someone who uses Allodial Messages to send you one.");
        return c;
    }

    private View bring() {
        room(false);
        LinearLayout c = page();
        title(c, "Add your invitation", 28);
        gap(c);
        way(c, "Scan it", "It’s on their phone", () -> scan("Scan the code on their phone"));
        way(c, "Paste it", "Copy the whole message they sent you", this::paste);
        ends(c, null, null);
        return c;
    }

    private View server() {
        room(false);
        LinearLayout c = page();
        title(c, "Which server?", 28);
        text(c, "It delivers your messages and can’t read them. You get the code from whoever runs the server.");
        gap(c);
        way(c, "Scan the code", null, () -> scan("Scan the server code"));
        way(c, "Paste the code", null, this::paste);
        ends(c, null, null);
        return c;
    }

    private View where() {
        room(false);
        LinearLayout c = page();
        title(c, "Which server?", 28);
        text(c, "Your contacts are stored there, encrypted. Scan or paste the code of the server you used before. Others on that server "
            + "can find it in their app’s settings.");
        gap(c);
        way(c, "Scan the code", null, () -> scan("Scan the server code"));
        way(c, "Paste the code", null, this::paste);
        ends(c, null, null);
        return c;
    }

    private void scan(String where) { on.camera(() -> on.push(new Scan<>(on, "Scan the code", where, t -> bring(t, true), this::got))); }

    private void paste() {
        Sheet s = new Sheet(on, "Paste it here");
        EditText e = Look.add(s.in, Look.field(on, "Paste the message or the code", true), 14);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        e.setMaxLines(5);
        // As long as there can be a code in it. The page that comes next decides for itself. The field is on the screen already.
        code = true;
        on.hide();
        e.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            @Override public void onViewAttachedToWindow(View v) { }
            @Override public void onViewDetachedFromWindow(View v) {
                code = false;
                on.hide();
            }
        });
        var wrong = Look.wrong(s.in, e);
        Look.add(s.in, Look.pill(on, Look.FULL, "Use it", () -> {
            String all = e.getText().toString();
            on.act(() -> bring(all, false), d -> {
                s.close();
                got(d);
            }, wrong);
        }), 14);
    }

    /** Reads what somebody brought and keeps it. */
    private Draft bring(String code, boolean camera) throws Core.Problem {
        Draft d = camera ? Draft.scanned(code) : Draft.read(on, code);
        d.scanned = camera;
        if (lost) d.invitation = false;
        else d.keep(on);
        return d;
    }

    /** Somebody has tapped the link of an invitation. */
    void brought(String link) {
        if (busy || lost) {
            on.tell("Finish setting up first, then tap the link again.");
            return;
        }
        on.act(() -> bring(link, false), d -> {
            if (steps.size() < 2) {
                got(d);
                return;
            }
            // They are in the middle of it, maybe with a pen in their hand. The names come later there.
            d.name = draft.name;
            draft = d;
            on.tell("Invitation added");
        });
    }

    private void got(Draft d) {
        d.name = draft.name;
        draft = d;
        if (!lost) go(this::names);
        else if (has && given == null) go(this::when);
        else typed();
    }

    /** The names come before the key, so that after it nothing is left to be done. */
    private View names() {
        room(false);
        LinearLayout c = page();
        title(c, draft.invitation ? "Invitation added" : "Your name", 28);
        text(c, draft.invitation ? "It expires 14 days after it was created."
            : "People you connect with can see your name. The server can’t.");
        EditText name = Look.add(c, Look.field(on, "Your name", false), 16), them = Look.field(on, "Who invited you?", false);
        name.setText(draft.name);
        them.setText(draft.them);
        if (draft.invitation) {
            Look.add(c, them, 10);
            note(c, "They can see your name. The server can’t see either one.");
            // A picture of a code can come from anybody, so the camera alone doesn't say that they met.
            if (draft.scanned) Toggle.line(Look.card(c, 12), R.drawable.i_shield, "I scanned it from their phone", "Leave this off if they "
                + "sent it to you", draft.met,
                is -> draft.met = is);
            TextView drop = Look.add(c, Look.text(on, "Delete this invitation", 13, R.color.dim), 4);
            drop.setGravity(android.view.Gravity.CENTER_VERTICAL);
            drop.setMinHeight(Look.dp(on, 48));
            drop.setPaintFlags(drop.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
            drop.setAccessibilityDelegate(Look.BUTTON);
            drop.setOnClickListener(v -> {
                Draft.drop(on);
                draft = new Draft();
                while (steps.size() > 1) steps.pop();
                show(-18);
            });
        }
        ends(c, "Next", () -> {
            draft.name = name.getText().toString().trim();
            draft.them = them.getText().toString().trim();
            if (draft.name.isEmpty() || draft.invitation && draft.them.isEmpty()) {
                on.tell(draft.name.isEmpty() ? "Enter your name first." : "Enter the name of the person who invited you.");
                return;
            }
            Draft d = draft;
            on.act(() -> {
                d.keep(on);
                return d;
            }, x -> {
                if (has) begin();
                else go(this::key);
            });
        });
        return c;
    }

    private View key() {
        room(false);
        LinearLayout c = page();
        title(c, "Now you need a key", 28);
        text(c, draft.invitation ? "Your invitation is saved, even if you close the app." : "One key signs you in to "
            + "every Allodial app.");
        gap(c);
        if (Ask.can(on, Kin.DRIVE)) {
            way(c, "Use your key from Allodial Drive", "You don’t have to enter it again", this::ask);
            way(c, "Use another key", null, () -> go(this::ways));
        } else ways(c);
        ends(c, null, null);
        return c;
    }

    private void ways(LinearLayout c) {
        way(c, "I’ve used an Allodial app before", "Sign in with the same key", () -> go(this::have));
        way(c, "I’m new", "Create your key", this::first);
    }

    /** Drive is on this phone, so the key may be there. */
    private View mine() {
        room(false);
        LinearLayout c = page();
        title(c, "Where is your key?", 28);
        gap(c);
        way(c, "Use your key from Allodial Drive", "You don’t have to enter it again", this::ask);
        way(c, "Somewhere else", "On paper or on a signing device", () -> go(this::have));
        ends(c, null, null);
        return c;
    }

    private View ways() {
        room(false);
        LinearLayout c = page();
        title(c, "Another key", 28);
        gap(c);
        ways(c);
        ends(c, null, null);
        return c;
    }

    // -- the key that Drive has already

    private void ask() {
        if (busy) return;
        busy = true;
        Ask.start(on, Give.RUST, Kin.DRIVE, new Ask.Then() {
            @Override public void got(byte[] from, byte[] part) {
                StringBuilder s = new StringBuilder();
                for (byte b : from) s.append(String.format("%02x", b));
                drawing = s.toString();
                given = part;
                device = false;
                begin();
            }

            @Override public void not(int why) {
                busy = false;
                if (why != Ask.NO) go(() -> none(why));
            }
        });
    }

    private View none(int why) {
        room(false);
        LinearLayout c = page();
        boolean another = why == Ask.ANOTHER;
        title(c, another ? "Choose a key for Messages" : why == Ask.WRONG ? "Couldn’t get your key from Drive" : why == Ask.UPDATE ? "Update both apps first" : "Drive "
            + "couldn’t share your key", 28);
        text(c, another ? "In Drive you chose to use a separate key for Messages."
            : why == Ask.WRONG ? "Enter the key from your paper instead."
            : why == Ask.UPDATE ? ForApp.update("Drive") + " Or enter the key from your paper."
            : "Drive may not be set up yet, or sharing is turned off. Enter the key from your paper instead.");
        gap(c);
        if (another) way(c, "Create a new key", null, this::first);
        way(c, "Enter my key", "Enter it from your paper", this::typed);
        if (!another) way(c, "I have no key yet", "Create your key", this::first);
        ends(c, null, null);
        return c;
    }

    // -- getting a key, which belongs to Allodial Key and not to this app

    private void first() { turn(First.start(on)); }

    /** Goes to a page of web/first.js, which has the order too. */
    private void turn(String name) {
        switch (name) {
            case "words" -> create();
            case "prove" -> Typing.ready(on, () -> {
                ask = three(ask);
                go(this::prove);
            });
            default -> go(() -> told(name));
        }
    }

    private void after(String name) { turn(First.beside(on, name, 1)); }

    private View told(String name) {
        room(true);
        LinearLayout c = page();
        First.One p = First.page(on, name);
        switch (p.drawing()) {
            case "login" -> picture(c, new KeyArt.Login(look), room(262, 226, 190));
            case "sites" -> {
                // Its lines run off the page, also behind the name at the top. The first sites are below the name.
                View v = new KeyArt.Sites(look, high() <= 790 ? 2 : 3, 48);
                LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Look.dp(look, room(354, 268, 232)));
                at.setMargins(-Look.dp(look, 22), -Look.dp(look, 46), -Look.dp(look, 22), 0);
                c.addView(v, at);
            }
            // All of that page has to be on the screen, so on a small phone it goes without the drawing.
            case "sheet" -> { if (high() > 700) picture(c, new KeyArt.Paper(look), room(150, 84, 0)); }
            default -> { }
        }
        title(c, p.title(), p.drawing().equals("sites") ? 6 : 16);
        body(c, p, high() <= 700, high() <= 790, java.util.Map.of("make", this::create, "signer", () -> go(this::signer)));
        ends(c, p.next().isEmpty() ? null : p.next(), () -> after(name));
        if (p.next().isEmpty()) ((LinearLayout) c.getChildAt(c.getChildCount() - 1)).addView(quiet());
        return c;
    }

    private View signer() {
        room(true);
        LinearLayout c = page();
        title(c, "What’s a signing device?", 28);
        about(c);
        // Somebody who has just written down a new key would lose it with that.
        if (words.isEmpty()) ends(c, "I have one", this::signing);
        else ends(c, null, null);
        return c;
    }

    /** What a signing device is, also for somebody who has a key already. */
    static void about(LinearLayout c) {
        text(c, "A small device with its own screen and buttons that keeps your key offline, so malware on your phone can’t get it. You "
            + "can build one from an inexpensive board.", false);
        text(c, "When you get one, create a new key on it. The words from this phone don’t belong on the device, and the device’s words "
            + "don’t belong on this phone.", false);
        note(c, "It’s meant for long-term security, but it’s also new, and we don’t recommend it for important keys yet.");
    }

    /** One quiet line. Whoever doesn't press it has the part kept. */
    private void advanced(LinearLayout c) { Look.add(c, quiet(), 2); }

    private TextView quiet() { return link(look, "Advanced", 13, R.color.dim, () -> go(this::share)); }

    private View share() {
        room(true);
        LinearLayout c = page();
        title(c, "Sharing your key with our other apps", 28);
        text(c, "This applies if you install them.");
        gap(c);
        for (String app : ForApp.ALL) way(c, Kin.called(app), ForApp.names(app)[Part.choice(on, app)], () -> go(() -> share(app)));
        ends(c, null, null);
        return c;
    }

    private View share(String app) {
        room(true);
        LinearLayout c = page();
        title(c, ForApp.title(app), 28);
        text(c, ForApp.can(on) ? Kin.called(app) + " is another Allodial app. This applies if you install it." : ForApp.lock(app));
        gap(c);
        for (int i = 0; i < 3; i++) {
            int k = i;
            way(c, ForApp.names(app)[i], ForApp.says(app)[i], () -> {
                Part.choose(on, app, k);
                back();
            });
            View w = c.getChildAt(c.getChildCount() - 1);
            w.setSelected(Part.choice(on, app) == i);
            if (w.isSelected()) ((GradientDrawable) ((android.graphics.drawable.RippleDrawable) w.getBackground()).getDrawable(0)).setStroke(Look.dp(look, 2), look.getColor(R.color.key));
        }
        ends(c, null, null);
        return c;
    }

    private void create() {
        if (busy) return;
        given = null;
        device = false;
        if (fresh && !words.isEmpty()) {
            go(this::written);
            return;
        }
        busy = true;
        on.act(() -> {
            byte[] more = new byte[64];
            new SecureRandom().nextBytes(more);
            touches.update(more);
            try {
                return Core.json("new-words", (Object) touches.digest());
            } catch (Core.Problem e) {
                return new JSONObject(java.util.Map.of("wrong", e.getMessage()));
            }
        }, r -> {
            busy = false;
            if (r.has("wrong")) {
                on.tell(r.optString("wrong"));
                return;
            }
            words = r.optString("words");
            drawing = r.optString("drawing");
            fresh = true;
            seen = false;
            go(this::written);
        });
    }

    /** The moment in which somebody gets their key. Points become the words, once, because the words are the key. */
    private View written() {
        room(true);
        secret = true;
        LinearLayout c = page(), says = Look.column(look);
        First.One p = First.page(on, "words");
        boolean first = !seen && Look.moves(), small = high() <= 790;
        seen = true;
        Look.add(c, new KeyArt.Words(look, drawing, words.split(" "), small, high() <= 790 ? 268 : high() <= 840 ? 320 : 400, first ? () -> {
            for (int i = 0; i < says.getChildCount(); i++) says.getChildAt(i).animate().alpha(1).translationY(0).setDuration(500).setInterpolator(Look.EASE);
            says.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
        } : null), small ? 6 : 12);
        title(says, p.title(), small ? 6 : 12);
        body(says, p, small, high() <= 790, java.util.Map.of());
        ends(says, p.next(), () -> after("words"));
        if (first) for (int i = 0; i < says.getChildCount(); i++) {
            says.getChildAt(i).setAlpha(0);
            says.getChildAt(i).setTranslationY(Look.dp(look, 6));
        }
        c.addView(says, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        return c;
    }

    private int[] ask = {};

    /** Three of the twelve, and none of those that were asked for before. */
    private static int[] three(int[] before) {
        return new SecureRandom().ints(1, 13).filter(n -> IntStream.of(before).noneMatch(b -> b == n)).distinct().limit(3).sorted().toArray();
    }

    /** A few of them have to come back from the paper. */
    private View prove() {
        room(true);
        secret = true;
        LinearLayout c = page();
        String[] w = words.split(" ");
        First.One p = First.page(on, "prove", ask);
        title(c, p.title(), 28);
        body(c, p, high() <= 700, high() <= 790, java.util.Map.of());
        TextView hint = Look.add(c, Look.text(look, "", 14, R.color.red), 6);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        hint.setMinLines(2);
        Typing[] t = {null};
        int[] had = {0};
        t[0] = new Typing(look, ask, () -> {
            int n = t[0].words().size();
            boolean more = n > had[0];
            had[0] = n;
            hint.setText("");
            if (!more) return;
            String last = t[0].words().get(n - 1);
            if (!last.equals(w[ask[n - 1] - 1])) {
                hint.setText("“" + last + "” isn’t word " + ask[n - 1] + ". Check your paper, or go back to see the words.");
                t[0].drop();
                had[0]--;
            } else if (n == ask.length) {
                busy = true;
                hint.setTextColor(look.getColor(R.color.mid));
                hint.setText("One moment");
                on.main.postDelayed(this::begin, Look.moves() ? 450 : 0);
            }
        });
        whole(c, t[0]);
        ends(c, null, null);
        return c;
    }

    // -- having a key

    private View have() {
        room(true);
        LinearLayout c = page();
        title(c, "Where is your key?", 28);
        gap(c);
        way(c, "On paper", "Enter your key (12 or 24 words)", this::typed);
        way(c, "On a signing device", "Connect it through the Allodial Key app", this::signing);
        way(c, "I’m not sure", "What to look for", () -> go(this::unsure));
        note(c, "If you have a signing device, don’t enter its key on this phone, even if you have it on paper.");
        ends(c, null, null);
        return c;
    }

    /** The key stays on the device. Words that were made here before don't count any more, and neither does a part from Drive. */
    private void signing() {
        given = null;
        words = "";
        device = true;
        fresh = false;
        begin();
    }

    private View unsure() {
        room(true);
        LinearLayout c = page();
        title(c, "What to look for", 28);
        text(c, "Look for a sheet of paper with 12 or 24 words. It’s the same one for every Allodial app.");
        gap(c);
        way(c, "I found it", null, this::typed);
        way(c, "I can’t find it", null, () -> go(this::nowhere));
        ends(c, null, null);
        return c;
    }

    private View nowhere() {
        room(true);
        LinearLayout c = page();
        title(c, "A lost key can’t be recovered", 28);
        text(c, "You can’t get back into anything that key opened, and neither can we. Anyone who says they can is trying to scam you.");
        text(c, "You can create a new key and start fresh.");
        ends(c, "Create a new key", this::first);
        return c;
    }

    private void typed() {
        given = null;
        device = false;
        Typing.ready(on, () -> go(this::type));
    }

    private View type() {
        room(true);
        secret = true;
        LinearLayout c = page();
        title(c, "Enter your key", 18);
        int from = c.getChildCount();
        text(c, "This keyboard is built into the app, so no other app can see your key." + (high() <= 700 ? "" : " Don’t enter the key of a "
            + "signing device."));
        note(c, First.asked(on));
        int to = c.getChildCount();
        TextView says = Look.add(c, Look.text(look, "", 14, R.color.dim), 6);
        says.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        Typing[] t = {null};
        TextView[] next = {null};
        t[0] = new Typing(look, null, () -> {
            // 24 words need the room.
            for (int i = from; i < to; i++) c.getChildAt(i).setVisibility(t[0].more() ? View.GONE : View.VISIBLE);
            complete(t[0], says, next[0]);
        });
        whole(c, t[0]);
        advanced(c);
        next[0] = ends(c, "Back", this::back, "Continue", () -> go(this::same));
        complete(t[0], says, next[0]);
        // If the letters don't all fit, they come up by themselves, and what was read goes out at the top.
        c.postDelayed(() -> { if (c.getParent() instanceof ScrollView s && c.getHeight() > s.getHeight()) s.smoothScrollTo(0, c.getHeight()); }, 700);
        return c;
    }

    /** The words are looked at each time there could be enough of them. */
    private void complete(Typing t, TextView says, TextView next) {
        on(next, false);
        int n = t.words().size();
        boolean half = n == 12 && t.more();
        says.setText(n == 0 ? "" : n < 12 ? n + " of 12" : half || n > 12 && n < 24 ? n + " of 24" : "");
        if (half || n != 12 && n != 24) return;
        String all = String.join(" ", t.words());
        String[] is = {""};
        on.act(() -> {
            try {
                Core.run("check-words", all);
                is[0] = new String(Core.run("drawing", all), StandardCharsets.UTF_8);
                return "";
            } catch (Core.Problem e) {
                return e.getMessage();
            }
        }, wrong -> {
            if (!all.equals(String.join(" ", t.words())) || n == 12 && t.more()) return;
            if (wrong.isEmpty()) {
                words = all;
                drawing = is[0];
                fresh = false;
            }
            on(next, wrong.isEmpty());
            if (wrong.isEmpty()) Typing.reach(next);
            says.setText(wrong.isEmpty() ? "These words are valid." : n == 12 ? "If your key has 24 words, keep typing. If it has 12, " + wrong + "."
                : Character.toUpperCase(wrong.charAt(0)) + wrong.substring(1) + ".");
        });
    }

    /** Words can fit together and still be those of another key, and only the drawing says so. */
    private View same() {
        room(false);
        LinearLayout c = page();
        picture(c, new KeyArt.Opened(on, drawing), room(196, 170, 140));
        title(c, "Your Allodial Key opens this too", 18);
        text(c, "Is this the same picture you see in your other apps? If not, you entered a different key.");
        text(c, "Your words are used once and not saved.");
        ends(c, "Try another key", this::back, "Continue", () -> {
            if (lost) go(this::when);
            else begin();
        });
        return c;
    }

    // -- the end

    /** The words are used here, once. Or it is the part that Drive gave. */
    private void begin() {
        has = true;
        if (draft.code.isEmpty()) draft.code = Server.ours(on);
        // Whoever made a key just now is new. For anybody else it is looked up first if they have a name here already.
        if (draft.code.isEmpty() || draft.name.isEmpty() && fresh) {
            busy = false;
            // Nothing leads back to the words from here, as the page before has said.
            if (fresh) steps.clear();
            go(draft.code.isEmpty() ? this::connect : this::names);
            return;
        }
        if (device) {
            signer(null);
            return;
        }
        busy = true;
        String w = words;
        byte[] part = given;
        Draft d = draft;
        on.act(() -> attempt(() -> {
            var r = part != null ? Core.json("begin-part", part, d.code, pace(), d.name) : Core.json("begin", w, d.code, pace(), d.name);
            if (r.optBoolean("before")) return BEFORE;
            if (r.optBoolean("nameless")) return NAMELESS;
            if (part == null) ForApp.keep(on, w);
            return d.invitation ? Core.json("accept", d.code, d.them, d.scanned && d.met ? 1 : 0).optInt("n") : 0;
        }), r -> {
            if (r.n == NAMELESS) {
                busy = false;
                go(this::names);
                return;
            }
            if (r.n != BEFORE) {
                ended(r, () -> go(() -> failed(r.wrong)));
                return;
            }
            busy = false;
            go(this::before);
        });
    }

    private View failed(String why) {
        LinearLayout c = page();
        title(c, "That didn’t work", 28);
        text(c, why == null ? "Try it again." : why);
        text(c, "Your key is still fine. Nothing was lost.");
        if (given != null) {
            gap(c);
            way(c, "Enter my key", "Enter it from your paper", this::typed);
        }
        ends(c, "Try again", () -> {
            if (busy) return;
            steps.pop();
            begin();
        });
        return c;
    }

    /** These words have an address book on this server, so there is or was a phone that uses them. */
    private View before() {
        room(false);
        LinearLayout c = page();
        title(c, "You’ve used Messages with this key", 28);
        text(c, "You can restore your contacts on this phone. Messages works on one phone at a time, so your other phone will be signed "
            + "out.");
        text(c, draft.invitation ? "Your invitation will be answered next." : "Your messages stay on the other phone.");
        // The part that Drive gave can't replace a phone. Whoever has only that can't lock somebody out.
        if (given != null) text(c, "You’ll need to enter the key from your paper.");
        ends(c, given != null ? "Enter my key" : "Move to this phone", given != null ? () -> {
            given = null;
            lost = true;
            typed();
        } : () -> go(this::when));
        return c;
    }

    private View when() {
        room(false);
        LinearLayout c = page();
        title(c, "Did you lose the other phone?", 28);
        text(c, "If someone else may have it, enter how many days ago you lost it. Your contacts will be restored from before then. "
            + "Otherwise, leave this empty.");
        EditText days = Look.add(c, Look.field(on, "Days since then", true), 16);
        days.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        note(c, "Your contacts will be told that you have a new phone. Messages from the old phone aren’t restored.");
        TextView[] go = {null};
        go[0] = ends(c, "Back", this::back, "Restore my contacts", () -> {
            if (busy) return;
            String w = words, d = days.getText().toString().trim();
            Draft x = draft;
            if (device) {
                signer(d.isEmpty() ? "0" : d);
                return;
            }
            busy = true;
            on.hideKeys();
            on(go[0], false);
            on.act(() -> attempt(() -> {
                var r = Core.json("back", w, x.code, pace(), "", d.isEmpty() ? "0" : d);
                left = restored(r.optInt("contacts"), r.optJSONArray("left_out"));
                ForApp.keep(on, w);
                return x.invitation ? Core.json("accept", x.code, x.them, x.scanned && x.met ? 1 : 0).optInt("n") : 0;
            }), r -> ended(r, () -> {
                on(go[0], true);
                on.tell(r.wrong == null ? "That didn’t work. Try again." : r.wrong);
            }));
        });
        return c;
    }

    private String left = "";

    private static String restored(int k, JSONArray out) {
        return (k == 0 ? "Your contact list is empty." : k == 1 ? "1 contact restored." : k + " contacts restored.")
            + (out == null || out.length() == 0 ? "" : " " + out.length() + " more were left out because their details changed after you added them.");
    }

    private void signer(String days) { Signer.start(on, draft, days, Start::signed); }

    /** The signing device is through. The page that asked for it may be gone, and then the one that is there goes on. */
    private static void signed(MainActivity on, Draft d, int n, String wrong, JSONObject s) {
        // A phone that is set up shows the app by now, and then this page is only there to finish.
        Start p = on.front() instanceof Start k ? k : new Start(on);
        p.draft = d;
        p.has = true;
        if (s.has("restored")) p.left = restored(s.optInt("restored"), s.optJSONArray("restored_left_out"));
        if (n == BEFORE) p.go(p::before);
        else if (n == NAMELESS) p.go(p::names);
        else p.ended(new Result(n, wrong), () -> p.go(() -> p.failed(wrong)));
    }

    /** Android has ended the app while the key app was in front, and with it what the device had given. */
    void again() {
        go(this::have);
        // An invitation that somebody brought is still kept, and is answered all the same.
        if (Draft.is(on)) on.act(() -> Draft.kept(on), d -> { if (d != null) draft = d; });
    }

    private static final int BEFORE = -1, NAMELESS = -2;

    private record Result(int n, String wrong) { }

    private interface Work { int run() throws Core.Problem; }

    private static Result attempt(Work w) {
        try {
            return new Result(w.run(), null);
        } catch (Core.Problem e) {
            return new Result(0, e.getMessage());
        }
    }

    private void ended(Result r, Runnable bad) {
        on.act(() -> Core.json("state"), s -> {
            busy = false;
            if (!s.optBoolean("ready")) {
                bad.run();
                return;
            }
            // An invitation can turn out to be used or too old. The rest is done then, and another one can be answered later.
            String of = drawing;
            boolean made = fresh, from = given != null, near = draft.scanned && draft.met;
            // A key that was typed can have 24. One that another app gave has 12.
            int count = words.isEmpty() ? 12 : words.split(" ").length;
            words = drawing = "";
            given = null;
            device = false;
            fresh = seen = false;
            Draft.drop(on);
            draft = new Draft();
            on.fresh(s);
            // Side by side the other one still scans this phone. From afar they can write at once.
            if (r.n > 0) on.push(near ? new Person(on, r.n) : new Talk(on, r.n));
            on.keep("kind", from ? "given" : made ? "made" : "typed");
            on.number("words", 12, count);
            Part.opened(on);
            // Drive may still keep something for this app, or this one for Drive, and nobody needs that any more.
            if (!from) Ask.have(on, Kin.DRIVE);
            boolean offer = Offer.wanted(on);
            if (made || from) on.push(new Opened(on, of, r.wrong, from, offer ? () -> on.swap(new Offer(on)) : on::pop));
            else {
                if (offer) on.push(new Offer(on));
                if (r.wrong != null) on.tell(r.wrong);
                else if (!left.isEmpty()) on.tell(left);
            }
        });
    }

    /** The key is in use by now, and nothing here has the words any more. It lies over the app, which is there when it goes. */
    private static final class Opened extends Page {
        private final String drawing, wrong;
        /** Drive gave a part of the key, and nobody has seen the words here. */
        private final boolean given;
        private FrameLayout all;
        /** Where the way back leads, if this isn't the first of these pages. */
        private Runnable back;
        /** The colors of Allodial Key, as long as somebody is with their key. */
        private Context look = on;

        /** What the last button does. */
        private final Runnable done;

        Opened(MainActivity on, String drawing, String wrong, boolean given, Runnable done) {
            super(on);
            this.done = done;
            this.given = given;
            this.drawing = drawing;
            this.wrong = wrong;
        }

        @Override View make() {
            all = new FrameLayout(on);
            if (given) show(opens());
            else after(First.beside(on, "prove", 1));
            return all;
        }

        /** The pages that come once the key is there, in the order of web/first.js. Until the last one it stays dark. */
        private void after(String name) {
            back = null;
            if (name.equals("opens")) {
                look = on;
                light(view, on.getColor(R.color.main), dark(on).getColor(R.color.main), false);
                bars(on, Look.light(on));
                show(opens());
                return;
            }
            look = dark(on);
            LinearLayout c = page(look, true, false);
            boolean small = high() <= 760, less = high() <= 860;
            First.One p = First.page(on, name);
            title(c, p.title(), 28, small);
            body(c, p, small, less, java.util.Map.of("signer", () -> signer(name)));
            ends(c, null, null, p.next(), () -> after(First.beside(on, name, 1)));
            show(c);
        }

        private void signer(String from) {
            back = () -> after(from);
            LinearLayout c = page(look, true, false);
            title(c, First.ofKinds(on, "what"), 28, high() <= 760);
            about(c);
            ends(c, "Back", back, null, null);
            show(c);
        }

        private void show(LinearLayout c) {
            all.removeAllViews();
            all.addView(goesOn(Look.scroll(c)));
            if (view != null) on.arm();
        }

        private float high() { return on.getResources().getDisplayMetrics().heightPixels / on.getResources().getDisplayMetrics().density; }

        private void picture(LinearLayout c, View v, int height, int above) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, height);
            p.topMargin = Look.dp(on, above);
            c.addView(v, p);
        }

        private LinearLayout opens() {
            LinearLayout c = page(on, false, false);
            boolean small = high() <= 760, less = high() <= 860;
            First.One p = First.page(on, "opens");
            if (given || !small) picture(c, new KeyArt.Opened(on, drawing), Look.dp(on, given ? small ? 140 : 196 : 112), given ? 14 : 6);
            if (given) {
                title(c, "Your Allodial Key opens this too", 18, small);
                text(c, "You’re using the same key as in Drive.", less);
                text(c, "Your key exists only on your paper. We’ll never ask you for it.", less);
            } else {
                if (!small) Look.add(c, Look.text(on, p.caption(), 12, R.color.dim), 0).setGravity(android.view.Gravity.CENTER);
                title(c, p.title(), 14, small);
                body(c, p, small, less, java.util.Map.of("shop", () -> shop(false)));
            }
            if (wrong != null) text(c, "The invitation couldn’t be answered. Your key is fine. " + wrong, less);
            ends(c, null, null, p.next(), done);
            return c;
        }

        /** Signing in to a site that doesn't exist. Nobody has to come here, and nothing of the key is used. */
        private void shop(boolean inside) {
            back = inside ? null : this::back;
            LinearLayout c = page(on, false, false);
            First.One p = First.page(on, inside ? "shopped" : "shop");
            boolean less = high() <= 860;
            picture(c, KeyArt.shop(on, inside ? null : () -> shop(true)), LinearLayout.LayoutParams.WRAP_CONTENT, 28);
            title(c, p.title(), 22, high() <= 760);
            body(c, p, high() <= 760, less, java.util.Map.of());
            ends(c, inside ? null : "Back", this::back, inside ? p.next() : null, done);
            show(c);
        }

        private void back() {
            back = null;
            show(opens());
        }

        @Override Layer layer() { return back == null ? null : back::run; }

        @Override void gone() { bars(on, Look.light(on)); }

        /** The light comes back once the pages of the key are over, and nothing slides. */
        @Override boolean enter(Runnable then) {
            int key = dark(on).getColor(R.color.main), app = on.getColor(R.color.main);
            view.setBackgroundColor(key);
            if (look == on) light(view, app, key, false);
            else bars(on, false);
            View in = all.getChildAt(0);
            if (Look.moves()) {
                in.setAlpha(0);
                in.animate().alpha(1).setDuration(500).setInterpolator(Look.EASE);
            }
            then.run();
            return true;
        }
    }

    // -- looking around

    private View tests() {
        room(false);
        LinearLayout c = page();
        title(c, "Test words", 28);
        text(c, "Pick one of four demo keys. Anyone can use them, so don’t write anything private. Use a different one on each phone.");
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
        EditText name = Look.add(c, Look.field(on, "Your name, as others see it", false), 20);
        EditText at = Look.add(c, Look.field(on, "Server code or address", true), 10);
        at.setText("127.0.0.1:7600");
        Look.add(c, Look.pill(on, Look.PLAIN, "This phone replaces another", () -> replace(person[0], at)), 6);
        ends(c, "Begin", () -> on.act(() -> Core.json("setup", person[0], at.getText(), pace(), name.getText()), on::fresh));
        return c;
    }

    private void replace(int person, EditText at) {
        Sheet s = new Sheet(on, "Replace a phone");
        EditText times = Look.add(s.in, Look.field(on, "Times replaced before", true), 16);
        times.setInputType(InputType.TYPE_CLASS_NUMBER);
        EditText days = Look.add(s.in, Look.field(on, "Days since you lost it (optional)", true), 10);
        days.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        Look.add(s.in, Look.pill(on, Look.FULL, "Go on", () -> {
            s.close();
            String t = times.getText().toString(), d = days.getText().toString();
            on.act(() -> Core.json("replace", person, at.getText(), pace(), "", t.isEmpty() ? "0" : t, d.isEmpty() ? "0" : d), on::fresh);
        }), 20);
    }
}
