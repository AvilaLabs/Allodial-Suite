package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.HashSet;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The photos, videos and files that go with the next message. They lie over the field, and can be taken out again. The program keeps
 * them with the draft, so they are still here when somebody comes back, and nobody else hears of them before they are sent.
 */
final class Tray extends FrameLayout {
    static final int MOST = 20;
    private final MainActivity on;
    private final int n;
    private final Ink ink;
    private final ArrayList<Pictures.Shot> all = new ArrayList<>();
    /** Those that were sent or taken out. What the program says can be a moment older than that. */
    private final HashSet<String> went = new HashSet<>();
    private final LinearLayout row, in;
    private final HorizontalScrollView side;
    private final TextView size;
    private final Runnable changed;
    private Runnable hears, waits;
    /** So many are written down at the moment that don't belong here. */
    private int busy;
    private boolean original;
    private final Spring open = new Spring(0, .003f, this::opened);

    Tray(MainActivity on, int n, Ink ink, Runnable changed) {
        super(on);
        this.on = on;
        this.n = n;
        this.ink = ink;
        this.changed = changed;
        open.like(.3f, .9f);
        in = Look.column(on);
        row = Look.row(on);
        row.setPadding(Look.dp(on, 14), Look.dp(on, 6), Look.dp(on, 14), 0);
        side = new HorizontalScrollView(on);
        side.setHorizontalScrollBarEnabled(false);
        side.addView(row);
        in.addView(side, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(on, 84)));
        size = Look.weight(Look.text(on, "", 14, R.color.accent), 550);
        size.setGravity(Gravity.CENTER_VERTICAL);
        size.setMinHeight(Look.dp(on, 44));
        size.setSingleLine();
        size.setPadding(Look.dp(on, 18), 0, Look.dp(on, 18), 0);
        size.setAccessibilityDelegate(Look.BUTTON);
        size.setOnClickListener(v -> {
            original = !original;
            for (Pictures.Shot s : all) if (again(s)) {
                went.add(s.id);
                s.original = original;
                Pictures.attach(on, n, s, () -> ready(s));
            }
            says();
        });
        in.addView(size, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        addView(in, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        setVisibility(GONE);
    }

    private void opened(float v) {
        in.measure(MeasureSpec.makeMeasureSpec(Math.max(1, getRootView().getWidth()), MeasureSpec.EXACTLY), 0);
        getLayoutParams().height = Math.round(in.getMeasuredHeight() * Math.max(0, v));
        in.setAlpha(Look.clamp(v * 1.4f - .4f, 0, 1));
        setVisibility(v <= .001f ? GONE : VISIBLE);
        requestLayout();
    }

    void listen(Runnable r) { hears = r; }

    boolean isEmpty() { return all.isEmpty(); }

    /** Its place among those that were chosen, from 1, or 0. */
    int number(Uri u) {
        for (int i = 0; i < all.size(); i++) if (u.equals(all.get(i).from)) return i + 1;
        return 0;
    }

    void turn(Uri u) {
        int i = number(u);
        if (i > 0) out(all.get(i - 1));
        else add(u, false);
    }

    /** As a file it goes the way it is, with its name. */
    void add(Uri u, boolean file) {
        if (number(u) > 0) return;
        String kind = file ? null : on.getContentResolver().getType(u);
        add(new Pictures.Shot(u, kind != null && kind.startsWith("video/"), file));
    }

    void add(Pictures.Shot s) {
        if (all.size() == MOST) {
            on.tell("Up to " + MOST + " at once.");
            return;
        }
        s.original = original && s.photo();
        put(s);
        now();
        Pictures.attach(on, n, s, () -> ready(s));
    }

    private void put(Pictures.Shot s) {
        all.add(s);
        Small v = new Small(s);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, s.file ? 208 : 76), Look.dp(on, 76));
        p.rightMargin = Look.dp(on, 8);
        row.addView(v, p);
        Look.pop(v, .6f);
        side.post(() -> side.smoothScrollTo(row.getWidth(), 0));
    }

    /** More is known about it. */
    private void ready(Pictures.Shot s) {
        int i = all.indexOf(s);
        if (i < 0) {
            Later.look();
            return;
        }
        if (s.bad) {
            waits = null;
            out(s);
            if (!s.why.isEmpty()) on.tell(s.why);
            return;
        }
        ((Small) row.getChildAt(i)).look();
        says();
        if (done()) {
            Runnable r = waits;
            waits = null;
            if (r != null) r.run();
        }
    }

    /** What the program keeps with the draft: it can be from before the app began anew, or from another page of this conversation. */
    void keep(JSONArray l) {
        HashSet<String> there = new HashSet<>();
        for (int i = 0; l != null && i < l.length(); i++) there.add(l.optJSONObject(i).optString("id"));
        boolean other = false;
        for (Pictures.Shot s : new ArrayList<>(all)) {
            if (s.id == null) continue;
            if (there.contains(s.id)) s.seen = true;
            else if (s.seen && s.jobs == 0) {
                drop(s);
                other = true;
            }
        }
        // One that is just being written down doesn't have its number yet.
        boolean waiting = busy > 0 || Later.comes(n);
        for (Pictures.Shot s : all) waiting |= !s.done();
        for (int i = 0; l != null && i < l.length() && !waiting; i++) {
            JSONObject o = l.optJSONObject(i);
            String id = o.optString("id");
            boolean is = went.contains(id) || Later.holds(id);
            for (Pictures.Shot s : all) is |= id.equals(s.id);
            if (is) continue;
            Pictures.Shot s = new Pictures.Shot(null, o.optBoolean("video"), !o.has("x"));
            s.id = id;
            s.seen = true;
            s.name = o.optString("name");
            s.x = o.optInt("x");
            s.y = o.optInt("y");
            s.full = s.small = o.optLong("size");
            put(s);
            if (!s.file) Pictures.load(on, n, id, false, 240, b -> {
                s.look = b;
                ready(s);
            });
            other = true;
        }
        if (other) now();
    }

    void busy(int more) { busy += more; }

    /** It went out by another way. */
    void sent(Pictures.Shot s) { went.add(s.id); }

    private void out(Pictures.Shot s) {
        if (!drop(s)) return;
        s.out = true;
        if (s.id != null) {
            went.add(s.id);
            on.command("detach", n, s.id);
        }
        now();
    }

    private boolean drop(Pictures.Shot s) {
        int i = all.indexOf(s);
        if (i < 0) return false;
        all.remove(i);
        row.removeViewAt(i);
        return true;
    }

    private void now() {
        if (all.isEmpty()) {
            original = false;
            waits = null;
        }
        says();
        open.go(all.isEmpty() ? 0 : 1);
        changed.run();
        if (hears != null) hears.run();
    }

    /** Whether all of it can go out now. */
    boolean done() {
        for (Pictures.Shot s : all) if (!s.done()) return false;
        return true;
    }

    /** Whether it was sent and isn't ready yet. */
    boolean waits() { return waits != null; }

    /** Runs it as soon as everything is ready, unless something goes wrong. Whoever goes away first takes it along, see Later. */
    void when(Runnable r) {
        if (waits == r) return;
        waits = r;
        says();
    }

    /** All of them in the order in which they go out, and the tray is empty again. Photos come first, so they stay together. */
    ArrayList<Pictures.Shot> take() {
        ArrayList<Pictures.Shot> l = order();
        for (Pictures.Shot s : l) went.add(s.id);
        all.clear();
        row.removeAllViews();
        now();
        return l;
    }

    /** It didn't go out, so it is here as before. */
    void back(ArrayList<Pictures.Shot> l) {
        for (Pictures.Shot s : l) {
            went.remove(s.id);
            boolean is = false;
            for (Pictures.Shot o : all) is |= s.id.equals(o.id);
            if (is) continue;
            s.seen = false;
            put(s);
            ((Small) row.getChildAt(row.getChildCount() - 1)).look();
        }
        now();
    }

    private ArrayList<Pictures.Shot> order() {
        ArrayList<Pictures.Shot> l = new ArrayList<>();
        for (boolean file : new boolean[] {false, true}) for (Pictures.Shot s : all) if (s.file == file) l.add(s);
        return l;
    }

    /** The last of them as the messages that they will be, to show what it will look like. */
    ArrayList<JSONObject> notes(String words) throws JSONException {
        ArrayList<JSONObject> l = new ArrayList<>();
        ArrayList<Pictures.Shot> o = order();
        for (int i = o.size() - 1; i >= 0; i--) {
            Pictures.Shot s = o.get(i);
            // Several photos make one picture, and each file stands by itself.
            if (s.id == null || !l.isEmpty() && o.get(o.size() - 1).file) break;
            JSONObject j = new JSONObject().put("kind", "file").put("id", s.id).put("text", s.name).put("size", s.full).put("whole", true)
                .put("words", l.isEmpty() ? words : "");
            if (!s.file) j.put("x", Math.max(1, s.x)).put("y", Math.max(1, s.y)).put("video", s.video);
            l.add(0, j);
        }
        return l;
    }

    /** What is said in the list of conversations. */
    static String named(JSONArray l) {
        int photos = 0, videos = 0, k = l == null ? 0 : l.length();
        for (int i = 0; i < k; i++) {
            JSONObject o = l.optJSONObject(i);
            if (o.optBoolean("video")) videos++;
            else if (o.has("x")) photos++;
        }
        if (k == 0) return "";
        if (k == 1) return photos == 1 ? "Photo" : videos == 1 ? "Video" : l.optJSONObject(0).optString("name");
        return k + (photos == k ? " photos" : videos == k ? " videos" : " files");
    }

    /** Whether it can be made smaller or larger again. What was there before the app began anew stays as it is. */
    private static boolean again(Pictures.Shot s) { return s.photo() && (s.from != null || s.taken != null); }

    private void says() {
        long less = 0, full = 0;
        boolean known = done(), photo = false;
        for (Pictures.Shot s : all) {
            photo |= again(s);
            full += s.full;
            less += s.small;
        }
        if (all.isEmpty()) return;
        // One file says how large it is by itself.
        size.setVisibility(all.size() == 1 && all.get(0).file && waits == null ? GONE : VISIBLE);
        String f = Storage.size(full), l = Storage.size(less);
        size.setText(waits != null ? "Sends when it’s ready" : !known ? "Getting ready" : !photo ? f : original ? "Original size, " + f : "Smaller, " + l);
        size.setClickable(known && photo);
        size.setTextColor(known && photo ? ink.accent : ink.dim);
        size.setContentDescription(!known || !photo ? size.getText() : original ? "Original size, " + f + ". Tap for smaller, " + l : "Smaller, " + l
            + ". Tap for the original size, " + f);
        // Both sizes stand there, so nobody has to try it out.
        if (known && photo) size.append(original ? "  \u00b7  Make smaller, " + l : "  \u00b7  Original size, " + f);
        if (known && photo) {
            android.text.SpannableString s = new android.text.SpannableString(size.getText());
            int at = s.toString().indexOf('\u00b7');
            s.setSpan(new android.text.style.ForegroundColorSpan(ink.dim), 0, at + 1, 0);
            size.setText(s);
        }
        if (open.now() == 1) opened(1);
    }

    private final class Small extends View {
        private final Pictures.Shot s;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final android.text.TextPaint words = Ink.pen(on, 11.5f, -1, 600);
        private final android.text.TextPaint name = Ink.pen(on, 14, ink.ink, 500), dim = Ink.pen(on, 12.5f, ink.dim, 400);
        private Bitmap b;

        Small(Pictures.Shot s) {
            super(on);
            this.s = s;
            setBackground(Look.round(ink.on, Look.dp(on, 14)));
            setClipToOutline(true);
            setAccessibilityDelegate(Look.BUTTON);
            setOnClickListener(v -> out(s));
            look();
        }

        void look() {
            b = s.look;
            setContentDescription((s.file ? (s.name.isEmpty() ? "File" : s.name) + (s.done() ? ", " + Storage.size(s.full) : "") : s.video ? "Video" : "Photo")
                + ". Tap to remove");
            invalidate();
        }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth(), h = getHeight(), d = ink.d;
            if (s.file) {
                p.setColor(ink.main);
                c.drawRoundRect(10 * d, h / 2 - 20 * d, 50 * d, h / 2 + 20 * d, 12 * d, 12 * d, p);
                android.graphics.drawable.Drawable i = Look.icon(on, R.drawable.i_file, ink.ink);
                i.setBounds(Math.round(19 * d), Math.round(h / 2 - 11 * d), Math.round(41 * d), Math.round(h / 2 + 11 * d));
                i.draw(c);
                // The end of a name says what kind it is, so the middle is left out.
                CharSequence t = android.text.TextUtils.ellipsize(s.name, name, w - 60 * d - 28 * d, android.text.TextUtils.TruncateAt.MIDDLE);
                c.drawText(t, 0, t.length(), 60 * d, h / 2 - 3 * d, name);
                c.drawText(s.done() ? Storage.size(s.full) : "Getting ready", 60 * d, h / 2 + 15 * d, dim);
            }
            if (b != null) {
                float f = Math.max(w / b.getWidth(), h / b.getHeight());
                Matrix m = new Matrix();
                m.setScale(f, f);
                m.postTranslate((w - f * b.getWidth()) / 2, (h - f * b.getHeight()) / 2);
                c.drawBitmap(b, m, p);
            }
            if (s.video && s.ms > 0) {
                String t = Voice.time(s.ms);
                p.setColor(0x88000000);
                c.drawRoundRect(5 * d, h - 22 * d, 17 * d + words.measureText(t), h - 5 * d, 9 * d, 9 * d, p);
                c.drawText(t, 11 * d, h - 9.5f * d, words);
            }
            float x = w - 14 * d, y = 14 * d, k = 3.6f * d;
            p.setColor(0xaa000000);
            c.drawCircle(x, y, 9 * d, p);
            p.setColor(-1);
            p.setStrokeWidth(1.7f * d);
            p.setStrokeCap(Paint.Cap.ROUND);
            c.drawLine(x - k, y - k, x + k, y + k, p);
            c.drawLine(x - k, y + k, x + k, y - k, p);
        }
    }
}
