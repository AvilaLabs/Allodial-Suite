package org.avilalabs.allodialmessages;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.graphics.Canvas;
import android.graphics.RectF;
import android.text.SpannableString;
import android.text.TextUtils;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.ViewGroup.LayoutParams;
import android.view.ViewTreeObserver;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;

/** Everybody you write with. */
final class People extends Page {
    /** The conversation with oneself. The program knows it by this number. */
    static final int SELF = Integer.MAX_VALUE;
    static final String SELF_NAME = "Note to self";

    private LinearLayout list, empty;
    private Pins pins;
    private TextView version, line, moves;
    /** Asked until somebody has chosen, once there is somebody to hear from. */
    private LinearLayout offer;
    private Reach.Need offered;
    private boolean offers;
    private String shown = "";
    /** By the number of the conversation, or for an invitation by its id. */
    private final Map<String, Row> rows = new HashMap<>();
    /** The one whose buttons are open at the side. */
    private Row pulled;

    People(MainActivity on) { super(on); }

    @Override View make() {
        FrameLayout all = new FrameLayout(on);
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22), less = Look.dp(on, 6);
        c.setPadding(0, Look.dp(on, 64), 0, side);
        c.setClipChildren(false);
        LinearLayout says = Look.column(on);
        says.setPadding(side, 0, side, 0);
        version = Look.add(says, Look.text(on, "", 14, R.color.dim), 0);
        int[] taps = {0};
        version.setOnClickListener(v -> {
            if (++taps[0] % 5 == 0) on.push(new Gauge.Show(on));
        });
        version.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        line = Look.add(says, Look.text(on, "", 14, R.color.mid), 6);
        line.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        line.setVisibility(View.GONE);
        moves = Look.pill(on, Look.FULL, "", () -> on.act(() -> Core.json("move"), on::fresh));
        Look.add(says, moves, 14);
        offer = Look.add(says, Look.column(on), 14);
        Look.add(c, says, 0);
        pins = Look.add(c, new Pins(), 12);
        list = Look.add(c, Look.column(on), 8);
        list.setPadding(less, 0, less, 0);
        list.setClipChildren(false);
        empty = Look.column(on);
        empty.setPadding(side, 0, side, 0);
        empty.setGravity(Gravity.CENTER_HORIZONTAL);
        empty.addView(new Two(on), new LinearLayout.LayoutParams(Look.dp(on, 220), Look.dp(on, 168)));
        ((LinearLayout.LayoutParams) empty.getChildAt(0).getLayoutParams()).topMargin = Look.dp(on, 54);
        TextView t = Look.title(on, "Who do you want to message?");
        t.setTextSize(24);
        t.setGravity(Gravity.CENTER);
        Look.add(empty, t, 26);
        TextView m = say(empty, "Send a friend an invitation. Once they open it in Messages, you can chat.", 10);
        m.setGravity(Gravity.CENTER);
        Look.add(empty, Look.pill(on, Look.FULL, "Invite a friend", () -> Add.far(on)), 26);
        Look.add(empty, Look.pill(on, Look.PLAIN, "Other ways to add someone", () -> on.push(new Add(on))), 6);
        empty.setVisibility(View.GONE);
        Look.add(c, empty, 0);
        android.widget.ScrollView s = Look.scroll(c);
        all.addView(s, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        // The title gets small when the list goes under it.
        FrameLayout top = new FrameLayout(on);
        top.setBackgroundColor(on.getColor(R.color.main));
        top.setClickable(true);
        View edge = new View(on);
        edge.setBackgroundColor(on.getColor(R.color.line));
        edge.setAlpha(0);
        top.addView(edge, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, Math.max(1, Look.dp(on, .7f)), Gravity.BOTTOM));
        TextView title = Look.title(on, "Messages");
        title.setSingleLine();
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL);
        p.leftMargin = side;
        top.addView(title, p);
        LinearLayout r = Look.row(on);
        int ink = on.getColor(R.color.ink), one = Look.dp(on, 48);
        r.addView(Look.button(on, R.drawable.i_search, ink, "Search", () -> on.push(new Find(on, 0))), new LinearLayout.LayoutParams(one, one));
        r.addView(Look.button(on, R.drawable.i_more, ink, "Settings", () -> on.push(new Settings(on))), new LinearLayout.LayoutParams(one, one));
        r.addView(Look.button(on, R.drawable.i_plus, ink, "Add a contact or create a group", this::plus), new LinearLayout.LayoutParams(one, one));
        p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL | Gravity.END);
        p.rightMargin = Look.dp(on, 8);
        top.addView(r, p);
        all.addView(top, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(on, 60)));
        title.setPivotX(0);
        s.setOnScrollChangeListener((v, x, y, oldX, oldY) -> {
            float f = Look.clamp(y / (float) Look.dp(on, 56), 0, 1), k = 1 - .33f * f;
            title.setPivotY(title.getHeight() / 2f);
            title.setScaleX(k);
            title.setScaleY(k);
            edge.setAlpha(Look.clamp(f * 2 - 1, 0, 1));
            if (pulled != null && Math.abs(y - oldY) > 2) pulled.shut();
        });
        return all;
    }

    private void plus() {
        Sheet s = new Sheet(on, null);
        s.line(R.drawable.i_add, "Add someone", () -> on.push(new Add(on)));
        s.line(R.drawable.i_chat, "New group", () -> on.push(new GroupNew(on)));
        s.line(R.drawable.i_link, "Join with a link", () -> on.push(new GroupNew.Join(on)));
    }

    /** Two bubbles that lean towards each other. */
    private static final class Two extends View {
        private final Ink ink;
        private final Spring near = new Spring(0, .003f, v -> invalidate());

        Two(MainActivity on) {
            super(on);
            ink = new Ink(on);
            near.like(.7f, .72f);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            near.set(Look.moves() ? 0 : 1);
            postDelayed(() -> near.go(1), 180);
        }

        @Override protected void onDraw(Canvas c) {
            float v = near.now(), w = getWidth(), h = getHeight(), a = Look.clamp(v * 1.6f, 0, 1), away = (1 - v) * w * .22f;
            c.save();
            c.scale(1.5f, 1.5f, w / 2, h / 2);
            float l = w * .22f, r = w * .78f;
            ink.fill.setColor(ink.on);
            ink.fill.setAlpha(Math.round(255 * a));
            ink.bubble(c, new RectF(l - away, h * .24f, l + w * .4f - away, h * .24f + 40 * ink.d), false, false, false, 1, ink.fill);
            ink.fill.setColor(ink.accent);
            ink.fill.setAlpha(Math.round(255 * a));
            ink.bubble(c, new RectF(r - w * .34f + away, h * .53f, r + away, h * .53f + 40 * ink.d), true, false, false, 1, ink.fill);
            ink.fill.setColor(ink.dim);
            ink.fill.setAlpha(Math.round(200 * a));
            for (int i = 0; i < 3; i++) c.drawCircle(l + w * .2f - away + (i - 1) * 11 * ink.d, h * .24f + 20 * ink.d, 3 * ink.d, ink.fill);
            ink.fill.setAlpha(255);
            ink.stroke.setColor(ink.onAccent);
            ink.stroke.setStrokeWidth(2.6f * ink.d);
            float x = r - w * .17f + away, y = h * .53f + 20 * ink.d, k = Look.clamp(v * 2 - 1, 0, 1);
            c.drawLine(x - 7 * ink.d, y, x - 2 * ink.d, y + 5 * ink.d, ink.stroke);
            if (k > 0) c.drawLine(x - 2 * ink.d, y + 5 * ink.d, x + (-2 + 10 * k) * ink.d, y + (5 - 11 * k) * ink.d, ink.stroke);
            c.restore();
        }
    }

    @Override void update(JSONObject s) {
        // After a start the list is there before the state is.
        if (s.has("own")) version.setText(s.optBoolean("own") ? "Early version, not yet reviewed"
            : "Test version with public keys. Don’t share anything private.");
        // A short gap isn't worth a word. The list would only move for it.
        boolean away = !s.optBoolean("online");
        if (away && offline == 0) {
            offline = android.os.SystemClock.uptimeMillis();
            on.main.postDelayed(this::said, 4100);
        } else if (!away) offline = 0;
        said();
        int m = s.optInt("moves");
        moves.setVisibility(m > 0 ? View.VISIBLE : View.GONE);
        moves.setText(m == 1 ? "Tell 1 contact about your new phone" : "Tell " + m + " contacts about your new phone");
        JSONArray all = s.optJSONArray("contacts");
        boolean others = all != null && all.length() > (Person.find(s, SELF) == null ? 0 : 1);
        offer(others ? Ask.tells(on) : null);
        JSONArray asked = s.optJSONArray("invitations");
        String now = String.valueOf(all) + asked;
        if (all == null || now.equals(shown)) return;
        boolean first = shown.isEmpty();
        shown = now;
        ArrayList<JSONObject> up = new ArrayList<>(), rest = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) {
            JSONObject p = all.optJSONObject(i);
            // The notes to oneself aren't here before the first one was written.
            if (!alone(p) || p.optBoolean("begun") || !draft(p).isEmpty()) (p.optInt("pin") > 0 ? up : rest).add(p);
        }
        for (int i = 0; asked != null && i < asked.length(); i++) rest.add(invitation(asked.optJSONObject(i)));
        empty.setVisibility(up.isEmpty() && rest.isEmpty() ? View.VISIBLE : View.GONE);
        up.sort((a, b) -> a.optInt("pin") - b.optInt("pin"));
        rest.sort((a, b) -> Long.compare(b.optLong("at"), a.optLong("at")));
        pins.set(up, first);
        // Those that stay glide to their new place.
        Map<View, Integer> was = new HashMap<>();
        for (int i = 0; i < list.getChildCount(); i++) was.put(list.getChildAt(i), list.getChildAt(i).getTop());
        HashSet<String> here = new HashSet<>();
        for (int i = 0; i < rest.size(); i++) {
            JSONObject p = rest.get(i);
            String key = p.optString("invite", p.optString("n"));
            here.add(key);
            Row r = rows.computeIfAbsent(key, k -> new Row());
            r.set(p);
            if (list.getChildAt(i) != r) {
                list.removeView(r);
                list.addView(r, i);
            }
        }
        for (String k : new ArrayList<>(rows.keySet())) if (!here.contains(k)) list.removeView(rows.remove(k));
        if (first || !Look.moves()) return;
        list.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                list.getViewTreeObserver().removeOnPreDrawListener(this);
                for (int i = 0; i < list.getChildCount(); i++) {
                    View v = list.getChildAt(i);
                    Integer old = was.get(v);
                    if (old == null) Look.rise(v, 10);
                    else if (old != v.getTop()) Look.glide(v, 0, old - v.getTop());
                }
                return true;
            }
        });
    }

    private long offline;

    private void said() {
        boolean show = offline > 0 && android.os.SystemClock.uptimeMillis() - offline > 4000;
        if (show) line.setText("No connection. Messages will send when you’re back online.");
        line.setVisibility(show ? View.VISIBLE : View.GONE);
    }

    @Override Layer layer() { return pulled == null ? null : () -> pulled.shut(); }

    /** An invitation that has no answer yet stands in the list like a conversation of its own. */
    static JSONObject invitation(JSONObject i) {
        try {
            return new JSONObject().put("n", i.optInt("n")).put("invite", i.optString("id")).put("name", i.optString("title"))
                .put("group", true).put("faces", i.optJSONArray("people")).put("at", i.optLong("at")).put("unread", 1)
                .put("standing", "invitation").put("from", i.optString("from"));
        } catch (org.json.JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** What a row says under the name. */
    private CharSequence under(JSONObject p) {
        if (p.has("invite")) return p.optString("from") + " invites you to this group";
        String draft = draft(p);
        if (!draft.isEmpty()) {
            SpannableString s = new SpannableString("Draft: " + draft.replace('\n', ' '));
            s.setSpan(new ForegroundColorSpan(on.getColor(R.color.accent)), 0, 6, 0);
            return s;
        }
        if (!talking(p)) return standing(p);
        String last = p.optString("last").replace('\n', ' ').trim(), kind = p.optString("last_kind");
        // Of an address, where it leads is enough.
        int at = last.indexOf("https://");
        if (at >= 0) last = last.replaceAll("https://(www\\.)?([^/ ]+)\\S*", "$2");
        if (p.optBoolean("group") && !kind.equals("change")) return said(p.optBoolean("mine") ? "You" : p.optString("writer"), last);
        return p.optBoolean("mine") && kind.equals("text") && !alone(p) ? "You: " + last : last;
    }

    /** In a group, who wrote it stands in front, and stronger than what was written. */
    private CharSequence said(String who, String words) {
        if (who.isEmpty()) return words;
        SpannableString s = new SpannableString(who + ": " + words);
        s.setSpan(new ForegroundColorSpan(on.getColor(R.color.ink)), 0, who.length() + 1, 0);
        s.setSpan(new android.text.style.TypefaceSpan(Look.weight(new TextView(on), 560).getTypeface()), 0, who.length() + 1, 0);
        return s;
    }

    /** What was begun and not sent, in a word or two, or nothing. */
    private static String draft(JSONObject p) {
        String s = p.optString("draft_said", p.optString("draft")).trim();
        return s.isEmpty() ? Tray.named(p.optJSONArray("tray")) : s;
    }

    static boolean alone(JSONObject p) { return p.optInt("n") == SELF; }

    /** What the program says about the notes to oneself before there are any. */
    static JSONObject self() {
        try {
            return new JSONObject().put("n", SELF).put("name", SELF_NAME).put("standing", "self");
        } catch (org.json.JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Begins the notes to oneself, if that isn't done yet. */
    static void self(MainActivity on, Runnable then) { on.act(() -> Core.run("self"), r -> then.run()); }

    private static boolean talking(JSONObject p) {
        String s = p.optString("standing");
        boolean can = alone(p) || s.equals("connected") || p.optBoolean("group") && (s.equals("group") || s.equals("out"));
        return can && !p.optString("last").isEmpty();
    }

    /** A conversation that can be read, and marked as read. */
    private static boolean open(JSONObject p) {
        String s = p.optString("standing");
        return s.equals("connected") || s.equals("group");
    }

    /** The small drawing in front of it, or 0. */
    private static int sign(JSONObject p) {
        if (!talking(p) || !draft(p).isEmpty()) return 0;
        return switch (p.optString("last_kind")) {
            case "picture" -> R.drawable.i_picture;
            case "video" -> R.drawable.i_video;
            case "voice" -> R.drawable.i_mic;
            case "file" -> R.drawable.i_file;
            case "game" -> R.drawable.i_game;
            case "poll" -> R.drawable.i_poll;
            case "ask" -> R.drawable.i_shield;
            default -> 0;
        };
    }

    private void menu(JSONObject p) {
        int n = p.optInt("n");
        Sheet s = new Sheet(on, name(p));
        boolean pin = p.optInt("pin") > 0, muted = p.optBoolean("muted"), unread = p.optInt("unread") > 0;
        if (open(p)) s.line(unread ? R.drawable.i_checks : R.drawable.i_chat, unread ? "Mark as read" : "Mark as unread",
            () -> on.command(unread ? "looked" : "unread", n));
        s.line(R.drawable.i_pin, pin ? "Unpin" : "Pin", () -> on.command("pin", n, pin ? 0 : 1));
        if (!alone(p)) s.line(muted ? R.drawable.i_bell : R.drawable.i_mute, muted ? "Unmute" : "Mute", () -> on.command("mute", n, muted ? 0 : 1));
        if (!p.optBoolean("group")) s.line(R.drawable.i_info, "Details", () -> on.push(new Person(on, n)));
        if (kept(p)) return;
        s.line(R.drawable.i_trash, "Delete", () -> Person.remove(on, p)).setTextColor(on.getColor(R.color.red));
    }

    /** A group that we are in can't be deleted before we have left it. */
    private static boolean kept(JSONObject p) { return p.optBoolean("group") && !p.optString("standing").equals("out"); }

    /** Those at the top, with large faces. */
    private final class Pins extends ViewGroup {
        private final Map<Integer, LinearLayout> have = new HashMap<>();

        Pins() {
            super(on);
            setClipChildren(false);
            setPadding(Look.dp(on, 10), 0, Look.dp(on, 10), 0);
        }

        void set(ArrayList<JSONObject> all, boolean first) {
            HashSet<Integer> here = new HashSet<>();
            Map<View, int[]> was = new HashMap<>();
            for (int i = 0; i < getChildCount(); i++) was.put(getChildAt(i), new int[] {getChildAt(i).getLeft(), getChildAt(i).getTop()});
            for (int i = 0; i < all.size(); i++) {
                JSONObject p = all.get(i);
                int n = p.optInt("n");
                here.add(n);
                LinearLayout v = have.computeIfAbsent(n, k -> cell());
                fill(v, p);
                if (getChildAt(i) != v) {
                    removeView(v);
                    addView(v, i);
                }
            }
            for (Integer n : new ArrayList<>(have.keySet())) if (!here.contains(n)) removeView(have.remove(n));
            setVisibility(all.isEmpty() ? GONE : VISIBLE);
            if (first || !Look.moves()) return;
            getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
                @Override public boolean onPreDraw() {
                    getViewTreeObserver().removeOnPreDrawListener(this);
                    for (int i = 0; i < getChildCount(); i++) {
                        View v = getChildAt(i);
                        int[] old = was.get(v);
                        if (old == null) {
                            Look.pop(v, .5f);
                        } else if (old[0] != v.getLeft() || old[1] != v.getTop()) Look.glide(v, old[0] - v.getLeft(), old[1] - v.getTop());
                    }
                    return true;
                }
            });
        }

        private LinearLayout cell() {
            LinearLayout c = Look.column(on);
            c.setGravity(Gravity.CENTER_HORIZONTAL);
            c.setPadding(Look.dp(on, 6), Look.dp(on, 10), Look.dp(on, 6), Look.dp(on, 8));
            FrameLayout f = new FrameLayout(on);
            f.setClipChildren(false);
            f.addView(new Face(on), new FrameLayout.LayoutParams(Look.dp(on, 78), Look.dp(on, 78)));
            TextView dot = dot();
            FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, Look.dp(on, 24), Gravity.TOP | Gravity.END);
            f.addView(dot, p);
            c.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 78), Look.dp(on, 78)));
            TextView name = Look.weight(Look.text(on, "", 14.5f, R.color.ink), 480), last = Look.text(on, "", 12.5f, R.color.dim);
            for (TextView t : new TextView[] {name, last}) {
                t.setGravity(Gravity.CENTER);
                t.setSingleLine();
                t.setEllipsize(TextUtils.TruncateAt.END);
            }
            Look.add(c, name, 7);
            Look.add(c, last, 0);
            return c;
        }

        private void fill(LinearLayout c, JSONObject p) {
            FrameLayout f = (FrameLayout) c.getChildAt(0);
            ((Face) f.getChildAt(0)).set(p);
            count((TextView) f.getChildAt(1), p);
            ((TextView) c.getChildAt(1)).setText(name(p));
            ((TextView) c.getChildAt(2)).setText(under(p));
            c.setContentDescription(aloud(p) + ", pinned");
            Look.press(c, Look.round(0, Look.dp(on, 24)), Look.dp(on, 24), () -> open(on, p));
            c.setOnLongClickListener(v -> {
                menu(p);
                return true;
            });
        }

        private int wide() { return (getWidth() > 0 ? getWidth() : getMeasuredWidth()) - getPaddingLeft() - getPaddingRight(); }

        private int columns() { return Math.max(3, wide() / Look.dp(on, 150)); }

        @Override protected void onMeasure(int a, int b) {
            int w = MeasureSpec.getSize(a) - getPaddingLeft() - getPaddingRight(), k = Math.max(3, w / Look.dp(on, 150)), h = 0, n = getChildCount();
            for (int i = 0; i < n; i++) {
                getChildAt(i).measure(MeasureSpec.makeMeasureSpec(w / k, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                if (i % k == 0) h += getChildAt(i).getMeasuredHeight();
            }
            setMeasuredDimension(MeasureSpec.getSize(a), h);
        }

        @Override protected void onLayout(boolean x, int l, int t, int r, int b) {
            int k = columns(), w = wide() / k, y = 0, n = getChildCount();
            for (int i = 0; i < n; i++) {
                View v = getChildAt(i);
                // A row that isn't full stands in the middle.
                int in = Math.min(k, n - i / k * k), at = getPaddingLeft() + (wide() - in * w) / 2 + i % k * w;
                v.layout(at, y, at + w, y + v.getMeasuredHeight());
                if (i % k == k - 1) y += v.getMeasuredHeight();
            }
        }
    }

    private TextView dot() {
        TextView dot = Look.weight(Look.text(on, "", 12, R.color.on_accent), 600);
        dot.setGravity(Gravity.CENTER);
        dot.setMinWidth(Look.dp(on, 24));
        dot.setPadding(Look.dp(on, 7), 0, Look.dp(on, 7), 0);
        return dot;
    }

    private void count(TextView dot, JSONObject p) {
        int k = p.optInt("unread");
        boolean was = dot.getVisibility() == View.VISIBLE && dot.length() > 0;
        String s = k > 99 ? "99+" : "" + k;
        if (k > 0 && was && !s.contentEquals(dot.getText())) Look.pop(dot, 1.3f);
        dot.setText(s);
        dot.setVisibility(k > 0 ? View.VISIBLE : View.GONE);
        boolean muted = p.optBoolean("muted");
        dot.setBackground(Look.round(on.getColor(muted ? R.color.dim : R.color.accent), Look.dp(on, 12)));
        if (muted) dot.setTextColor(on.getColor(R.color.main));
        else dot.setTextColor(on.getColor(R.color.on_accent));
    }

    private String aloud(JSONObject p) {
        int k = p.optInt("unread");
        return name(p) + (p.optInt("mentions") > 0 ? ", you were mentioned" : "") + (p.optInt("asking") > 0 ? ", new join request" : "") + (k > 0 ? ", " + k + " unread" : "") + (p.optBoolean("muted") ? ", muted" : "") + ", " + under(p)
            + (p.has("at") ? ", " + Talk.when(on, p.optLong("at")) : "");
    }

    /** One of them in the list. Pulled to the side it shows what can be done with it. */
    private final class Row extends FrameLayout {
        /** What it says aloud is put together when somebody asks for it. */
        private final LinearLayout front = new LinearLayout(on) {
            @Override public CharSequence getContentDescription() { return p == null ? "" : aloud(p); }
        }, back = Look.row(on);
        private final Face face = new Face(on);
        private final TextView name, last, time, dot = dot(), at = dot(), asks = dot();
        private final ImageView mute = new ImageView(on), sign = new ImageView(on), clock = new ImageView(on), read;
        private ImageView bell;
        private final Spring pull = new Spring(0, .4f, this::pulledTo);
        private final int slop = ViewConfiguration.get(on).getScaledTouchSlop(), one = Look.dp(on, 56);
        private JSONObject p = new JSONObject();
        private float downX, downY, from;
        /** How far it can be pulled, for as many buttons as there are behind it. */
        private int room;
        private boolean side, far, kept;
        private VelocityTracker pace;

        Row() {
            super(on);
            read = new ImageView(on);
            read.setScaleType(ImageView.ScaleType.CENTER);
            read.setVisibility(INVISIBLE);
            read.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            LayoutParams rp = new LayoutParams(Look.dp(on, 46), Look.dp(on, 46), Gravity.CENTER_VERTICAL | Gravity.START);
            rp.leftMargin = Look.dp(on, 14);
            addView(read, rp);
            back.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
            back.setVisibility(INVISIBLE);
            addView(back, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
            int in = Look.dp(on, 12);
            front.setGravity(Gravity.CENTER_VERTICAL);
            front.setPadding(Look.dp(on, 16), Look.dp(on, 9), Look.dp(on, 16), Look.dp(on, 9));
            front.setMinimumHeight(Look.dp(on, 74));
            front.addView(face, new LinearLayout.LayoutParams(Look.dp(on, 54), Look.dp(on, 54)));
            LinearLayout c = Look.column(on), t = Look.row(on), b = Look.row(on);
            name = Look.text(on, "", 17, R.color.ink);
            name.setSingleLine();
            name.setEllipsize(TextUtils.TruncateAt.END);
            t.addView(name);
            mute.setImageDrawable(Look.icon(on, R.drawable.i_mute, on.getColor(R.color.dim)));
            LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 15), Look.dp(on, 15));
            q.leftMargin = Look.dp(on, 5);
            t.addView(mute, q);
            t.addView(new View(on), new LinearLayout.LayoutParams(0, 1, 1));
            clock.setImageDrawable(Look.icon(on, R.drawable.i_clock, on.getColor(R.color.dim)));
            q = new LinearLayout.LayoutParams(Look.dp(on, 14), Look.dp(on, 14));
            q.rightMargin = -Look.dp(on, 7);
            q.leftMargin = in;
            t.addView(clock, q);
            time = Look.text(on, "", 13, R.color.dim);
            q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            q.leftMargin = in;
            t.addView(time, q);
            c.addView(t);
            last = Look.text(on, "", 15, R.color.dim);
            last.setSingleLine();
            last.setEllipsize(TextUtils.TruncateAt.END);
            q = new LinearLayout.LayoutParams(Look.dp(on, 17), Look.dp(on, 17));
            q.rightMargin = Look.dp(on, 5);
            b.addView(sign, q);
            Look.add(b, last, 0, 0, 1);
            // As high as their letters, which can be large.
            q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            q.leftMargin = in;
            at.setMinHeight(Look.dp(on, 24));
            at.setText("@");
            b.addView(at, q);
            q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            q.leftMargin = in;
            asks.setMinHeight(Look.dp(on, 24));
            asks.setText("+1");
            b.addView(asks, q);
            q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            q.leftMargin = Look.dp(on, 6);
            dot.setMinHeight(Look.dp(on, 22));
            b.addView(dot, q);
            // As high with a number as without one.
            b.setMinimumHeight(Look.dp(on, 24));
            c.addView(b);
            LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
            w.leftMargin = Look.dp(on, 14);
            front.addView(c, w);
            addView(front, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
            pull.like(.32f, .82f);
        }

        /** What lies behind the row is only made when somebody pulls at it. */
        private void tools() {
            boolean alone = alone(p), kept = kept(p);
            if (back.getChildCount() != 0 && kept != this.kept) {
                back.removeAllViews();
                bell = null;
            }
            if (back.getChildCount() == 0) {
                this.kept = kept;
                room = one * (alone || kept ? 2 : 3);
                tool(R.drawable.i_pin, R.color.accent, R.color.on_accent, "Pin", () -> on.command("pin", p.optInt("n"), 1));
                if (!alone) bell = tool(R.drawable.i_mute, R.color.on, R.color.ink, "Mute", () -> on.command("mute", p.optInt("n"), p.optBoolean("muted") ? 0 : 1));
                if (!kept) tool(R.drawable.i_trash, R.color.on, R.color.red, "Delete", () -> Person.remove(on, p));
                read.setBackground(Look.round(on.getColor(R.color.accent), Look.dp(on, 23)));
            }
            if (alone) return;
            boolean muted = p.optBoolean("muted"), unread = p.optInt("unread") > 0;
            bell.setImageDrawable(Look.icon(on, muted ? R.drawable.i_bell : R.drawable.i_mute, on.getColor(R.color.ink)));
            bell.setContentDescription(muted ? "Unmute" : "Mute");
            read.setImageDrawable(Look.icon(on, unread ? R.drawable.i_checks : R.drawable.i_chat, on.getColor(R.color.on_accent)));
        }

        private ImageView tool(int icon, int color, int ink, String says, Runnable tap) {
            ImageView i = Look.button(on, icon, on.getColor(ink), says, () -> {
                shut();
                tap.run();
            });
            i.setBackground(new android.graphics.drawable.InsetDrawable(Look.round(on.getColor(color), Look.dp(on, 24)), Look.dp(on, 3)));
            LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 52), Look.dp(on, 52));
            back.addView(i, q);
            return i;
        }

        void set(JSONObject p) {
            this.p = p;
            face.set(p);
            boolean unread = p.optInt("unread") > 0, muted = p.optBoolean("muted");
            name.setText(name(p));
            Look.weight(name, unread ? 620 : 480);
            mute.setVisibility(muted ? VISIBLE : GONE);
            if (bell != null) tools();
            last.setText(under(p));
            boolean invited = p.has("invite");
            last.setTextColor(on.getColor(invited ? R.color.accent : unread ? R.color.ink : R.color.dim));
            boolean called = p.optInt("mentions") > 0;
            if (called && at.getVisibility() != VISIBLE) Look.pop(at, .4f);
            at.setVisibility(called ? VISIBLE : GONE);
            at.setBackground(Look.round(on.getColor(R.color.accent), Look.dp(on, 12)));
            int knocks = p.optInt("asking");
            if (knocks > 0 && asks.getVisibility() != VISIBLE) Look.pop(asks, .4f);
            asks.setText("+" + knocks);
            asks.setVisibility(knocks > 0 ? VISIBLE : GONE);
            asks.setBackground(Look.round(on.getColor(R.color.accent), Look.dp(on, 12)));
            int s = sign(p);
            sign.setVisibility(s == 0 ? GONE : VISIBLE);
            if (s != 0) sign.setImageDrawable(Look.icon(on, s, on.getColor(unread ? R.color.ink : R.color.dim)));
            clock.setVisibility(talking(p) && p.optBoolean("mine") && p.optString("last_state").equals("way") ? VISIBLE : GONE);
            time.setText(p.has("at") ? Talk.when(on, p.optLong("at")) : "");
            time.setTextColor(on.getColor(unread && !muted ? R.color.accent : R.color.dim));
            count(dot, p);
            Look.press(front, Look.round(on.getColor(R.color.main), Look.dp(on, 20)), Look.dp(on, 20), () -> {
                if (pull.now() < -1) shut();
                else {
                    if (pulled != null) pulled.shut();
                    open(on, p);
                }
            });
            front.setOnLongClickListener(v -> {
                if (!p.has("invite")) menu(p);
                return true;
            });
        }

        void shut() {
            pull.go(0);
            if (pulled == this) pulled = null;
            on.arm();
        }

        private void pulledTo(float v) {
            front.setTranslationX(v);
            float r = Look.clamp(v / Look.dp(on, 72), 0, 1);
            read.setVisibility(v > 1 ? VISIBLE : INVISIBLE);
            read.setAlpha(r);
            read.setScaleX(.5f + .5f * r + (far && side ? .1f : 0));
            read.setScaleY(.5f + .5f * r + (far && side ? .1f : 0));
            back.setVisibility(v < -1 ? VISIBLE : INVISIBLE);
            for (int i = 0; i < back.getChildCount(); i++) {
                float s = Look.clamp((-v - (back.getChildCount() - 1 - i) * one * .7f) / one, 0, 1);
                back.getChildAt(i).setScaleX(.5f + .5f * s);
                back.getChildAt(i).setScaleY(.5f + .5f * s);
                back.getChildAt(i).setAlpha(s);
            }
        }

        @Override public boolean onInterceptTouchEvent(MotionEvent m) {
            if (m.getActionMasked() == MotionEvent.ACTION_DOWN) {
                downX = m.getX();
                downY = m.getY();
                from = pull.now();
                side = false;
                if (pulled != null && pulled != this) pulled.shut();
            }
            float dx = m.getX() - downX;
            if (p.has("invite") || m.getActionMasked() != MotionEvent.ACTION_MOVE || Math.abs(dx) < slop || Math.abs(dx) < 1.5f * Math.abs(m.getY() - downY)
                || dx > 0 && from == 0 && !open(p)) return false;
            side = true;
            tools();
            downX = m.getX();
            pace = VelocityTracker.obtain();
            getParent().requestDisallowInterceptTouchEvent(true);
            return true;
        }

        @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
            if (!side) return false;
            pace.addMovement(m);
            float v = from + m.getX() - downX;
            switch (m.getActionMasked()) {
                case MotionEvent.ACTION_MOVE -> {
                    boolean marks = from == 0 && v > 0;
                    if (marks && v > Look.dp(on, 78) != far) {
                        far = !far;
                        Look.tick(this);
                    }
                    pull.set(marks ? v < Look.dp(on, 78) ? v : Look.dp(on, 78) + Look.rubber(v - Look.dp(on, 78), room / 2f)
                        : v > 0 ? Look.rubber(v, room / 4f) : v < -room ? -room + Look.rubber(v + room, room) : v);
                }
                case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    pace.computeCurrentVelocity(1000);
                    float s = pace.getXVelocity();
                    pace.recycle();
                    side = false;
                    if (pull.now() > 0) {
                        if (far && m.getActionMasked() == MotionEvent.ACTION_UP) on.command(p.optInt("unread") > 0 ? "looked" : "unread", p.optInt("n"));
                        far = false;
                        pull.go(0, s, null);
                        return true;
                    }
                    boolean open = s < -400 || s < 400 && pull.now() < -room / 2f;
                    pull.go(open ? -room : 0, s, null);
                    pulled = open ? this : pulled == this ? null : pulled;
                    on.arm();
                }
                default -> { }
            }
            return true;
        }
    }

    /** Asks for one of them. The notes to oneself come first, and begin with this if they have to. */
    static void choose(MainActivity on, String title, Consumer<JSONObject> then) {
        Sheet s = new Sheet(on, title);
        JSONArray all = on.state().optJSONArray("contacts");
        ArrayList<JSONObject> l = new ArrayList<>();
        for (int i = 0; all != null && i < all.length(); i++) if (all.optJSONObject(i).optString("standing").equals("connected")) l.add(all.optJSONObject(i));
        l.sort((a, b) -> Long.compare(b.optLong("at"), a.optLong("at")));
        l.add(0, self());
        for (JSONObject p : l) {
            LinearLayout r = Look.row(on);
            r.setPadding(Look.dp(on, 6), Look.dp(on, 7), Look.dp(on, 6), Look.dp(on, 7));
            Face f = new Face(on);
            f.set(p);
            r.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 42), Look.dp(on, 42)));
            TextView t = Look.text(on, name(p), 17, R.color.ink);
            t.setPadding(Look.dp(on, 14), 0, 0, 0);
            r.addView(t);
            r.setContentDescription(name(p));
            r.setAccessibilityDelegate(Look.BUTTON);
            Look.press(r, Look.round(0, Look.dp(on, 18)), Look.dp(on, 18), () -> {
                s.close();
                if (alone(p)) self(on, () -> then.accept(p));
                else then.accept(p);
            });
            Look.add(s.in, r, l.get(0) == p ? 8 : 0);
        }
    }

    static String standing(JSONObject p) {
        return switch (p.optString("standing")) {
            case "invited" -> "Hasn’t joined yet"; // the app can't know whether it was sent
            case "answered" -> "Waiting for their phone";
            case "waiting" -> p.optBoolean("asked") ? "Request sent" : "Waiting for their phone";
            case "out" -> "You’re not in this group";
            case "group" -> "";
            case "used" -> "Someone else used this invitation";
            case "expired" -> "The invitation has expired";
            case "needs-device" -> "Confirm with your key";
            case "copied" -> "Someone else is using your key";
            case "self" -> "Only on this phone";
            default -> p.optBoolean("second") ? "Two people answered your invitation"
                : p.optBoolean("met") ? "Verified in person" : p.optBoolean("compared") ? "Verified by phone" : "Not verified";
        };
    }

    static String name(JSONObject p) {
        String n = p.optString("name");
        return n.isEmpty() ? "Someone" : n;
    }

    static void open(MainActivity on, JSONObject p) {
        String s = p.optString("standing");
        on.push(p.has("invite") ? new GroupNew.Invitation(on, p.optInt("n"), p.optString("invite"))
            : s.equals("invited") || s.equals("expired") || s.equals("used") ? new Person(on, p.optInt("n")) : new Talk(on, p.optInt("n")));
    }

    /** The server, with its code for others and for the piece of paper with the words. */
    static void host(MainActivity on) {
        // The code of ours is in every app already, so there is nothing to keep.
        if (!on.state().optBoolean("guarded") || Server.is(on, on.state().optString("host"))) {
            another(on);
            return;
        }
        on.act(() -> Core.json("host-code").optString("code"), code -> {
            Sheet h = new Sheet(on, "Your server");
            Look.add(h.in, Look.text(on, "Anyone who scans this can use your server. Keep a copy with your key, because you’ll need it if "
                + "you lose this phone.", 15, R.color.mid), 8);
            Person.Code v = new Person.Code(on);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 240), Look.dp(on, 240));
            p.gravity = Gravity.CENTER_HORIZONTAL;
            p.topMargin = Look.dp(on, 18);
            h.in.addView(v, p);
            on.act(() -> Core.run("code", code), v::set);
            Look.add(h.in, Look.pill(on, Look.SOFT, "Copy code", () -> {
                copy(on, code);
                on.tell("Copied");
            }), 18);
            Look.add(h.in, Look.pill(on, Look.PLAIN, "Use another server", () -> {
                h.close();
                another(on);
            }), 6);
        });
    }

    private static void another(MainActivity on) {
        Sheet h = new Sheet(on, "Use another server");
        Look.add(h.in, Look.text(on, "Undelivered messages stay on the old server. Your contacts have to switch too.", 15, R.color.mid), 8);
        EditText host = Look.add(h.in, Look.field(on, "Server code", true), 14);
        var wrong = Look.wrong(h.in, host);
        Look.add(h.in, Look.pill(on, Look.FULL, "Use it", () -> {
            String all = host.getText().toString();
            on.act(() -> Core.json("host", Draft.read(on, all).code), r -> h.close(), wrong);
        }), 14);
        Look.add(h.in, Look.pill(on, Look.SOFT, "Scan the code", () -> {
            h.close();
            on.camera(() -> on.push(new Scan<>(on, "Scan the code", "Scan the server code", t -> Core.json("host", Draft.scanned(t).code), r -> on.tell(
                "Server changed."))));
        }), 8);
    }

    static void copy(MainActivity on, String what) {
        ClipData d = ClipData.newPlainText("", what);
        android.os.PersistableBundle b = new android.os.PersistableBundle();
        b.putBoolean("android.content.extra.IS_SENSITIVE", true);
        d.getDescription().setExtras(b);
        on.getSystemService(ClipboardManager.class).setPrimaryClip(d);
    }

    /** Why, under "You may miss calls", where nothing comes before an "Otherwise". */
    private static String under(Reach.Need n) { return n == Reach.Need.NOTICES ? "You won’t see or hear incoming calls." : Reach.why(n); }

    /** Something stands in the way of calls and messages. At first it asks, and later it says so if something has changed. */
    private void offer(Reach.Need n) {
        offer.setVisibility(n == null ? View.GONE : View.VISIBLE);
        boolean again = Ask.asked(on);
        if (n == null || n == offered && again == offers) return;
        offered = n;
        offers = again;
        offer.removeAllViews();
        Look.line(Look.card(offer, 0), R.drawable.i_bell, again ? "You may miss calls" : "Turn on notifications",
            again ? under(n) : "Android needs your permission first.", Look.small(on, R.drawable.i_next, R.color.dim), () -> Ask.show(on));
    }

    /** What nobody should have to find out by themselves. */
    static final class Limits extends Page {
        Limits(MainActivity on) { super(on); }

        @Override View make() {
            LinearLayout c = plain("Good to know");
            boolean own = on.state().optBoolean("own"), signer = on.state().optBoolean("signer");
            for (String s : new String[] {
                Stay.mode(on) == Stay.OFF
                    ? "You only get messages while the app is open. The server can see when you’re online."
                    : on.state().optBoolean("quiet") ? "You get messages while the app is closed. The server can see when your phone is "
                        + "connected."
                    : "You get messages while the app is closed. The server can see when your phone is connected and when you send "
                        + "something.",
                own && !signer ? "If your phone is hacked, the attacker can read your messages. If you enter your key on it, they can get that too."
                    : "If your phone is hacked, the attacker can read your messages. They can’t get the key on your signing device.",
                "The other person can share your messages or take screenshots, even of disappearing ones.",
                own ? "Anyone who has your key can act as you. The app doesn’t store it."
                    : "This phone uses public test words. Anyone can read what you write.",
                "The server can’t see who you talk to. It can see your IP address and when the app is open.",
                "Messages are stored only on your phones. Your key can’t restore them if you lose yours.",
                "This app hasn’t had an outside review yet."})
                say(c, s, 14);
            return Look.scroll(c);
        }
    }
}
