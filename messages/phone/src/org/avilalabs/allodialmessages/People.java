package org.avilalabs.allodialmessages;

import android.content.ClipData;
import android.content.ClipboardManager;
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
import android.view.animation.OvershootInterpolator;
import android.widget.CheckBox;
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
    private LinearLayout list, empty;
    private Pins pins;
    private TextView line, moves;
    private String shown = "";
    private final Map<Integer, Row> rows = new HashMap<>();
    /** The one whose buttons are open at the side. */
    private Row pulled;

    People(MainActivity on) { super(on); }

    @Override View make() {
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22), less = Look.dp(on, 10);
        c.setPadding(0, Look.dp(on, 10), 0, side);
        c.setClipChildren(false);
        LinearLayout top = Look.row(on);
        top.setPadding(side, 0, less, 0);
        Look.add(top, Look.title(on, "Messages"), 0, 0, 1);
        int ink = on.getColor(R.color.ink);
        LinearLayout.LayoutParams[] p = new LinearLayout.LayoutParams[3];
        for (int i = 0; i < 3; i++) p[i] = new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48));
        top.addView(Look.button(on, R.drawable.i_search, ink, "Search all messages", () -> on.push(new Find(on, 0))), p[0]);
        top.addView(Look.button(on, R.drawable.i_plus, ink, "Somebody new", this::add), p[1]);
        top.addView(Look.button(on, R.drawable.i_more, ink, "More", this::more), p[2]);
        Look.add(c, top, 0);
        LinearLayout says = Look.column(on);
        says.setPadding(side, 0, side, 0);
        Look.add(says, Look.text(on, "A try-out with words that everybody knows. Write nothing private.", 14, R.color.dim), 2);
        line = Look.add(says, Look.text(on, "", 14, R.color.red), 6);
        moves = Look.pill(on, Look.FULL, "", () -> on.act(() -> Core.json("move"), on::fresh));
        Look.add(says, moves, 14);
        Look.add(c, says, 0);
        pins = Look.add(c, new Pins(), 10);
        list = Look.add(c, Look.column(on), 8);
        list.setPadding(less, 0, less, 0);
        empty = Look.column(on);
        empty.setPadding(side, 0, side, 0);
        say(empty, "There is nobody here yet. Invite somebody, or answer an invitation. If you meet, one phone scans the other, and then "
            + "the other way round.", 10);
        Look.add(empty, Look.pill(on, Look.FULL, "Invite", this::invite), 22);
        Look.add(empty, Look.pill(on, Look.SOFT, "Answer an invitation", this::answer), 10);
        empty.setVisibility(View.GONE);
        Look.add(c, empty, 0);
        return Look.scroll(c);
    }

    private void add() {
        Sheet s = new Sheet(on, null);
        s.line(R.drawable.i_add, "Invite somebody", this::invite);
        s.line(R.drawable.i_check, "Answer an invitation", this::answer);
    }

    @Override void update(JSONObject s) {
        String trouble = s.optString("trouble");
        line.setVisibility(s.optBoolean("online") ? View.GONE : View.VISIBLE);
        boolean soon = trouble.equals("not connected yet");
        line.setTextColor(on.getColor(soon ? R.color.dim : R.color.red));
        line.setText(soon ? "Connecting to the host" : "No connection to the host. " + trouble);
        int m = s.optInt("moves");
        moves.setVisibility(m > 0 ? View.VISIBLE : View.GONE);
        moves.setText(m == 1 ? "Tell one contact about this phone" : "Tell " + m + " contacts about this phone");
        JSONArray all = s.optJSONArray("contacts");
        String now = String.valueOf(all);
        if (all == null || now.equals(shown)) return;
        boolean first = shown.isEmpty();
        shown = now;
        empty.setVisibility(all.length() == 0 ? View.VISIBLE : View.GONE);
        ArrayList<JSONObject> up = new ArrayList<>(), rest = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) (all.optJSONObject(i).optInt("pin") > 0 ? up : rest).add(all.optJSONObject(i));
        up.sort((a, b) -> a.optInt("pin") - b.optInt("pin"));
        rest.sort((a, b) -> Long.compare(b.optLong("at"), a.optLong("at")));
        pins.set(up, first);
        // Those that stay glide to their new place.
        Map<View, Integer> was = new HashMap<>();
        for (int i = 0; i < list.getChildCount(); i++) was.put(list.getChildAt(i), list.getChildAt(i).getTop());
        HashSet<Integer> here = new HashSet<>();
        for (int i = 0; i < rest.size(); i++) {
            JSONObject p = rest.get(i);
            int n = p.optInt("n");
            here.add(n);
            Row r = rows.computeIfAbsent(n, k -> new Row());
            r.set(p);
            if (list.getChildAt(i) != r) {
                list.removeView(r);
                list.addView(r, i);
            }
        }
        for (Integer n : new ArrayList<>(rows.keySet())) if (!here.contains(n)) list.removeView(rows.remove(n));
        if (first || !Look.moves()) return;
        list.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                list.getViewTreeObserver().removeOnPreDrawListener(this);
                for (int i = 0; i < list.getChildCount(); i++) {
                    View v = list.getChildAt(i);
                    Integer old = was.get(v);
                    if (old == null) Look.rise(v, 10);
                    else if (old != v.getTop()) {
                        v.setTranslationY(old - v.getTop() + v.getTranslationY());
                        v.animate().translationY(0).alpha(1).setDuration(280).setInterpolator(Look.EASE);
                    }
                }
                return true;
            }
        });
    }

    @Override Layer layer() { return pulled == null ? null : () -> pulled.shut(); }

    /** What a row says under the name. */
    private CharSequence under(JSONObject p) {
        String draft = p.optString("draft").trim();
        if (!draft.isEmpty()) {
            SpannableString s = new SpannableString("Draft: " + draft.replace('\n', ' '));
            s.setSpan(new ForegroundColorSpan(on.getColor(R.color.accent)), 0, 6, 0);
            return s;
        }
        boolean fine = p.optString("standing").equals("connected") && !p.optString("last").isEmpty();
        return fine ? p.optString("last").replace('\n', ' ') : standing(p);
    }

    private void menu(JSONObject p) {
        int n = p.optInt("n");
        Sheet s = new Sheet(on, name(p));
        boolean pin = p.optInt("pin") > 0, muted = p.optBoolean("muted"), unread = p.optInt("unread") > 0;
        s.line(R.drawable.i_pin, pin ? "Take it down from the top" : "Keep it at the top", () -> on.command("pin", n, pin ? 0 : 1));
        s.line(muted ? R.drawable.i_bell : R.drawable.i_mute, muted ? "Say when something comes" : "Don't say when something comes",
            () -> on.command("mute", n, muted ? 0 : 1));
        if (p.optString("standing").equals("connected")) s.line(R.drawable.i_check, unread ? "Mark as read" : "Mark as unread",
            () -> on.command(unread ? "looked" : "unread", n));
        s.line(R.drawable.i_smile, "Picture, words to compare, and more", () -> on.push(new Person(on, n)));
        s.line(R.drawable.i_trash, "Remove, with all messages", () -> Person.remove(on, p)).setTextColor(on.getColor(R.color.red));
    }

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
                            v.setScaleX(.5f);
                            v.setScaleY(.5f);
                            v.setAlpha(0);
                            v.animate().scaleX(1).scaleY(1).alpha(1).setDuration(320).setInterpolator(new OvershootInterpolator(1.4f));
                        } else if (old[0] != v.getLeft() || old[1] != v.getTop()) {
                            v.setTranslationX(old[0] - v.getLeft());
                            v.setTranslationY(old[1] - v.getTop());
                            v.animate().translationX(0).translationY(0).setDuration(280).setInterpolator(Look.EASE);
                        }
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
            c.setContentDescription(aloud(p) + ", at the top");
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
        if (k > 0 && was && !s.contentEquals(dot.getText()) && Look.moves()) {
            dot.setScaleX(1.35f);
            dot.setScaleY(1.35f);
            dot.animate().scaleX(1).scaleY(1).setDuration(260).setInterpolator(new OvershootInterpolator(2));
        }
        dot.setText(s);
        dot.setVisibility(k > 0 ? View.VISIBLE : View.GONE);
        boolean muted = p.optBoolean("muted");
        dot.setBackground(Look.round(on.getColor(muted ? R.color.dim : R.color.accent), Look.dp(on, 12)));
        if (muted) dot.setTextColor(on.getColor(R.color.main));
        else dot.setTextColor(on.getColor(R.color.on_accent));
    }

    private String aloud(JSONObject p) {
        int k = p.optInt("unread");
        return name(p) + (k > 0 ? ", " + k + " unread" : "") + (p.optBoolean("muted") ? ", muted" : "") + ", " + under(p)
            + (p.has("at") ? ", " + Talk.when(on, p.optLong("at")) : "");
    }

    /** One of them in the list. Pulled to the side it shows what can be done with it. */
    private final class Row extends FrameLayout {
        private final LinearLayout front = Look.row(on), back = Look.row(on);
        private final Face face = new Face(on);
        private final TextView name, last, time, dot = dot();
        private final ImageView mute = new ImageView(on), pin, bell;
        private final Spring pull = new Spring(0, .4f, this::pulledTo);
        private final int slop = ViewConfiguration.get(on).getScaledTouchSlop(), room = Look.dp(on, 168);
        private JSONObject p = new JSONObject();
        private float downX, downY, from;
        private boolean side;
        private VelocityTracker pace;

        Row() {
            super(on);
            back.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
            pin = tool(R.drawable.i_pin, R.color.accent, R.color.on_accent, "Keep it at the top", () -> on.command("pin", p.optInt("n"), 1));
            bell = tool(R.drawable.i_mute, R.color.on, R.color.ink, "Don't say when something comes",
                () -> on.command("mute", p.optInt("n"), p.optBoolean("muted") ? 0 : 1));
            tool(R.drawable.i_trash, R.color.on, R.color.red, "Remove, with all messages", () -> Person.remove(on, p));
            back.setVisibility(INVISIBLE);
            addView(back, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
            int in = Look.dp(on, 12);
            front.setPadding(in, Look.dp(on, 10), in, Look.dp(on, 10));
            front.addView(face, new LinearLayout.LayoutParams(Look.dp(on, 52), Look.dp(on, 52)));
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
            time = Look.text(on, "", 13, R.color.dim);
            q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            q.leftMargin = in;
            t.addView(time, q);
            c.addView(t);
            last = Look.text(on, "", 15, R.color.dim);
            last.setMaxLines(2);
            last.setEllipsize(TextUtils.TruncateAt.END);
            b.setGravity(Gravity.TOP);
            Look.add(b, last, 1, 0, 1);
            q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, Look.dp(on, 24));
            q.leftMargin = in;
            q.topMargin = Look.dp(on, 3);
            b.addView(dot, q);
            c.addView(b);
            LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
            w.leftMargin = Look.dp(on, 14);
            front.addView(c, w);
            addView(front, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
            pull.like(.32f, .82f);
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
            bell.setImageDrawable(Look.icon(on, muted ? R.drawable.i_bell : R.drawable.i_mute, on.getColor(R.color.ink)));
            bell.setContentDescription(muted ? "Say when something comes" : "Don't say when something comes");
            last.setText(under(p));
            last.setTextColor(on.getColor(unread ? R.color.mid : R.color.dim));
            time.setText(p.has("at") ? Talk.when(on, p.optLong("at")) : "");
            time.setTextColor(on.getColor(unread && !muted ? R.color.accent : R.color.dim));
            count(dot, p);
            front.setContentDescription(aloud(p));
            Look.press(front, Look.round(on.getColor(R.color.main), Look.dp(on, 20)), Look.dp(on, 20), () -> {
                if (pull.now() < -1) shut();
                else {
                    if (pulled != null) pulled.shut();
                    open(on, p);
                }
            });
            front.setOnLongClickListener(v -> {
                menu(p);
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
            back.setVisibility(v < -1 ? VISIBLE : INVISIBLE);
            for (int i = 0; i < back.getChildCount(); i++) {
                float s = Look.clamp((-v - (back.getChildCount() - 1 - i) * room / 3f * .7f) / (room / 3f), 0, 1);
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
            if (m.getActionMasked() != MotionEvent.ACTION_MOVE || Math.abs(dx) < slop || Math.abs(dx) < 1.5f * Math.abs(m.getY() - downY)
                || dx > 0 && from == 0) return false;
            side = true;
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
                case MotionEvent.ACTION_MOVE -> pull.set(v > 0 ? Look.rubber(v, room / 4f) : v < -room ? -room + Look.rubber(v + room, room) : v);
                case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    pace.computeCurrentVelocity(1000);
                    float s = pace.getXVelocity();
                    pace.recycle();
                    side = false;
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

    /** Asks for one of them. */
    static void choose(MainActivity on, String title, Consumer<JSONObject> then) {
        Sheet s = new Sheet(on, title);
        JSONArray all = on.state().optJSONArray("contacts");
        ArrayList<JSONObject> l = new ArrayList<>();
        for (int i = 0; all != null && i < all.length(); i++) if (all.optJSONObject(i).optString("standing").equals("connected")) l.add(all.optJSONObject(i));
        l.sort((a, b) -> Long.compare(b.optLong("at"), a.optLong("at")));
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
                then.accept(p);
            });
            Look.add(s.in, r, l.get(0) == p ? 8 : 0);
        }
    }

    static String standing(JSONObject p) {
        return switch (p.optString("standing")) {
            case "invited" -> "Invited, no answer yet";
            case "answered" -> "Waiting for their phone";
            case "used" -> "Somebody else used this invitation";
            case "expired" -> "The invitation is over";
            case "needs-device" -> "Your device has to sign first";
            case "copied" -> "Somebody else writes with your key";
            default -> p.optBoolean("second") ? "Two people answered your invitation"
                : p.optBoolean("met") ? "You have met" : p.optBoolean("compared") ? "You compared the words" : "Not compared yet";
        };
    }

    static String name(JSONObject p) {
        String n = p.optString("name");
        return n.isEmpty() ? "Somebody" : n;
    }

    static void open(MainActivity on, JSONObject p) {
        String s = p.optString("standing");
        on.push(s.equals("invited") || s.equals("expired") || s.equals("used") ? new Person(on, p.optInt("n"))
            : new Talk(on, p.optInt("n")));
    }

    private void invite() {
        Sheet s = new Sheet(on, "Invite somebody");
        EditText name = Look.add(s.in, Look.field(on, "What you call them", false), 14);
        Look.add(s.in, Look.text(on, "Your device shows this name each time it signs something for them, and they see it then too.", 14,
            R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Make the invitation", () -> on.act(() -> Core.json("invite", name.getText()), r -> {
            s.close();
            on.push(new Person(on, r.optInt("n")));
        })), 16);
    }

    private void answer() {
        Sheet s = new Sheet(on, "Answer an invitation");
        EditText name = Look.add(s.in, Look.field(on, "What you call them", false), 14);
        Look.add(s.in, Look.text(on, "Your device shows this name each time it signs something for them, and they see it then too.", 14,
            R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Scan their code", () -> {
            String n = name.getText().toString().trim();
            if (n.isEmpty()) {
                on.tell("Write what you call them. Your device shows that name.");
                return;
            }
            s.close();
            on.camera(() -> on.push(new Scan(on, "Point it at their phone", t -> accept(t, n))));
        }), 14);
        EditText letters = Look.add(s.in, Look.field(on, "Or paste the letters", true), 18);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Use the letters", () -> on.act(() ->
            Core.json("accept", letters.getText(), name.getText()), r -> {
                s.close();
                on.push(new Person(on, r.optInt("n")));
            })), 10);
    }

    private void accept(String letters, String name) {
        on.act(() -> Core.json("accept", letters, name, 1), r -> on.push(new Person(on, r.optInt("n"))));
    }

    private void more() {
        JSONObject s = on.state();
        Sheet h = new Sheet(on, s.optString("name"));
        int sealed = s.optInt("sealed"), shown = s.optInt("shown");
        if (shown > 0) h.line("Close the old messages", () -> on.command("close-old"));
        else if (sealed > 0) h.line("Open old messages with the device", () -> on.act(() -> Core.json("open-old"), on::fresh));
        Look.add(h.in, Look.text(on, "Set of words " + (s.optInt("person") + 1) + ", " + switch (s.optInt("generation")) {
            case 0 -> "never replaced";
            case 1 -> "replaced once";
            default -> "replaced " + s.optInt("generation") + " times";
        } + ". A new phone will ask for both.", 14, R.color.dim), 6);
        h.line("Address of the host", this::host);
        h.line("What this app doesn't do", () -> on.push(new Limits(on)));
    }

    private void host() {
        Sheet h = new Sheet(on, "Address of the host");
        EditText host = Look.add(h.in, Look.field(on, "Address", true), 14);
        host.setText(on.state().optString("host"));
        CheckBox near = Look.add(h.in, Start.near(on), 12);
        near.setChecked(on.state().optBoolean("near"));
        Look.add(h.in, Look.pill(on, Look.FULL, "Use it", () -> on.act(() ->
            Core.json("host", host.getText(), near.isChecked() ? 1 : 0), r -> h.close())), 16);
    }

    static void copy(MainActivity on, String what) {
        ClipData d = ClipData.newPlainText("", what);
        android.os.PersistableBundle b = new android.os.PersistableBundle();
        b.putBoolean("android.content.extra.IS_SENSITIVE", true);
        d.getDescription().setExtras(b);
        on.getSystemService(ClipboardManager.class).setPrimaryClip(d);
    }

    /** What nobody should have to find out by themselves. */
    static final class Limits extends Page {
        Limits(MainActivity on) { super(on); }

        @Override View make() {
            LinearLayout c = plain("What it doesn't do");
            for (String s : new String[] {
                "It runs only while it is open. When you close it, nothing arrives, and the host sees that you are away.",
                "Somebody who has broken into your phone reads what you read. Only what the device shows is safe from them.",
                "The other person can show your messages to anybody. Those that disappear too, if they take a picture first.",
                "The words behind this try-out are test words. Anybody who knows them can be you.",
                "The host doesn't learn who writes to whom, and it can see your address and when the app is open.",
                "Messages are only on the two phones. If one is lost, its messages are gone, and the words of your device don't bring them back.",
                "Nobody outside the project has reviewed any of this."})
                say(c, s, 14);
            return Look.scroll(c);
        }
    }
}
