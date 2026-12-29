package org.avilalabs.allodialmessages;

import android.Manifest;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.LruCache;
import android.util.Size;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.GridView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The newest photos and videos of the phone, to tap. They only stand here if somebody allowed it. */
final class Gallery extends LinearLayout {
    private static final ExecutorService READS = Executors.newFixedThreadPool(2);
    private static final LruCache<Uri, Bitmap> SEEN = new LruCache<>(24 << 20) {
        @Override protected int sizeOf(Uri u, Bitmap b) { return b.getByteCount(); }
    };
    private static final int MOST = 400;

    private record One(Uri at, boolean video, long ms, long when) { }

    private final MainActivity on;
    private final Tray tray;
    private final ArrayList<One> all = new ArrayList<>();
    private GridView grid;
    private final Runnable chosen = this::redraw;

    Gallery(MainActivity on, Tray tray, Runnable picker, Runnable again) {
        super(on);
        this.on = on;
        this.tray = tray;
        setOrientation(VERTICAL);
        if (!may(on)) {
            offer(picker, again);
            return;
        }
        LinearLayout top = Look.row(on);
        top.setPadding(Look.dp(on, 16), 0, Look.dp(on, 4), 0);
        TextView t = Look.weight(Look.text(on, "Newest", 15, R.color.ink), 560);
        t.setAccessibilityHeading(true);
        Look.add(top, t, 0, 0, 1);
        // Android can give the app some of the photos only.
        if (some(on)) top.addView(word("Allow more", () -> ask(on, again)));
        top.addView(word("All photos", picker));
        addView(top, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        grid = new GridView(on);
        int gap = Look.dp(on, 2);
        grid.setNumColumns(Math.max(3, on.getResources().getConfiguration().screenWidthDp / 118));
        grid.setHorizontalSpacing(gap);
        grid.setVerticalSpacing(gap);
        grid.setSelector(new android.graphics.drawable.ColorDrawable(0));
        grid.setVerticalScrollBarEnabled(false);
        grid.setAdapter(new Rows());
        addView(grid, new LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        READS.execute(() -> {
            ArrayList<One> l = read();
            on.main.post(() -> {
                all.addAll(l);
                ((BaseAdapter) grid.getAdapter()).notifyDataSetChanged();
                if (l.isEmpty()) t.setText("No photos yet");
            });
        });
    }

    private TextView word(String words, Runnable tap) {
        TextView t = Look.pill(on, Look.PLAIN, words, tap);
        t.setTextSize(15);
        t.setMinHeight(Look.dp(on, 48));
        t.setTextColor(on.getColor(R.color.accent));
        return t;
    }

    private void offer(Runnable picker, Runnable again) {
        setGravity(Gravity.CENTER);
        int side = Look.dp(on, 28);
        setPadding(side, Look.dp(on, 8), side, Look.dp(on, 8));
        TextView t = Look.text(on, "Allow access once, and your newest photos are right here. Nothing is sent until you choose it.", 15, R.color.mid);
        t.setGravity(Gravity.CENTER);
        Look.add(this, t, 0);
        Look.add(this, Look.pill(on, Look.FULL, "Show my newest photos", () -> ask(on, again)), 16);
        Look.add(this, Look.pill(on, Look.PLAIN, "Choose without access", picker), 4);
    }

    // -- access

    private static String[] names() {
        return Build.VERSION.SDK_INT >= 34 ? new String[] {Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO,
            Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED} : Build.VERSION.SDK_INT >= 33 ? new String[] {Manifest.permission.READ_MEDIA_IMAGES,
            Manifest.permission.READ_MEDIA_VIDEO} : new String[] {Manifest.permission.READ_EXTERNAL_STORAGE};
    }

    static boolean may(MainActivity on) {
        for (String s : names()) if (on.checkSelfPermission(s) == PackageManager.PERMISSION_GRANTED) return true;
        return false;
    }

    private static boolean some(MainActivity on) {
        return Build.VERSION.SDK_INT >= 34 && on.checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED;
    }

    private static void ask(MainActivity on, Runnable then) {
        on.allow(names(), true, then, "You can still choose photos one by one, without access.");
    }

    private ArrayList<One> read() {
        ArrayList<One> l = new ArrayList<>();
        Uri from = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL);
        String kind = MediaStore.Files.FileColumns.MEDIA_TYPE;
        Bundle b = new Bundle();
        b.putString(android.content.ContentResolver.QUERY_ARG_SQL_SELECTION, kind + " in (1, 3)");
        b.putStringArray(android.content.ContentResolver.QUERY_ARG_SORT_COLUMNS, new String[] {MediaStore.MediaColumns.DATE_ADDED});
        b.putInt(android.content.ContentResolver.QUERY_ARG_SORT_DIRECTION, android.content.ContentResolver.QUERY_SORT_DIRECTION_DESCENDING);
        b.putInt(android.content.ContentResolver.QUERY_ARG_LIMIT, MOST);
        try (Cursor c = on.getContentResolver().query(from, new String[] {MediaStore.MediaColumns._ID, kind, MediaStore.MediaColumns.DURATION,
            MediaStore.MediaColumns.DATE_ADDED}, b, null)) {
            while (c != null && c.moveToNext() && l.size() < MOST) {
                boolean video = c.getInt(1) == 3;
                l.add(new One(ContentUris.withAppendedId(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    c.getLong(0)), video, c.getLong(2), c.getLong(3)));
            }
        } catch (RuntimeException e) {
            // Nothing can be read, so it stays empty, and the way to Android's own picker is there.
        }
        return l;
    }

    // -- what is shown

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        tray.listen(chosen);
    }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        tray.listen(null);
    }

    private void redraw() { for (int i = 0; grid != null && i < grid.getChildCount(); i++) ((Cell) grid.getChildAt(i)).look(); }

    private final class Rows extends BaseAdapter {
        @Override public int getCount() { return all.size(); }
        @Override public Object getItem(int i) { return all.get(i); }
        @Override public long getItemId(int i) { return i; }
        @Override public View getView(int i, View old, ViewGroup to) {
            Cell c = old instanceof Cell k ? k : new Cell();
            c.set(all.get(i));
            return c;
        }
    }

    private final class Cell extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final android.text.TextPaint words = Ink.pen(on, 12, -1, 600);
        private final Matrix m = new Matrix();
        private final Spring in = new Spring(0, .003f, v -> invalidate());
        private One one;
        private Bitmap look;
        private int no;

        Cell() {
            super(on);
            in.like(.28f, .7f);
            setLayoutParams(new AbsListView.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
            setAccessibilityDelegate(Look.BUTTON);
            setOnClickListener(v -> {
                Look.tick(this);
                tray.turn(one.at);
            });
        }

        @Override protected void onMeasure(int w, int h) { setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(w)); }

        void set(One o) {
            one = o;
            look = SEEN.get(o.at);
            no = tray.number(o.at);
            in.set(no > 0 ? 1 : 0);
            says();
            invalidate();
            if (look != null) return;
            READS.execute(() -> {
                // It may have scrolled out of sight in the meantime.
                if (one != o) return;
                try {
                    Bitmap b = on.getContentResolver().loadThumbnail(o.at, new Size(300, 300), null);
                    SEEN.put(o.at, b);
                    on.main.post(() -> {
                        if (one != o) return;
                        look = b;
                        invalidate();
                    });
                } catch (java.io.IOException | RuntimeException e) {
                    // A file that is broken or gone stays a gray square.
                }
            });
        }

        private void says() {
            setContentDescription((one.video ? "Video, " + Voice.time(one.ms) + ", " : "Photo, ") + Talk.full(on, one.when) + (no > 0 ? ". Selected" : ""));
            setSelected(no > 0);
        }

        void look() {
            int now = tray.number(one.at);
            if (now == no) return;
            no = now > 0 ? now : no;
            in.go(now > 0 ? 1 : 0, 0, () -> no = now);
            if (now == 0) no = 0;
            says();
            invalidate();
        }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth(), d = getResources().getDisplayMetrics().density, v = in.now(), s = 1 - .12f * v;
            c.drawColor(on.getColor(R.color.on));
            c.save();
            c.scale(s, s, w / 2, w / 2);
            if (look != null) {
                float f = Math.max(w / look.getWidth(), w / look.getHeight());
                m.setScale(f, f);
                m.postTranslate((w - f * look.getWidth()) / 2, (w - f * look.getHeight()) / 2);
                c.clipRect(0, 0, w, w);
                c.drawBitmap(look, m, p);
            }
            c.restore();
            if (one.video) {
                String t = Voice.time(one.ms);
                float x = w - words.measureText(t) - 8 * d;
                p.setColor(0x88000000);
                c.drawRoundRect(x - 6 * d, w - 24 * d, w - 3 * d, w - 5 * d, 9 * d, 9 * d, p);
                words.setColor(-1);
                c.drawText(t, x, w - 10 * d, words);
            }
            float x = w - 16 * d, y = 16 * d;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(1.6f * d);
            p.setColor(0xddffffff);
            p.setShadowLayer(2 * d, 0, 0, 0x55000000);
            c.drawCircle(x, y, 9.5f * d, p);
            p.clearShadowLayer();
            p.setStyle(Paint.Style.FILL);
            if (v < .02f) return;
            p.setColor(on.getColor(R.color.accent));
            c.drawCircle(x, y, 11 * d * v, p);
            if (no == 0) return;
            String t = String.valueOf(no);
            words.setColor(on.getColor(R.color.on_accent));
            c.drawText(t, x - words.measureText(t) / 2, y + 4.3f * d, words);
        }
    }
}
