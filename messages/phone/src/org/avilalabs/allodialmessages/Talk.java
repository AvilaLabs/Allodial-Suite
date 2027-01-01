package org.avilalabs.allodialmessages;

import android.content.Intent;
import android.graphics.Insets;
import android.graphics.RectF;
import android.os.CancellationSignal;
import android.provider.MediaStore;
import android.text.Editable;
import android.text.StaticLayout;
import android.text.TextWatcher;
import android.text.format.DateFormat;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsets;
import android.view.WindowInsetsAnimationControlListener;
import android.view.WindowInsetsAnimationController;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A conversation. */
final class Talk extends Page {
    static final int[] TIMES = {0, 60, 3600, 86400, 604800};
    static final String[] TIME_NAMES = {"Off", "1 minute", "1 hour", "1 day", "1 week"};
    /** How many are fetched at first, and then each time the top comes near. */
    private static final int FIRST = 60, MORE = 300;

    final int n;
    private final Ink ink;
    private FrameLayout all;
    private LinearLayout top;
    private Face face;
    private TextView name, under, bar, day;
    /** In a group: what its page has, such as who is in it and what is pinned. Null until it is known. */
    JSONObject info;
    /** The names that its members go by, for what is written with an @. */
    final HashMap<String, String> names = new HashMap<>();
    /** The line with what is pinned, and which of them it shows. */
    private LinearLayout pinned;
    private TextView pinnedText;
    private int shownPin;
    /** Whose messages aren't shown here. */
    private String hidden;
    private boolean shut;
    private String pins = "";
    /** Something that would be good to do, and that nobody has to. */
    private LinearLayout offer;
    private String offered = "";
    private Roll roll;
    private Write write;
    private Panel panel;
    /** Says where the effects are, the first few times. */
    private TextView hint;
    private Sky sky;
    private Jump jump;
    private LinearLayout tools;
    private JSONObject person = new JSONObject();
    private Insets bars = Insets.NONE;
    private int keys, gone;
    /** How high the foot is drawn, on its way to how high it is. */
    private final Spring foot = new Spring(0, .5f, v -> room());

    // what is known of the conversation
    private final ArrayList<Note> notes = new ArrayList<>();
    private final Map<String, Note> byId = new HashMap<>();
    /** Written here and not yet given back by the program, and under which key those are shown that were. */
    private final Map<String, Note> begun = new LinkedHashMap<>();
    private final Map<String, String> alias = new HashMap<>();
    private long version, there, host;
    private boolean more, first = true, asking, again, reading, settled;
    private String goal;
    private int counter, missed;

    private Map<String, Note> chosen;
    private final Spring select = new Spring(0, .003f, this::selected);
    private final ArrayList<Flight> flights = new ArrayList<>();

    Talk(MainActivity on, int n) { this(on, n, ""); }

    /** With a message that is looked for. */
    Talk(MainActivity on, int n, String goal) {
        super(on);
        this.n = n;
        this.goal = goal;
        ink = new Ink(on);
        foot.like(.24f, 1);
        select.like(.3f, .86f);
    }

    @Override String tag() {
        String at = roll == null ? null : roll.place();
        return "talk:" + n + (at == null ? "" : ":" + at);
    }

    String name() { return People.name(person); }

    /** Groups have numbers from here on, which says it before anything is known of one. */
    boolean group() { return n >= 0x40000000 && n != People.SELF; }

    /** Who wrote this one. */
    String who(Note x) { return x.mine ? "You" : group() ? x.writer : name(); }

    /** Their picture, as far as we know them. */
    JSONObject writer(Note x) {
        JSONObject known = x.contact > 0 ? Person.find(on.state(), x.contact) : null;
        if (known != null) return known;
        try {
            return new JSONObject().put("name", x.writer.isEmpty() ? "?" : x.writer);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** All the games, to choose one. */
    void games() { panel.open(Panel.GAMES); }

    /** These are notes to oneself, and nobody else is there. */
    boolean alone() { return n == People.SELF; }

    /** The card of a poll, kept so that its bars grow from where they were when a vote comes. */
    Poll.Card ballot(String id) {
        Poll.Card c = polls.computeIfAbsent(id, k -> new Poll.Card(this, k));
        if (c.getParent() instanceof ViewGroup g) g.removeView(c);
        return c;
    }

    private final HashMap<String, Poll.Card> polls = new HashMap<>();

    /** The card of a game. Those that were shown last are kept, so their boards aren't painted again when one scrolls. */
    GameCard card(String id) {
        GameCard c = cards.computeIfAbsent(id, k -> new GameCard(this));
        if (c.getParent() instanceof ViewGroup g) g.removeView(c);
        return c;
    }

    /** Its card, if it is in sight. */
    GameCard shown(String id) {
        for (Line l : roll.lines()) if (l.body instanceof GameCard g && g.is(id)) return g;
        return null;
    }

    void newest() { roll.toEnd(true); }

    private final java.util.LinkedHashMap<String, GameCard> cards = new java.util.LinkedHashMap<>(16, .75f, true) {
        @Override protected boolean removeEldestEntry(java.util.Map.Entry<String, GameCard> e) { return size() > 12; }
    };

    int width() { return roll != null && roll.getWidth() > 0 ? roll.getWidth() : on.getResources().getDisplayMetrics().widthPixels; }

    private int dp(float v) { return Look.dp(on, v); }

    // -- how it is put together

    @Override View make() {
        JSONObject p = Person.find(on.state(), n);
        if (p != null) person = p;
        else if (alone()) person = People.self();
        all = new FrameLayout(on);
        all.setClipChildren(false);
        roll = new Roll(this, ink);
        all.addView(roll);
        top = Look.column(on);
        LinearLayout r = Look.row(on);
        r.setPadding(dp(2), dp(4), dp(6), dp(6));
        r.addView(Look.button(on, R.drawable.i_back, ink.ink, "Back", on::back), new LinearLayout.LayoutParams(dp(48), dp(48)));
        LinearLayout who = Look.row(on);
        face = new Face(on);
        who.addView(face, new LinearLayout.LayoutParams(dp(38), dp(38)));
        LinearLayout t = Look.column(on);
        name = Look.weight(Look.text(on, "", 17, R.color.ink), 550);
        under = Look.text(on, "", 12.5f, R.color.dim);
        for (TextView x : new TextView[] {name, under}) {
            x.setSingleLine();
            x.setEllipsize(android.text.TextUtils.TruncateAt.END);
            // As wide as its words, so that the bell stands next to them.
            Look.add(t, x, 0, LayoutParams.WRAP_CONTENT, 0);
        }
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        w.leftMargin = dp(11);
        who.addView(t, w);
        who.setMinimumHeight(dp(48));
        who.setPadding(0, 0, dp(8), 0);
        Look.press(who, Look.round(0, dp(24)), dp(24), () -> on.push(group() ? new Group(on, n) : new Person(on, n)));
        r.addView(who, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        LinearLayout.LayoutParams one = new LinearLayout.LayoutParams(dp(48), dp(48)), two = new LinearLayout.LayoutParams(dp(48), dp(48)), three = new LinearLayout.LayoutParams(dp(48), dp(48));
        // Three buttons are all that a narrow screen has room for next to a name. The search is on the person's page as well.
        if (alone() || group()) r.addView(Look.button(on, R.drawable.i_search, ink.ink, "Search in this chat", () -> on.push(new Find(on, n))), one);
        else {
            r.addView(Look.button(on, R.drawable.i_call, ink.ink, "Call", () -> Calls.start(on, n, false)), one);
            r.addView(Look.button(on, R.drawable.i_video, ink.ink, "Video call", () -> Calls.start(on, n, true)), two);
            // With large text the name needs its place. The person's page, behind the name, offers the same.
            if (on.getResources().getConfiguration().fontScale < 1.35f) r.addView(Look.button(on, R.drawable.i_shield, ink.ink, "Verify", this::ask), three);
        }
        top.addView(r);
        bar = Look.text(on, "", 14, R.color.red);
        bar.setGravity(Gravity.CENTER);
        bar.setPadding(dp(16), dp(2), dp(16), dp(10));
        bar.setVisibility(View.GONE);
        top.addView(bar);
        pinned = Look.row(on);
        pinned.setPadding(dp(12), 0, dp(12), 0);
        pinned.setMinimumHeight(dp(36));
        android.widget.ImageView pin = new android.widget.ImageView(on);
        pin.setImageDrawable(Look.icon(on, R.drawable.i_pin, ink.accent));
        pinned.addView(pin, new LinearLayout.LayoutParams(dp(17), dp(17)));
        pinnedText = Look.text(on, "", 14, R.color.ink);
        pinnedText.setSingleLine();
        pinnedText.setEllipsize(android.text.TextUtils.TruncateAt.END);
        pinnedText.setPadding(dp(9), 0, 0, 0);
        Look.add(pinned, pinnedText, 0, 0, 1);
        pinned.setVisibility(View.GONE);
        pinned.setAccessibilityDelegate(Look.BUTTON);
        Look.press(pinned, Look.round(on.getColor(R.color.side), dp(12)), dp(12), this::nextPin);
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        at.setMargins(dp(12), 0, dp(12), dp(6));
        top.addView(pinned, at);
        offer = new LinearLayout(on);
        offer.setOrientation(LinearLayout.VERTICAL);
        offer.setPadding(dp(16), dp(6), dp(6), dp(6));
        offer.setBackground(Look.round(on.getColor(R.color.side), dp(18)));
        offer.setVisibility(View.GONE);
        LinearLayout.LayoutParams o = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        o.setMargins(dp(12), 0, dp(12), dp(8));
        top.addView(offer, o);
        top.setBackground(new Edge(ink.main, true));
        all.addView(top, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        day = Look.weight(Look.text(on, "", 12, R.color.mid), 550);
        android.graphics.drawable.GradientDrawable shape = Look.round(on.getColor(R.color.sheet), dp(14));
        shape.setStroke(dp(1), ink.line);
        day.setBackground(shape);
        day.setElevation(dp(3));
        day.setPadding(dp(12), dp(5), dp(12), dp(5));
        day.setAlpha(0);
        day.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        all.addView(day, new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL));
        jump = new Jump();
        all.addView(jump, new FrameLayout.LayoutParams(dp(56), dp(56), Gravity.BOTTOM | Gravity.END));
        named(person.optJSONArray("draft_named"));
        write = new Write(this, ink, this::drafted);
        write.setBackground(new Edge(ink.main, false));
        write.put(Later.waits(n, person.optString("draft")) ? "" : person.optString("draft"));
        write.tray.keep(person.optJSONArray("tray"));
        all.addView(write, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        top.addOnLayoutChangeListener((v, a, b, c, d, e, f, g, h) -> room());
        write.addOnLayoutChangeListener((v, a, b, c, d, e, f, g, h) -> {
            if (d - b == h - f && foot.now() > 0) return;
            if (foot.now() == 0) foot.set(d - b);
            else foot.go(d - b);
        });
        panel = new Panel(this, ink, this::room);
        all.addView(panel.strip, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, panel.stripHigh(), Gravity.BOTTOM));
        all.addView(panel.box, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, panel.high(), Gravity.BOTTOM));
        hint = Look.weight(Look.text(on, "Hold for effects", 14, R.color.main), 500);
        hint.setBackground(Look.round(ink.ink, dp(16)));
        hint.setPadding(dp(14), dp(7), dp(14), dp(7));
        hint.setVisibility(View.GONE);
        hint.setOnClickListener(v -> effects());
        FrameLayout.LayoutParams h = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        h.rightMargin = dp(12);
        all.addView(hint, h);
        sky = new Sky(on);
        all.addView(sky);
        return all;
    }

    @Override void fit(Insets bars, int keys) {
        this.keys = Math.max(0, keys - bars.bottom);
        if (!bars.equals(this.bars)) {
            this.bars = bars;
            top.setPadding(bars.left, bars.top, bars.right, 0);
            write.setPadding(bars.left, dp(6), bars.right, bars.bottom);
            FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) roll.getLayoutParams();
            p.setMargins(bars.left, 0, bars.right, 0);
            roll.setLayoutParams(p);
            p = (FrameLayout.LayoutParams) jump.getLayoutParams();
            p.rightMargin = bars.right;
            jump.setLayoutParams(p);
        }
        panel.fit(bars, this.keys, on.keysMove());
        room();
    }

    /** The list reaches under the head and the foot, so that nothing is laid out anew while the keyboard moves. */
    private void room() {
        if (roll == null || write == null || panel == null) return;
        int lift = Math.max(keys, panel.lifts()), under = lift + Math.round(panel.stripHigh() * panel.strip(lift));
        panel.put(lift);
        write.setTranslationY(-under);
        if (tools != null) tools.setTranslationY(-lift);
        jump.setTranslationY(-under - foot.now() - dp(2));
        hint.setTranslationY(-under - foot.now() - dp(2));
        day.setTranslationY(top.getHeight() + dp(8));
        roll.room(top.getHeight(), Math.round(foot.now()) + under + dp(6));
    }

    /** What rows run under. It fades out at the edge and is solid behind the words. */
    private static final class Edge extends android.graphics.drawable.Drawable {
        private final android.graphics.Paint p = new android.graphics.Paint(), s = new android.graphics.Paint();
        private final int color;
        private final boolean top;

        Edge(int color, boolean top) {
            this.color = color;
            this.top = top;
            s.setColor(color);
        }

        @Override protected void onBoundsChange(android.graphics.Rect b) {
            float h = 14 * android.content.res.Resources.getSystem().getDisplayMetrics().density;
            float y = top ? b.bottom : b.top;
            p.setShader(new android.graphics.LinearGradient(0, y, 0, top ? y + h : y - h, color, color & 0xffffff,
                android.graphics.Shader.TileMode.CLAMP));
        }

        @Override public void draw(android.graphics.Canvas c) {
            android.graphics.Rect b = getBounds();
            float h = 14 * android.content.res.Resources.getSystem().getDisplayMetrics().density;
            c.drawRect(b.left, b.top, b.right, b.bottom + (top ? 0 : h * 40), s);
            c.drawRect(b.left, top ? b.bottom : b.top - h, b.right, top ? b.bottom + h : b.top, p);
        }

        @Override public void setAlpha(int a) { }
        @Override public void setColorFilter(android.graphics.ColorFilter f) { }
        @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
    }

    // -- what came

    @Override void update(JSONObject s) {
        JSONObject p = Person.find(s, n);
        if (p == null) return;
        person = p;
        gone = p.optInt("gone");
        on.board.again();
        face.set(p);
        name.setText(People.name(p));
        name.setCompoundDrawablesRelativeWithIntrinsicBounds(null, null, p.optBoolean("muted") ? small(R.drawable.i_mute) : null, null);
        name.setCompoundDrawablePadding(dp(5));
        int people = p.optInt("people");
        under.setText(gone > 0 ? "Messages disappear after " + timeName(gone) : group() && people > 0 ? Group.count(p) : People.standing(p));
        String st = p.optString("standing");
        boolean nobody = group() && people == 1 && p.has("waiting");
        String trouble = alone() ? "" : !s.optBoolean("online") && !s.optString("trouble").equals("not connected yet") ? "No connection. "
            + "Messages will send when you’re back online."
            : st.equals("copied") ? "Someone else is using your key. Tap the name." : p.optBoolean("second") && !p.optBoolean("compared")
            && !p.optBoolean("met") ? "Two people answered your invitation. Tap the name." : st.equals("waiting") ? p.optBoolean("asked") ? "Request sent. An admin has to let you "
                + "in." : "Waiting for the person who invited you to come online."
            : st.equals("out") ? "You’re not in this group." : closed() ? "Only admins can write here." : Later.waits(n) ? "Your messages "
                + "will send when it’s ready." : nobody ? "No one has joined yet. They’ll only see what you write after they join." : "";
        if (!trouble.contentEquals(bar.getText())) bar.setText(trouble);
        // Red is for what is wrong, and to wait or to be out isn't.
        bar.setTextColor(on.getColor(st.equals("waiting") || st.equals("out") || closed() || trouble.startsWith("No one") ? R.color.dim : R.color.red));
        bar.setVisibility(trouble.isEmpty() ? View.GONE : View.VISIBLE);
        offer(p, st);
        // Nobody can write who isn't in it.
        write.setVisibility(chosen == null && !st.equals("out") && !st.equals("waiting") && !closed() ? View.VISIBLE : View.INVISIBLE);
        write.tray.keep(p.optJSONArray("tray"));
        pull();
        if (group()) Group.fetch(on, n, g -> {
            info = g;
            grouped();
        });
    }

    private void named(JSONArray all) {
        for (int i = 0; all != null && i < all.length(); i++) names.put(all.optJSONObject(i).optString("id"), all.optJSONObject(i).optString("name"));
    }

    private void grouped() {
        // Only now it is known whether there is a field to write in.
        if (closed() != shut) {
            shut = !shut;
            update(on.state());
        }
        named(info.optJSONArray("members"));
        JSONArray members = info.optJSONArray("members");
        StringBuilder unwanted = new StringBuilder();
        for (int i = 0; members != null && i < members.length(); i++) {
            if (members.optJSONObject(i).optBoolean("hidden")) unwanted.append(members.optJSONObject(i).optString("id"));
        }
        // What they wrote didn't change, so it is all read again.
        if (hidden != null && !hidden.contentEquals(unwanted)) {
            version = 0;
            pull();
        }
        hidden = unwanted.toString();
        write.knows();
        write.newcomers(info.optJSONArray("fresh"));
        JSONArray all = info.optJSONArray("pinned");
        String now = String.valueOf(all);
        if (now.equals(pins)) return;
        pins = now;
        shownPin = 0;
        showPin();
    }

    private void showPin() {
        JSONArray all = info.optJSONArray("pinned");
        boolean any = all != null && all.length() > 0;
        pinned.setVisibility(any ? View.VISIBLE : View.GONE);
        if (!any) return;
        JSONObject x = all.optJSONObject(shownPin % all.length());
        String who = x.optString("writer"), words = (who.isEmpty() ? "" : who + ": ") + x.optString("text").replace('\n', ' ');
        pinnedText.setText(words);
        pinned.setContentDescription("Pinned message. " + words);
    }

    /** Goes to the one that is shown, and shows the one before it. */
    private void nextPin() {
        JSONArray all = info.optJSONArray("pinned");
        if (all == null || all.length() == 0) return;
        jump(all.optJSONObject(shownPin % all.length()).optString("id"));
        shownPin = (shownPin + 1) % all.length();
        showPin();
    }

    /** Whether the group lets us do this, and whether this message is pinned there. */
    boolean may(String what) {
        return info != null && info.optJSONObject("buttons") != null && info.optJSONObject("buttons").optBoolean(what);
    }

    boolean admin() {
        JSONArray all = info == null ? null : info.optJSONArray("members");
        for (int i = 0; all != null && i < all.length(); i++) if (all.optJSONObject(i).optBoolean("me")) return all.optJSONObject(i).optBoolean("admin");
        return false;
    }

    void deleteForAll(Note x) {
        Sheet s = new Sheet(on, "Delete for everyone?");
        Look.add(s.in, Look.text(on, "It will be deleted for everyone, and they’ll see that you deleted a message. They may have already "
            + "read it.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Delete", () -> {
            s.close();
            on.command("remove-message", n, x.id);
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    /** Removes again somebody whose removal didn't count. */
    void remove(Note x) {
        String id = x.e.optString("who"), who = names.getOrDefault(id, "them");
        Sheet s = new Sheet(on, "Remove " + who + "?");
        Look.add(s.in, Look.text(on, who + " won’t get new messages.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Remove", () -> {
            s.close();
            on.command("group-act", n, "remove", id);
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    /** Whether the group lets only others write. */
    boolean closed() { return info != null && info.optBoolean("in") && !may("write"); }

    boolean isPinned(String id) {
        JSONArray all = info == null ? null : info.optJSONArray("pinned");
        for (int i = 0; all != null && i < all.length(); i++) if (all.optJSONObject(i).optString("id").equals(id)) return true;
        return false;
    }

    private void offer(JSONObject p, String st) {
        String who = People.name(p), key = "offer" + n;
        boolean waits = st.equals("answered"), check = st.equals("connected") && !p.optBoolean("met") && !p.optBoolean("compared")
            && !p.optString("words").isEmpty() && !on.kept(key, false);
        // Said until somebody has read it, and before the first note is lost.
        boolean only = alone() && !on.kept(key, false);
        String words = only ? "Notes are only on this phone. If you lose it, they’re gone." : waits ? "Waiting for " + who + "’s phone. "
            + "You can already send messages." : check ? "Make sure it’s really " + who + ". Compare four words on a call." : "";
        if (words.equals(offered)) return;
        offered = words;
        offer.removeAllViews();
        offer.setVisibility(words.isEmpty() ? View.GONE : View.VISIBLE);
        if (words.isEmpty()) return;
        TextView t = Look.text(on, words, 14, R.color.mid);
        t.setPadding(0, dp(6), dp(8), dp(6));
        LinearLayout line = Look.row(on);
        offer.addView(line);
        Look.add(line, t, 0, 0, 1);
        if (!check && !only) return;
        if (check) {
            TextView b = Look.pill(on, Look.PLAIN, "Compare", () -> on.push(new Person(on, n)));
            b.setTextColor(ink.accent);
            b.setTextSize(15);
            // Beside large text, the words would have no room.
            boolean large = on.getResources().getConfiguration().fontScale >= 1.35f;
            Look.add(large ? offer : line, b, 0, LayoutParams.WRAP_CONTENT, 0);
        }
        line.addView(Look.button(on, R.drawable.i_close, ink.dim, only ? "Got it" : "Not now", () -> {
            on.keep(key, true);
            offer(person, st);
        }), new LinearLayout.LayoutParams(dp(44), dp(48)));
    }

    private android.graphics.drawable.Drawable small(int icon) {
        android.graphics.drawable.Drawable d = Look.icon(on, icon, ink.dim);
        return new android.graphics.drawable.InsetDrawable(d, 0) {
            @Override public int getIntrinsicWidth() { return dp(16); }
            @Override public int getIntrinsicHeight() { return dp(16); }
        };
    }

    static String timeName(int s) {
        for (int i = 0; i < TIMES.length; i++) if (TIMES[i] == s) return TIME_NAMES[i];
        return s + " seconds";
    }

    /** What a job brings back: new and changed messages, those that went, and how far mine got. */
    private record Got(ArrayList<Note> notes, JSONArray lifted, boolean all, boolean more, long version, long there, long host) { }

    private Got read(Object... command) throws Core.Problem {
        JSONObject r = Core.json(command);
        JSONArray e = r.optJSONArray("entries");
        ArrayList<Note> l = new ArrayList<>();
        int most = Math.min(dp(480), Math.round(width() * .76f)) - 2 * Math.round(13.5f * ink.d), less = group() ? dp(30) : 0;
        for (int i = 0; e != null && i < e.length(); i++) l.add(new Note(e.optJSONObject(i)));
        // The words are laid out here, so the screen doesn't wait for that while it scrolls. Of very many, those in the middle
        // are done afterwards.
        ArrayList<Note> later = new ArrayList<>();
        for (int i = 0; i < l.size(); i++) {
            Note x = l.get(i);
            if (!x.is("text") || x.emoji > 0) continue;
            if (i < 200 || i >= l.size() - 200) x.lay(ink, x.mine ? most : most - less);
            else later.add(x);
        }
        if (!later.isEmpty()) MainActivity.PICTURES.execute(() -> { for (Note x : later) x.lay(ink, x.mine ? most : most - less); });
        return new Got(l, r.optJSONArray("lifted"), r.optBoolean("all"), r.optBoolean("more"), r.optLong("version"), r.optLong("there"),
            r.optLong("host"));
    }

    private void pull() {
        if (asking) {
            again = true;
            return;
        }
        asking = true;
        long since = version;
        String from = first ? goal : "";
        on.act(() -> {
            try {
                return read("rows", n, since, FIRST, from);
            } catch (Core.Problem e) {
                return null;
            }
        }, g -> {
            asking = false;
            if (g != null) take(g);
            if (person.optInt("unread") > 0 && on.front() == this) on.command("looked", n);
            if (again) {
                again = false;
                pull();
            }
        });
    }

    private static int order(Note a, Note b) {
        if (a.opened != b.opened) return a.opened ? -1 : 1;
        return a.clock != b.clock ? Long.compare(a.clock, b.clock) : a.id.compareTo(b.id);
    }

    private int spot(Note x) {
        int a = 0, b = notes.size();
        while (a < b) {
            int m = (a + b) / 2;
            if (order(notes.get(m), x) < 0) a = m + 1;
            else b = m;
        }
        return a;
    }

    private void take(Got g) {
        version = g.version;
        there = g.there;
        host = g.host;
        int seen = 0;
        if (g.all) {
            notes.clear();
            byId.clear();
            more = g.more;
        }
        for (int i = 0; g.lifted != null && i < g.lifted.length(); i++) {
            Note old = byId.remove(g.lifted.optString(i));
            if (old != null) notes.remove(old);
        }
        for (Note x : g.notes) {
            // What somebody writes whom we don't want to read.
            if (x.e.optBoolean("hidden")) {
                Note old = byId.remove(x.id);
                if (old != null) notes.remove(old);
                continue;
            }
            // Those before the first one that is here come when somebody scrolls there.
            if (!g.all && more && !notes.isEmpty() && order(x, notes.get(0)) < 0) continue;
            String key = alias.get(x.id);
            if (key != null) {
                x.key = key;
                begun.remove(key);
            }
            Note old = byId.put(x.id, x);
            if (old != null) notes.remove(old);
            else if (!g.all && !x.mine && !x.is("note")) seen++;
            notes.add(g.all ? notes.size() : spot(x), x);
        }
        boolean was = first;
        // Nothing new counts while the end is in sight.
        if (!first && !roll.atEnd()) missed += seen;
        show();
        if (was) {
            first = false;
            Note r = Later.waits(n, person.optString("draft")) ? null : byId.get(person.optString("draft_reply"));
            if (r != null) write.answer(r);
            if (!goal.isEmpty() && byId.containsKey(goal)) {
                roll.toKey(goal, false);
                all.post(() -> {
                    Line l = roll.line(goal);
                    if (l != null) l.flash();
                });
            }
        }
        effectsNow();
        // What was sent with an effect plays once it stands there.
        for (Note x : g.notes) if (due.containsKey(x.id)) {
            int effect = due.remove(x.id);
            all.post(() -> play(x.key, effect, true));
        }
    }

    /** With a photo or a file it is played when that has come back from the program. */
    private final Map<String, Integer> due = new HashMap<>();

    /** The top comes near. */
    void scrolled() {
        if (more && !reading && roll.firstShown() < 40 && !notes.isEmpty()) earlier(null);
        if (roll.atEnd()) missed = 0;
        jump.look();
        if (roll.moving() && !roll.atEnd() && !first) showDay();
    }

    private void earlier(Runnable then) {
        Note from = null;
        for (Note x : notes) if (!x.opened) {
            from = x;
            break;
        }
        if (from == null) return;
        String id = from.id;
        reading = true;
        on.act(() -> {
            try {
                return read("earlier", n, id, MORE);
            } catch (Core.Problem e) {
                return null;
            }
        }, g -> {
            reading = false;
            if (g == null) return;
            more = g.more;
            int at = 0;
            for (Note x : g.notes) if (!byId.containsKey(x.id) && !x.e.optBoolean("hidden")) {
                byId.put(x.id, x);
                notes.add(at++, x);
            }
            show();
            if (then != null) then.run();
        });
    }

    /** What the rows were made from the last time, and the row of each message by its key. */
    private ArrayList<Note> made = new ArrayList<>();
    private final HashMap<String, Unit> where = new HashMap<>();

    /** Makes the rows from what is known. Only those around what changed are made anew, since there can be many thousands. */
    private void show() {
        ArrayList<Note> l = new ArrayList<>(notes);
        l.addAll(begun.values());
        Unit[] was = roll.rows().all;
        int n = l.size(), o = made.size(), same = 0, tail = 0;
        while (same < n && same < o && l.get(same) == made.get(same)) same++;
        while (tail < n - same && tail < o - same && l.get(n - 1 - tail) == made.get(o - 1 - tail)) tail++;
        // The rows that stay at the top and at the end, but for one next to what changed: it can look different now.
        int head = 0, from = 0, foot = was.length, to = n;
        while (head < was.length && from + was[head].notes.length <= same) from += was[head++].notes.length;
        if (head > 0 && same < Math.max(n, o)) from -= was[--head].notes.length;
        while (foot > head && n - to + was[foot - 1].notes.length <= tail) to -= was[--foot].notes.length;
        if (foot < was.length) to += was[foot++].notes.length;
        for (int i = head; i < foot; i++) for (Note x : was[i].notes) where.remove(x.key);
        ArrayList<Unit> u = new ArrayList<>(was.length + 8);
        u.addAll(java.util.Arrays.asList(was).subList(0, head));
        TimeZone zone = TimeZone.getDefault();
        for (int i = from; i < to;) {
            int end = i + 1;
            if (l.get(i).picture()) while (end < to && together(l.get(end - 1), l.get(end))) end++;
            Unit x = new Unit(l.subList(i, end).toArray(new Note[0]));
            for (Note k : x.notes) where.put(k.key, x);
            join(zone, u.isEmpty() ? null : u.get(u.size() - 1), x);
            u.add(x);
            i = end;
        }
        if (foot < was.length) {
            if (!u.isEmpty()) u.get(u.size() - 1).below = was[foot].above;
            u.addAll(java.util.Arrays.asList(was).subList(foot, was.length));
        }
        made = l;
        // Only the last one of mine says how far it got.
        boolean found = false;
        for (int i = u.size() - 1; i >= 0; i--) {
            Unit x = u.get(i);
            boolean it = !found && x.n.mine && !x.n.small();
            found |= it;
            boolean says = it && !x.notes[x.notes.length - 1].opened;
            int state = it ? stateOf(x.notes[x.notes.length - 1]) : 0;
            if (x.last == says && x.state == state) continue;
            Unit c = x.copy();
            c.last = says;
            c.state = state;
            u.set(i, c);
            for (Note k : c.notes) where.put(k.key, c);
        }
        boolean quiet = first || !settled;
        roll.set(new Roll.Rows(u.toArray(new Unit[0]), where), first, line -> {
            if (flying(line.u.key)) return;
            // It comes in its own way.
            for (Note x : line.u.notes) if (due.containsKey(x.id)) return;
            if (!quiet && (line.u.n.effect == 0 || line.u.n.effect == Sky.HIDDEN || line.u.n.mine)) line.enter();
        });
        String st = person.optString("standing");
        write.setVisibility(chosen == null && !st.equals("out") && !st.equals("waiting") && !closed() ? View.VISIBLE : View.INVISIBLE);
    }

    private int stateOf(Note x) { return x.no <= there ? Note.THERE : x.no <= host ? Note.HOST : Note.WAY; }

    /** How a row and the one above it go together. */
    private void join(TimeZone zone, Unit before, Unit x) {
        Note a = before == null ? null : before.notes[before.notes.length - 1], b = x.n;
        boolean gap = a == null || b.at - a.at > 3600 && !b.is("note");
        boolean other = a == null || dayOf(zone, a.at) != dayOf(zone, b.at);
        if (gap || other) x.head = head(b.at, other);
        x.above = a != null && x.head.isEmpty() && a.mine == b.mine && a.by.equals(b.by) && !a.is("note") && !b.is("note") && !a.is("taken") && !b.is("taken")
            && b.at - a.at < 600 && b.reply.isEmpty() && b.emoji == 0 && a.emoji == 0 && !a.is("ask") && !b.is("ask") && !a.is("game")
            && !b.is("game");
        if (before != null) before.below = x.above;
    }

    private static boolean together(Note a, Note b) {
        // Words belong to what was sent together with them, and end it.
        return b.picture() && a.words.isEmpty() && (b.words.isEmpty() || a.at == b.at) && a.effect == Sky.HIDDEN == (b.effect == Sky.HIDDEN) && a.mine == b.mine && a.opened == b.opened && Math.abs(b.at - a.at) < 60 && b.reply.isEmpty();
    }

    private static long dayOf(TimeZone z, long at) { return Math.floorDiv(at * 1000 + z.getOffset(at * 1000), 86_400_000L); }

    private final Map<Long, String> heads = new HashMap<>();

    private String head(long at, boolean day) {
        return heads.computeIfAbsent(day ? at : -at, k -> day ? full(on, at) : clock(on, at));
    }

    Note find(String id) { return byId.get(id); }

    /** A tap on the line of a call. It asks first, since nobody wants to call by mistake. */
    void again(boolean video) {
        Sheet s = new Sheet(on, "Call " + People.name(person) + "?");
        for (boolean v : new boolean[] {video, !video}) s.line(v ? R.drawable.i_video : R.drawable.i_call, v ? "Video call" : "Voice call", () -> Calls.start(on, n, v));
    }

    void laid() { }

    void placed() { for (Flight f : flights) f.invalidate(); }

    void rested() { }

    // -- the day while it scrolls

    private final Runnable hideDay = () -> day.animate().alpha(0).setDuration(220);

    private void showDay() {
        for (Line l : roll.lines()) {
            if (l.getY() + l.getHeight() < top.getHeight() + dp(40)) continue;
            String s = DateUtils.isToday(l.u.n.at * 1000) ? "Today" : DateUtils.formatDateTime(on, l.u.n.at * 1000,
                DateUtils.FORMAT_SHOW_DATE | DateUtils.FORMAT_SHOW_WEEKDAY | DateUtils.FORMAT_ABBREV_ALL);
            if (!s.contentEquals(day.getText())) day.setText(s);
            break;
        }
        if (day.getAlpha() == 0) day.animate().alpha(1).setDuration(120);
        day.removeCallbacks(hideDay);
        day.postDelayed(hideDay, 900);
    }

    /** The way back to the newest, with how many came meanwhile. */
    private final class Jump extends View {
        private final Spring there = new Spring(0, .004f, v -> {
            setScaleX(Math.max(0, v));
            setScaleY(Math.max(0, v));
            setVisibility(v < .02f ? INVISIBLE : VISIBLE);
        });
        private final android.graphics.drawable.Drawable down = Look.icon(on, R.drawable.i_down, ink.ink);
        private final android.text.TextPaint words = Ink.pen(on, 11.5f, ink.onAccent, 650);
        private int count = -1;

        Jump() {
            super(on);
            there.like(.32f, .7f).set(0);
            setOnClickListener(v -> roll.toEnd(true));
            setAccessibilityDelegate(Look.BUTTON);
        }

        void look() {
            there.go(roll.count() > 0 && !roll.atEnd() ? 1 : 0);
            if (count == missed) return;
            count = missed;
            setContentDescription(count == 0 ? "Go to the latest" : count + " new. Go to the latest");
            invalidate();
        }

        @Override protected void onDraw(android.graphics.Canvas c) {
            float x = getWidth() / 2f - dp(2), y = getHeight() / 2f + dp(2), h = dp(20);
            ink.fill.setColor(ink.main);
            ink.fill.setShadowLayer(dp(5), 0, dp(1.5f), 0x30000000);
            c.drawCircle(x, y, h, ink.fill);
            ink.fill.clearShadowLayer();
            ink.stroke.setColor(ink.line);
            ink.stroke.setStrokeWidth(ink.d);
            c.drawCircle(x, y, h, ink.stroke);
            int k = dp(11);
            down.setBounds((int) x - k, (int) y - k, (int) x + k, (int) y + k);
            down.draw(c);
            if (missed == 0) return;
            String s = missed > 99 ? "99+" : "" + missed;
            float w = Math.max(dp(10), words.measureText(s) / 2 + dp(6));
            ink.fill.setColor(ink.accent);
            c.drawRoundRect(x - w, y - h - dp(9), x + w, y - h + dp(11), dp(10), dp(10), ink.fill);
            c.drawText(s, x - words.measureText(s) / 2, y - h + dp(1) - (words.ascent() + words.descent()) / 2, words);
        }
    }

    // -- the keyboard under the finger

    private WindowInsetsAnimationController control;
    private CancellationSignal asked;
    private float grip;
    private int full, held;

    /** Pulled down over the keyboard, the finger takes it along. Gives back how far, since the rows go with it by themselves. */
    float dragged(float y, boolean vertical) {
        if (on.board.ours()) return on.board.dragged(y, vertical, write);
        if (control != null) {
            int h = Math.round(Look.clamp(full - (y - grip), 0, full)), before = held;
            held = h;
            control.setInsetsAndAlpha(Insets.of(0, 0, 0, h), 1, 1 - h / (float) full);
            return before - h;
        }
        if (!vertical || keys == 0 || asked != null || !Look.moves()) return 0;
        int[] at = new int[2];
        write.getLocationOnScreen(at);
        if (y < at[1]) return 0;
        grip = y;
        asked = new CancellationSignal();
        view.getWindowInsetsController().controlWindowInsetsAnimation(WindowInsets.Type.ime(), -1, null, asked,
            new WindowInsetsAnimationControlListener() {
                @Override public void onReady(WindowInsetsAnimationController c, int types) {
                    control = c;
                    held = full = Math.max(1, c.getShownStateInsets().bottom);
                }
                @Override public void onFinished(WindowInsetsAnimationController c) { free(); }
                @Override public void onCancelled(WindowInsetsAnimationController c) { free(); }
            });
        return 0;
    }

    private void free() {
        control = null;
        asked = null;
    }

    boolean holds() { return control != null || on.board.drags(); }

    /** The finger let go. */
    void let(float speed) {
        if (on.board.let(speed)) return;
        WindowInsetsAnimationController c = control;
        if (c == null) {
            if (asked != null) asked.cancel();
            asked = null;
            return;
        }
        int now = c.getCurrentInsets().bottom;
        boolean away = speed > dp(500) || now < full * .55f && speed > -dp(300);
        Spring s = new Spring(now, .5f, v -> {
            if (control == c) c.setInsetsAndAlpha(Insets.of(0, 0, 0, Math.round(Look.clamp(v, 0, full))), 1, 1 - Look.clamp(v / full, 0, 1));
        });
        s.like(.28f, 1).go(away ? 0 : full, -speed, () -> {
            if (control != c) return;
            c.finish(!away);
            if (away && write.field.hasFocus()) write.field.clearFocus();
        });
    }

    // -- writing

    private final Runnable keepDraft = this::keepDraft;

    private void drafted() {
        write.removeCallbacks(keepDraft);
        write.postDelayed(keepDraft, 500);
    }

    /** What was begun is written down, sealed like everything else, so it is there again whatever happens to the app. */
    void keepDraft() {
        if (write == null || write.edit != null) return;
        write.removeCallbacks(keepDraft);
        String t = write.text(), r = write.reply == null ? "" : write.reply.id;
        JSONObject now = Person.find(on.state(), n);
        if (now == null || t.equals(now.optString("draft")) && r.equals(now.optString("draft_reply"))) return;
        // The words of what still waits stay written down until it went out, in case the app ends before.
        if (t.isEmpty() && Later.waits(n, now.optString("draft"))) return;
        on.command("draft", n, t, r);
    }

    void send(int effect) {
        String text = write.text().trim(), plain = write.plain().trim();
        if (write.edit != null) {
            Note e = write.edit;
            if (text.isEmpty() && !e.is("file")) return;
            write.leave();
            on.act(() -> Core.run("edit", n, e.id, text), r -> { });
            return;
        }
        if (effect == 0) effect = write.effect();
        if (!tray().isEmpty()) {
            sendTray(text, effect);
            return;
        }
        if (text.isEmpty()) return;
        int with = effect;
        String to = write.reply == null ? "" : write.reply.id, key = "new" + counter++ + System.nanoTime();
        RectF from = this.write.where();
        StaticLayout words = Ink.lay(plain, ink.theirs, write.field.getWidth() - write.field.getPaddingLeft() - write.field.getPaddingRight(), 0);
        write.put("");
        write.leave();
        // It stands there at once. The program gives it back a moment later, and then only its number changes.
        Note x;
        try {
            x = new Note(new JSONObject().put("id", key).put("key", key).put("kind", "text").put("text", plain).put("mine", true)
                .put("at", System.currentTimeMillis() / 1000).put("clock", Long.MAX_VALUE).put("no", Long.MAX_VALUE).put("effect", with)
                .put("reply", to).put("played", true));
        } catch (JSONException e) {
            return;
        }
        begun.put(key, x);
        fly(key, from, words, with);
        roll.stop();
        show();
        if (!roll.atEnd()) roll.toEnd(true);
        on.act(() -> {
            try {
                return Core.json("write", n, text, to, with, gone).optString("id");
            } catch (Core.Problem e) {
                // It isn't lost. If something else was begun by now, that stays in front.
                on.main.post(() -> {
                    begun.remove(key);
                    show();
                    unsent(text);
                });
                throw e;
            }
        }, id -> {
            alias.put(id, key);
            pull();
        });
    }

    private void unsent(String text) {
        if (text.isEmpty()) return;
        String now = write.text();
        write.put(now.isEmpty() ? text : now + "\n" + text);
        drafted();
    }

    /** What is attached and what was written to it go out together, or not at all. */
    private void sendTray(String text, int effect) {
        Tray t = tray();
        if (!t.done()) {
            late = effect;
            t.when(() -> send(effect));
            return;
        }
        ArrayList<Pictures.Shot> l = t.take();
        StringBuilder ids = new StringBuilder();
        for (Pictures.Shot s : l) ids.append(ids.length() == 0 ? "" : ",").append(s.id);
        String last = l.get(l.size() - 1).id;
        Note to = write.reply;
        write.put("");
        write.leave();
        roll.stop();
        if (effect > 0 && effect != Sky.HIDDEN) due.put(last, effect);
        on.act(() -> {
            try {
                return Core.run("send-tray", n, ids.toString(), text, to == null ? "" : to.id, effect, gone);
            } catch (Core.Problem e) {
                on.main.post(() -> {
                    due.remove(last);
                    t.back(l);
                    if (to != null && write.reply == null) write.answer(to);
                    unsent(text);
                });
                throw e;
            }
        }, r -> {
            pull();
            roll.toEnd(true);
        });
    }

    private int late;

    /** Send was tapped, some of it isn't ready yet, and this page turns to something else. It goes out by itself when it is. */
    private void passOn() {
        if (!tray().waits()) return;
        String text = write.text().trim(), to = write.reply == null ? "" : write.reply.id;
        int effect = late, gone = this.gone;
        ArrayList<Pictures.Shot> l = tray().take();
        Later.add(n, text, l, w -> {
            StringBuilder ids = new StringBuilder();
            for (Pictures.Shot s : l) ids.append(ids.length() == 0 ? "" : ",").append(s.id);
            on.act(() -> {
                boolean went = false;
                try {
                    Core.run("send-tray", n, ids.toString(), text, to, effect, gone);
                    went = true;
                    undraft(n, text);
                    return null;
                } finally {
                    boolean out = went;
                    on.main.post(() -> {
                        w.over(out);
                        passed(on, n, out ? "" : text);
                    });
                }
            }, r -> { });
        }, bad -> {
            String why = ((Pictures.Shot) bad).why;
            if (!on.isDestroyed()) on.tell(why.isEmpty() ? "It wasn’t sent." : why + " Nothing was sent.");
            passed(on, n, text);
        });
    }

    /** The words were kept as a draft until they went out, in case the app ends before. Something new may stand there by now. */
    private static void undraft(int n, String text) {
        try {
            JSONObject now = Person.find(Core.json("state"), n);
            if (now != null && now.optString("draft").trim().equals(text)) Core.run("draft", n, "", "");
        } catch (Core.Problem e) {
            // The message went out. At worst its words are still there as a draft.
        }
    }

    /** What waited went out, or its words are there again. */
    private static void passed(MainActivity on, int n, String text) {
        if (on.isDestroyed() || !(on.front() instanceof Talk t) || t.n != n) return;
        if (!t.write.text().equals(text)) t.unsent(text);
        t.update(on.state());
    }

    /** What goes with a file: the message it answers and when it disappears. */
    private Object[] how() {
        String to = write.reply == null ? "" : write.reply.id;
        if (write.reply != null) write.leave();
        return new Object[] {to, 0, gone};
    }

    void speak() {
        on.allow(android.Manifest.permission.RECORD_AUDIO, write::speak, "Allow microphone access to send voice messages.");
    }

    /** The one after this one, if it is spoken as well and right behind it. Whoever listens to several doesn't have to tap each of them. */
    private void playOn(String id) {
        Note x = byId.get(id);
        int i = x == null ? -1 : notes.indexOf(x) + 1;
        if (i < 1 || i >= notes.size() || on.front() != this) return;
        Note y = notes.get(i);
        if (y.is("voice") && y.mine == x.mine && y.e.optBoolean("whole")) Voice.press(on, n, y.id, -1, () -> {
            Line l = roll.line(y.key);
            if (l != null && l.body != null) l.body.invalidate();
        });
    }

    void spoken(byte[] sound, long ms, byte[] waves) {
        Object[] h = how();
        on.act(() -> Core.run("voice", n, sound, ms, waves, h[0], h[1], h[2]), r -> { });
        roll.toEnd(true);
    }

    // -- the way from the field into the conversation

    private boolean flying(String key) {
        for (Flight f : flights) if (f.key.equals(key)) return true;
        return false;
    }

    private void fly(String key, RectF from, StaticLayout words, int effect) {
        if (!Look.moves()) {
            if (effect > 0) all.post(() -> play(key, effect, true));
            return;
        }
        Flight f = new Flight(key, from, words, effect);
        flights.add(f);
        all.addView(f, all.indexOfChild(sky));
    }

    /** A bubble that lifts out of the field. It is drawn over everything until it has landed. */
    private final class Flight extends View {
        final String key;
        private final RectF from, r = new RectF();
        private final StaticLayout words;
        private final int effect;
        private final Spring way = new Spring(0, .0015f, v -> invalidate()), up = new Spring(0, .0015f, v -> invalidate());
        private boolean landed;

        Flight(String key, RectF from, StaticLayout words, int effect) {
            super(on);
            this.key = key;
            this.from = from;
            this.words = words;
            this.effect = effect;
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            boolean bubble = effect > 0 && effect <= Sky.HIDDEN;
            way.like(bubble ? .3f : .4f, 1);
            up.like(bubble ? .32f : .46f, .78f);
            post(() -> {
                way.go(1);
                up.go(1, 0, this::land);
                if (effect > Sky.HIDDEN) postDelayed(() -> play(key, effect, true), 220);
            });
            postDelayed(this::land, 1200);
        }

        private void land() {
            if (landed) return;
            landed = true;
            Line l = roll.line(key);
            if (l != null && l.body != null) l.body.setAlpha(1);
            flights.remove(this);
            // Taking it out while the frame is still made isn't allowed.
            all.post(() -> all.removeView(this));
            if (effect > 0 && effect < Sky.HIDDEN) play(key, effect, true);
        }

        @Override protected void onDraw(android.graphics.Canvas c) {
            Line l = roll.line(key);
            if (landed || l == null || !(l.body instanceof Words w)) return;
            w.setAlpha(0);
            float p = Look.clamp(way.now(), 0, 1), q = up.now();
            // Where it belongs is asked again for each frame, since the list moves as well.
            float x = l.getX() + w.getLeft(), y = l.getY() + w.getTop();
            int[] a = new int[2];
            getLocationInWindow(a);
            float top = from.top - a[1], left = from.left - a[0];
            r.left = left + (x - left) * p;
            r.right = from.right - a[0] + (x + w.getWidth() - from.right + a[0]) * p;
            r.top = top + (y - top) * q;
            r.bottom = r.top + from.height() + (w.getHeight() - from.height()) * p;
            w.draw(c, r, p, ink.main, words, 17 * ink.d, (from.height() - words.getHeight()) / 2);
        }
    }

    // -- effects

    /** The newest one that nobody has seen plays once it is in sight. */
    private void effectsNow() {
        if (!settled || on.front() != this) return;
        Note newest = null;
        for (int i = notes.size() - 1, k = 0; i >= 0 && k < 60; i--, k++) {
            Note x = notes.get(i);
            if (x.mine || x.played || x.effect == 0 || x.effect == Sky.HIDDEN) continue;
            if (newest == null && roll.line(x.key) != null) newest = x;
            on.command("played", n, x.id);
        }
        if (newest == null) return;
        Note x = newest;
        all.post(() -> play(x.key, x.effect, false));
    }

    /** Again, or for the first time. */
    void play(String key, int effect, boolean mine) {
        Line l = roll.line(key);
        if (l == null || l.body == null) return;
        l.body.setAlpha(1);
        switch (effect) {
            case Sky.SLAM -> l.slam(l.mine() ? 9 : -9);
            case Sky.LOUD -> l.loud();
            case Sky.GENTLE -> l.gentle();
            case Sky.HIDDEN -> { }
            default -> sky.go(effect, l);
        }
    }

    void wave(Line from) { roll.wave(from); }

    void played(Note x) { on.command("played", n, x.id); }

    void effects() {
        if (alone()) return;
        String t = write.plain().trim();
        boolean wrote = keys > 0;
        on.number("hints", 0, 3);
        unhint();
        on.dropKeys();
        // Without a message it is kept for the next one.
        boolean later = t.isEmpty() && tray().isEmpty();
        new Effects(on, this, ink, t, tray(), k -> {
            if (later) write.with(k);
            else send(k);
        }, () -> { if ((wrote || later) && !panel.open()) on.showKeys(write.field); });
    }

    // -- what can be done with a message

    void quick(Note x) {
        Look.tick(view);
        boolean is = x.marks[0].equals(Line.MARKS[0]);
        react(x, is ? "" : Line.MARKS[0]);
    }

    void react(Note x, String mark) { on.command("react", n, x.id, mark); }

    void answer(Note x) { write.answer(x); }

    private Lift lift;

    void hold(Line l, Note x) {
        if (l.body == null || lift != null) return;
        Look.thump(l);
        on.hideKeys();
        lift = new Lift(this, ink, l, x, () -> lift = null);
    }

    /** The finger that lifted a message is still down and moves on to what it wants. */
    boolean trail(float x, float y, boolean up) {
        if (lift == null) return false;
        lift.trail(x, y, up);
        return true;
    }

    void change(Note x) {
        if (tray().waits()) {
            passOn();
            write.put("");
            write.leave();
        }
        write.change(x);
    }

    void takeBack(Note x) {
        Sheet s = new Sheet(on, "Unsend this message?");
        Look.add(s.in, Look.text(on, group() ? "It will be deleted for everyone, and they’ll see that a message was unsent. They may have "
            + "already read it."
            : "It will be removed from both phones, with a note that a message was unsent. " + name() + " may have seen it already.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Unsend", () -> {
            s.close();
            on.command("take-back", n, x.id);
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    /** Which phones of a group have it, and since when. */
    void delivered(Note x) {
        on.act(() -> Core.json("delivered", n, x.id), r -> {
            JSONArray all = r.optJSONArray("people");
            if (all == null) return;
            int has = 0;
            for (int i = 0; i < all.length(); i++) if (all.optJSONObject(i).has("at")) has++;
            Sheet s = new Sheet(on, "Delivered to " + has + " of " + all.length());
            LinearLayout k = Look.card(s.in, 14);
            for (int i = 0; i < all.length(); i++) {
                JSONObject m = all.optJSONObject(i), known = m.has("n") ? Person.find(on.state(), m.optInt("n")) : null;
                GroupNew.person(k, known != null ? known : m, m.optString("name"), m.has("at") ? full(on, m.optLong("at")) : "Not yet", null, null);
            }
            TextView t = Look.add(s.in, Look.text(on, "Shows which phones received it, not who read it.", 13.5f, R.color.dim), 12);
            t.setGravity(Gravity.CENTER);
        });
    }

    void history(Note x) {
        Sheet s = new Sheet(on, "Earlier versions");
        JSONArray b = x.e.optJSONArray("before");
        for (int i = 0; b != null && i < b.length(); i++) {
            JSONObject o = b.optJSONObject(i);
            Look.add(s.in, Look.text(on, full(on, o.optLong("at")), 12.5f, R.color.dim), i == 0 ? 12 : 14);
            TextView t = Look.add(s.in, Look.text(on, o.optString("text"), 16.5f, R.color.ink), 2);
            t.setTextIsSelectable(true);
        }
    }

    /** All of a long message, to read and to mark parts of it. */
    void whole(Note x) {
        Sheet s = new Sheet(on, x.mine ? "You" : name());
        Look.add(s.in, Look.text(on, full(on, x.at), 13, R.color.dim), 2);
        TextView t = Look.add(s.in, Look.text(on, x.words, 17, R.color.ink), 12);
        t.setLineSpacing(0, 1.3f);
        t.setTextIsSelectable(true);
    }

    void link(String where) {
        // Nothing is opened before all of the address was shown.
        Sheet s = new Sheet(on, "Open this link?");
        TextView t = Look.add(s.in, Look.text(on, where, 16, R.color.mid), 10);
        t.setTextIsSelectable(true);
        if (!where.contains("@")) Look.add(s.in, Look.text(on,
            "The website will see your IP address when you open it.", 14, R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, where.contains("@") ? "Write an email" : "Open in browser", () -> {
            s.close();
            Line.open(on, Note.address(where));
        }), 16);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Copy", () -> {
            s.close();
            People.copy(on, where);
        }), 8);
    }

    void jump(String id) {
        if (byId.containsKey(id)) {
            roll.toKey(byId.get(id).key, true);
            all.postDelayed(() -> {
                Line l = roll.line(byId.containsKey(id) ? byId.get(id).key : id);
                if (l != null) l.flash();
            }, Look.moves() ? 330 : 0);
        } else if (more && !reading) {
            // Everything from there on comes at once.
            reading = true;
            on.act(() -> {
                try {
                    return read("rows", n, 0, FIRST, id);
                } catch (Core.Problem e) {
                    return null;
                }
            }, g -> {
                reading = false;
                if (g == null) return;
                take(g);
                if (byId.containsKey(id)) jump(id);
                else on.tell("This message isn’t here any more.");
            });
        } else if (!more) on.tell("This message isn’t here any more.");
    }

    void picture(Line l, Photos from, int at) {
        Note x = l.u.notes[Math.min(at, l.u.notes.length - 1)];
        if (!x.e.optBoolean("whole")) {
            fetch(x);
            return;
        }
        java.util.function.Function<String, Viewer.Place> places = id -> {
            // Back to where it is now, if it is in sight.
            for (Line k : roll.lines()) {
                Photos p = k.seen();
                for (int i = 0; p != null && i < k.u.notes.length; i++)
                    if (k.u.notes[i].id.equals(id)) return new Viewer.Place(p.place(i), p, Math.min(i, 3), p.bitmap(Math.min(i, 3)));
            }
            return null;
        };
        if (x.e.optBoolean("video")) {
            new Cinema(on, this, x, from.bitmap(Math.min(at, 3)), places);
            return;
        }
        ArrayList<Note> all = new ArrayList<>();
        for (Note p : notes) if (p.picture() && !p.e.optBoolean("video") && p.e.optBoolean("whole")) all.add(p);
        new Viewer(on, this, all, all.indexOf(x), places);
    }

    void file(Note x) {
        if (!x.e.optBoolean("whole")) fetch(x);
        else save(x);
    }

    void save(Note x) {
        on.pick(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(x.picture() ? type(x.text) : x.is("voice") ? "audio/aac" : "application/octet-stream")
            .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, x.is("voice") ? "voice.aac" : x.text), u ->
            Pictures.save(on, n, x.id, u));
    }

    private static String type(String name) {
        String t = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT));
        return t == null ? "image/jpeg" : t;
    }

    private void fetch(Note x) {
        if (x.mine || x.e.optBoolean("coming")) return;
        Sheet s = new Sheet(on, "Download this?");
        Look.add(s.in, Look.text(on, "Too large to download automatically. If you download it, the server can see that you’re getting "
            + "something from " + name() + ".", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Download", () -> {
            s.close();
            on.command("want", n, x.id);
        }), 16);
    }

    void delete(java.util.Collection<Note> all) {
        Sheet s = new Sheet(on, all.size() == 1 ? alone() ? "Delete this note?" : "Delete for you?" : "Delete " + all.size() + (alone() ? " notes?" : " messages for you?"));
        Look.add(s.in, Look.text(on, alone() ? "This can’t be undone." : (all.size() == 1 ? "This only deletes it from your phone. " : "This only deletes them from your phone. ") + (group() ? "The others keep a copy." : name() + " keeps a copy."), 15, R.color.mid), 8);
        ArrayList<Note> l = new ArrayList<>(all);
        Look.add(s.in, Look.pill(on, Look.FULL, "Delete", () -> {
            s.close();
            choosing(null);
            for (Note x : l) on.command("delete", n, x.id);
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    void forward(java.util.Collection<Note> all) {
        ArrayList<Note> l = new ArrayList<>(all);
        l.sort(Talk::order);
        for (Note x : l) if (!x.is("text") && !x.e.optBoolean("whole")) {
            on.tell("It hasn\'t fully arrived yet.");
            return;
        }
        People.choose(on, l.size() == 1 ? "Forward to" : "Forward " + l.size() + " messages to", p -> {
            choosing(null);
            int to = p.optInt("n");
            on.act(() -> {
                for (Note x : l) Core.run("forward", n, x.id, to);
                return 0;
            }, r -> { if (to != n) on.tell(to == People.SELF ? "Added to your notes." : "Sent to " + People.name(p) + "."); });
        });
    }

    // -- several at once

    boolean selecting() { return chosen != null; }

    boolean chosen(Unit u) { return chosen != null && chosen.containsKey(u.n.id); }

    float selectShift() { return select.now(); }

    private void selected(float v) {
        roll.select(Look.clamp(v, 0, 1.1f));
        if (tools != null) {
            tools.setAlpha(Look.clamp(v, 0, 1));
            if (v == 0 && chosen == null) {
                all.removeView(tools);
                tools = null;
            }
        }
        write.setAlpha(Look.clamp(1 - v, 0, 1));
    }

    void choose(Unit u) {
        Look.tick(view);
        boolean is = chosen.containsKey(u.n.id);
        for (Note x : u.notes) if (is) chosen.remove(x.id);
        else chosen.put(x.id, x);
        roll.redraw();
        tooled();
    }

    /** Begins with one, or ends with null. */
    void choosing(Unit u) {
        if (u == null) {
            if (chosen == null) return;
            chosen = null;
            select.go(0);
            show();
            on.arm();
            return;
        }
        lower();
        chosen = new LinkedHashMap<>();
        for (Note x : u.notes) chosen.put(x.id, x);
        if (tools != null) all.removeView(tools);
        tools = Look.row(on);
        tools.setClickable(true);
        tools.setBackground(new Edge(ink.main, false));
        tools.setPadding(bars.left + dp(6), dp(6), bars.right + dp(6), bars.bottom + dp(5));
        tools.setAlpha(0);
        all.addView(tools, all.indexOfChild(sky), new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        tooled();
        write.setVisibility(View.INVISIBLE);
        select.go(1);
        roll.redraw();
        on.arm();
    }

    private void tooled() {
        tools.removeAllViews();
        int k = chosen.size();
        tools.addView(Look.button(on, R.drawable.i_close, ink.ink, "Cancel", () -> choosing(null)), new LinearLayout.LayoutParams(dp(48), dp(48)));
        TextView t = Look.weight(Look.text(on, k == 0 ? "Select messages" : k + " selected", 16, R.color.ink), 500);
        t.setPadding(dp(6), 0, 0, 0);
        t.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        tools.addView(t, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        boolean words = k > 0;
        // What a photo or a file says is copied, and of those that say nothing there is nothing to copy.
        for (Note x : chosen.values()) words &= x.is("text") || x.is("file");
        words &= chosen.values().stream().anyMatch(x -> !x.words.isEmpty());
        if (words) tools.addView(Look.button(on, R.drawable.i_copy, ink.ink, "Copy", () -> {
            StringBuilder s = new StringBuilder();
            ArrayList<Note> l = new ArrayList<>(chosen.values());
            l.sort(Talk::order);
            for (Note x : l) if (!x.words.isEmpty()) s.append(s.length() == 0 ? "" : "\n").append(x.words);
            People.copy(on, s.toString());
            choosing(null);
            on.tell("Copied");
        }), new LinearLayout.LayoutParams(dp(48), dp(48)));
        boolean goes = k > 0;
        for (Note x : chosen.values()) goes &= x.is("text") || x.is("file") || x.is("voice");
        if (goes) tools.addView(Look.button(on, R.drawable.i_forward, ink.ink, "Forward", () -> forward(chosen.values())),
            new LinearLayout.LayoutParams(dp(48), dp(48)));
        if (k > 0) tools.addView(Look.button(on, R.drawable.i_trash, ink.ink, alone() ? "Delete" : "Delete for me", () -> delete(chosen.values())),
            new LinearLayout.LayoutParams(dp(48), dp(48)));
    }

    @Override Layer layer() {
        if (chosen != null) return () -> choosing(null);
        if (write != null && write.speaking()) return write::quiet;
        if (panel != null && panel.open()) return panel::close;
        if (write != null && write.busy()) return write::leave;
        return null;
    }

    @Override void settled() {
        Voice.after = this::playOn;
        if (settled) return;
        settled = true;
        if (on.front() == this) effectsNow();
    }

    @Override void gone() {
        keepDraft();
        passOn();
        write.quiet();
        Voice.quiet();
        Voice.after = null;
        panel.clear();
        roll.stop();
    }

    // -- what else can be sent

    int keys() { return keys; }

    int timer() { return gone; }

    /** The timer is set. It stands there at once, and the program says the same a moment later. */
    void goneIn(int seconds) {
        gone = seconds;
        on.board.again();
        on.command("gone", n, seconds);
    }

    EditText field() { return write.field; }

    Tray tray() { return write.tray; }

    void turned(boolean open) { if (write != null) write.turned(open); }

    /** The button with the plus: the panel, or back to the keyboard. */
    void more() {
        if (panel.open()) panel.keyboard();
        else panel.open(Panel.PHOTOS);
    }

    /** Somebody taps where they write. */
    void writes() { panel.keyboard(); }

    /** Keyboard and panel go. */
    void lower() {
        on.hideKeys();
        panel.close();
    }

    void poll() {
        lower();
        on.push(new Poll(on, n));
    }

    void files() {
        on.pickAll(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true),
            l -> l.forEach(u -> tray().add(u, true)));
    }

    void camera() {
        boolean wrote = keys > 0;
        on.allow(android.Manifest.permission.CAMERA, () -> {
            on.dropKeys();
            new Camera(on, this::taken, () -> { if (wrote && !panel.open()) on.showKeys(write.field); });
        }, "Allow camera access first.");
    }

    /** From the camera it goes out right away, with what was written there and without what is attached here. If that fails, it is attached. */
    private void taken(byte[] whole, String words, boolean video) {
        Pictures.Shot s = new Pictures.Shot(null, video, false);
        s.taken = whole;
        int effect = write.effect();
        Object[] h = how();
        if (effect > 0) write.leave();
        write.tray.busy(1);
        Pictures.attach(on, n, s, new Runnable() {
            private boolean over;

            @Override public void run() {
                if (over || !s.bad && !s.done()) return;
                over = true;
                if (s.bad) {
                    write.tray.busy(-1);
                    on.tell(s.why);
                    unsent(words);
                    return;
                }
                if (effect > 0 && effect != Sky.HIDDEN) due.put(s.id, effect);
                on.act(() -> {
                    try {
                        return Core.run("send-tray", n, s.id, words, h[0], effect, h[2]);
                    } catch (Core.Problem e) {
                        on.main.post(() -> {
                            due.remove(s.id);
                            write.tray.busy(-1);
                            write.tray.back(new ArrayList<>(java.util.List.of(s)));
                            unsent(words);
                        });
                        throw e;
                    }
                }, r -> {
                    write.tray.sent(s);
                    write.tray.busy(-1);
                    pull();
                    roll.toEnd(true);
                });
            }
        });
    }

    /** Next to the button to send, the first few times that there is something to send. */
    void hint() {
        if (alone()) return;
        int k = on.number("hints", 0);
        if (hint == null || k >= 3 || hint.getVisibility() == View.VISIBLE) return;
        on.number("hints", 0, k + 1);
        hint.setVisibility(View.VISIBLE);
        hint.setAlpha(0);
        hint.animate().alpha(1).setDuration(Look.moves() ? Look.SHORT : 0);
        hint.postDelayed(this::unhint, 4500);
    }

    void unhint() {
        if (hint == null || hint.getVisibility() != View.VISIBLE) return;
        hint.animate().alpha(0).setDuration(Look.moves() ? Look.SHORT : 0).withEndAction(() -> hint.setVisibility(View.GONE));
    }

    static void times(MainActivity on, int n, int gone) {
        Sheet s = new Sheet(on, "Disappearing messages");
        Look.add(s.in, Look.text(on, n == People.SELF ? "New notes are deleted after this time." : "New messages are "
            + "deleted from both phones after this time. The other person can still take a screenshot.", 15, R.color.mid), 6);
        for (int i = 0; i < TIMES.length; i++) {
            int t = TIMES[i];
            s.choice(i == 0 ? "Off" : "After " + TIME_NAMES[i], t == gone, () -> on.command("gone", n, t));
        }
    }

    private void ask() { Prove.ask(on, n, name()); }

    // -- times

    static String when(MainActivity on, long at) {
        if (DateUtils.isToday(at * 1000)) return clock(on, at);
        if (DateUtils.isToday(at * 1000 + DateUtils.DAY_IN_MILLIS)) return "Yesterday";
        long since = System.currentTimeMillis() - at * 1000;
        if (since > 0 && since < 6 * DateUtils.DAY_IN_MILLIS) return DateUtils.formatDateTime(on, at * 1000, DateUtils.FORMAT_SHOW_WEEKDAY);
        return DateUtils.formatDateTime(on, at * 1000, DateUtils.FORMAT_SHOW_DATE | DateUtils.FORMAT_ABBREV_MONTH);
    }

    /** Made once, since that takes longer than everything else about a row. It is made anew when somebody comes back from the settings of the phone. */
    private static java.text.DateFormat hands;

    static synchronized void hands(MainActivity on) { hands = DateFormat.getTimeFormat(on); }

    static synchronized String clock(MainActivity on, long at) {
        if (hands == null) hands(on);
        return hands.format(new Date(at * 1000));
    }

    static String full(MainActivity on, long at) {
        String time = clock(on, at);
        return DateUtils.isToday(at * 1000) ? "Today " + time : when(on, at) + " " + time;
    }
}
