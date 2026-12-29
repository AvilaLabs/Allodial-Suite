package org.avilalabs.allodialmessages;

import android.text.TextUtils;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** How much each conversation takes, and what of it can go. */
final class Storage extends Page {
    private final int n;
    private LinearLayout c;
    private long version = -1;

    /** Of everybody if `n` is 0. */
    Storage(MainActivity on, int n) {
        super(on);
        this.n = n;
    }

    @Override String tag() { return "storage:" + n; }

    @Override View make() {
        c = plain(n == 0 ? "Storage" : "Photos and files");
        return Look.scroll(c);
    }

    static String size(long b) {
        if (b < 1000) return b + " B";
        if (b < 1_000_000) return Math.round(b / 1000f) + " KB";
        if (b < 1_000_000_000) return String.format(Locale.US, b < 10_000_000 ? "%.1f MB" : "%.0f MB", b / 1e6);
        return String.format(Locale.US, "%.1f GB", b / 1e9);
    }

    @Override void update(JSONObject s) {
        long v = s.optLong("version");
        if (v == version) return;
        version = v;
        on.act(() -> Core.json("storage"), r -> show(s, r.optJSONArray("contacts")));
    }

    private void show(JSONObject s, JSONArray all) {
        if (all == null) return;
        int keep = on.deep() ? 2 : 1;
        while (c.getChildCount() > keep) c.removeViewAt(keep);
        ArrayList<JSONObject> l = new ArrayList<>();
        long sum = 0;
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.optJSONObject(i);
            sum += o.optLong("bytes");
            if (n == 0 ? Person.find(s, o.optInt("n")) != null && o.optInt("messages") > 0 : o.optInt("n") == n) l.add(o);
        }
        l.sort((a, b) -> Long.compare(b.optLong("bytes"), a.optLong("bytes")));
        if (n == 0) people(s, l, sum);
        else if (!l.isEmpty()) files(s, l.get(0));
    }

    private void people(JSONObject s, ArrayList<JSONObject> l, long sum) {
        say(c, l.isEmpty() ? "Nothing is stored yet." : "Messages, photos and files take " + size(sum) + " on this phone.", 10);
        if (l.isEmpty()) return;
        LinearLayout card = Look.card(c, 20);
        long most = Math.max(1, l.get(0).optLong("bytes"));
        for (JSONObject o : l) {
            JSONObject p = Person.find(s, o.optInt("n"));
            LinearLayout r = Look.row(on);
            r.setPadding(Look.dp(on, 14), Look.dp(on, 11), Look.dp(on, 16), Look.dp(on, 11));
            Face f = new Face(on);
            f.set(p);
            r.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 42), Look.dp(on, 42)));
            LinearLayout t = Look.column(on), top = Look.row(on);
            TextView name = Look.text(on, People.name(p), 16.5f, R.color.ink);
            name.setSingleLine();
            name.setEllipsize(TextUtils.TruncateAt.END);
            Look.add(top, name, 0, 0, 1);
            Look.add(top, Look.text(on, size(o.optLong("bytes")), 14.5f, R.color.mid), 0, LayoutParams.WRAP_CONTENT, 0);
            t.addView(top);
            View bar = new View(on);
            bar.setBackground(Look.round(on.getColor(R.color.accent), Look.dp(on, 2)));
            LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, Look.dp(on, 4));
            q.topMargin = Look.dp(on, 7);
            float part = Math.max(.015f, o.optLong("bytes") / (float) most);
            LinearLayout w = Look.row(on);
            w.setBackground(Look.round(on.getColor(R.color.on), Look.dp(on, 2)));
            w.addView(bar, new LinearLayout.LayoutParams(0, Look.dp(on, 4), part));
            w.addView(new View(on), new LinearLayout.LayoutParams(0, 1, 1 - part));
            q.width = LayoutParams.MATCH_PARENT;
            t.addView(w, q);
            int k = o.optInt("messages"), files = o.optInt("files");
            Look.add(t, Look.text(on, k + (k == 1 ? " message" : " messages") + (files == 0 ? "" : ", " + files + (files == 1 ? " file" : " files")), 13.5f,
                R.color.dim), 6);
            LinearLayout.LayoutParams m = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
            m.leftMargin = Look.dp(on, 14);
            r.addView(t, m);
            Look.press(r, Look.round(0, 0), 0, () -> on.push(new Storage(on, o.optInt("n"))));
            r.setAccessibilityDelegate(Look.BUTTON);
            card.addView(r);
        }
    }

    private void files(JSONObject s, JSONObject o) {
        JSONObject p = Person.find(s, n);
        if (p == null) return;
        JSONArray l = o.optJSONArray("largest");
        int k = l == null ? 0 : l.length();
        boolean alone = n == People.SELF;
        say(c, alone ? k == 0 ? "There are no photos or files in your notes." : size(o.optLong("bytes")) + " in your notes, the largest first." : k == 0 ? "You and " + People.name(p) + " haven't sent each other any photos or files." : size(o.optLong("bytes")) + " with " + People.name(p)
            + ", the largest first. Deleting something here removes it from this phone only.", 10);
        if (k == 0) return;
        LinearLayout card = Look.card(c, 20);
        for (int i = 0; i < k; i++) {
            JSONObject f = l.optJSONObject(i);
            String kind = f.optString("kind"), id = f.optString("id");
            boolean seen = kind.equals("picture") || kind.equals("video");
            LinearLayout r = Look.row(on);
            r.setPadding(Look.dp(on, 14), Look.dp(on, 9), Look.dp(on, 6), Look.dp(on, 9));
            Small pic = new Small(on, switch (kind) {
                case "picture" -> R.drawable.i_picture;
                case "video" -> R.drawable.i_video;
                case "voice" -> R.drawable.i_mic;
                default -> R.drawable.i_file;
            });
            if (seen) Pictures.load(on, n, id, kind.equals("picture"), 600, pic::set);
            r.addView(pic, new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            LinearLayout t = Look.column(on);
            String name = switch (kind) {
                case "picture" -> "Photo";
                case "video" -> "Video";
                case "voice" -> "Voice message";
                default -> f.optString("name");
            };
            TextView a = Look.text(on, name, 16, R.color.ink);
            a.setSingleLine();
            a.setEllipsize(TextUtils.TruncateAt.MIDDLE);
            Look.add(t, a, 0);
            Look.add(t, Look.text(on, size(f.optLong("size")) + ", " + (f.optBoolean("mine") && !alone ? "from you, " : "") + Talk.when(on, f.optLong("at")), 13.5f,
                R.color.dim), 1);
            LinearLayout.LayoutParams m = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
            m.leftMargin = Look.dp(on, 14);
            r.addView(t, m);
            Look.press(r, Look.round(0, 0), 0, () -> on.push(new Talk(on, n, id)));
            r.addView(Look.button(on, R.drawable.i_trash, on.getColor(R.color.mid), "Delete " + name, () -> {
                Sheet q = new Sheet(on, alone ? "Delete this note?" : "Delete this from your phone?");
                Look.add(q.in, Look.text(on, alone ? "There is no other copy." : People.name(p) + " keeps a copy.", 15, R.color.mid), 6);
                Look.add(q.in, Look.pill(on, Look.FULL, "Delete", () -> {
                    q.close();
                    on.command("delete", n, id);
                }), 18);
                Look.add(q.in, Look.pill(on, Look.PLAIN, "Cancel", q::close), 4);
            }), new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            card.addView(r);
        }
    }

    /** A picture cut to a small square, or a drawing if there is none. */
    static final class Small extends View {
        private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG | android.graphics.Paint.FILTER_BITMAP_FLAG);
        private final android.graphics.drawable.Drawable icon;
        private android.graphics.Bitmap b;

        Small(MainActivity on, int icon) {
            super(on);
            this.icon = Look.icon(on, icon, on.getColor(R.color.mid));
            setBackground(Look.round(on.getColor(R.color.on), Look.dp(on, 12)));
            setClipToOutline(true);
        }

        void set(android.graphics.Bitmap b) {
            this.b = b;
            invalidate();
        }

        @Override protected void onDraw(android.graphics.Canvas c) {
            float w = getWidth(), h = getHeight();
            if (b == null) {
                int k = Math.round(w * .25f);
                icon.setBounds(k, k, Math.round(w) - k, Math.round(h) - k);
                icon.draw(c);
                return;
            }
            float f = Math.max(w / b.getWidth(), h / b.getHeight()), x = b.getWidth() * f, y = b.getHeight() * f;
            c.drawBitmap(b, null, new android.graphics.RectF((w - x) / 2, (h - y) / 2, (w + x) / 2, (h + y) / 2), p);
        }
    }
}
