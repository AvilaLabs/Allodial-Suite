package org.avilalabs.allodialmessages;

import android.content.ContentValues;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONObject;

/**
 * A photo of both. One asks, both see the same count, each takes a frame of their own camera and sends it, and both see the two on one card. It is
 * only in memory until somebody taps Save.
 */
final class CallPhoto {
    /** The kind, and what its first byte says, as in calls/src/photo.rs. */
    static final int PHOTO = 4;
    private static final int ASK = 1, YES = 2, STOP = 3, SHOWN = 4, COMES = 5;
    private static final int NONE = 0, ASKED = 1, QUESTION = 2, COUNT = 3, WAIT = 4, CARD = 5;
    /** For an answer, and for theirs before the card comes without it. */
    private static final long ANSWER = 20_000, LONGEST = 30_000;
    /** More on a side isn't looked at, and more than this isn't decoded. */
    private static final int REFUSED = 4096, SHOWS = 1600;

    private final CallPage on;
    /** In the middle of the call, over nothing that is needed to hang up. */
    final LinearLayout box;
    private int state = NONE, round;
    private String of = "", who = "";
    private boolean theirsShown, theyFilm;
    private Bitmap mine, theirs;
    /** Whether the frame of this camera has been taken, or none will be. */
    private boolean taken;
    private final Runnable late = () -> end(true);

    CallPhoto(CallPage on) {
        this.on = on;
        box = Look.column(on);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setClickable(true);
        box.setElevation(Look.dp(on, 8));
        int pad = Look.dp(on, 18);
        box.setPadding(pad, pad, pad, pad);
        box.setVisibility(View.GONE);
    }

    // -- what happens

    void call(JSONObject s) {
        who = Calls.short_(s);
        boolean held = s.optBoolean("held") || s.optBoolean("their_held");
        if (state != NONE && (!Calls.is("talking") || !of.equals(s.optString("id")))) reset();
        else if (held && state != NONE && state != CARD) end(false);
        of = s.optString("id");
    }

    void ask() {
        if (state != NONE || !on.answers()) return;
        round = (round + 1) & 255;
        state = ASKED;
        String is = on.theirCamera() ? null : who + "\u2019s camera is off";
        shows("Waiting for " + who, is, "Cancel", this::cancel, null, null);
        box.postDelayed(late, ANSWER);
        say(ASK);
    }

    /** What the other side says about it. */
    void came(byte[] b) {
        if (b.length < 2) return;
        int what = b[0], which = b[1] & 255;
        if (what == ASK) {
            // Of two who ask at once, the one who called goes first.
            if (state == ASKED && !on.caller()) reset();
            else if (state == ASKED) return;
            if (state != NONE || !on.answers()) {
                Calls.small(PHOTO, new byte[] {STOP, b[1]}, sent -> { });
                return;
            }
            round = which;
            state = QUESTION;
            String is = on.filming() ? null : "Your camera is off";
            shows(who + " wants to take a photo", is, "Take photo", this::yes, "Not now", this::cancel);
            box.postDelayed(late, ANSWER);
            box.announceForAccessibility(who + " wants to take a photo");
            return;
        }
        if (which != round || state == NONE) return;
        if (what == STOP) {
            if (state != CARD) end(false);
        } else if (what == YES && state == ASKED && b.length == 4) count((b[2] & 255) << 8 | b[3] & 255);
        else if (what == SHOWN) theirsShown = true;
        else if (what == COMES) fetch();
    }

    /** The page went to the back or into the small window, or the app takes the pictures. Nothing is taken then. */
    void away() {
        if (state == ASKED || state == QUESTION || state == COUNT) cancel();
    }

    private void cancel() {
        if (state != NONE) Calls.small(PHOTO, new byte[] {STOP, (byte) round}, sent -> { });
        reset();
    }

    /** It can't be had. Both are told, unless it is from the other side that it comes. */
    private void end(boolean tells) {
        if (tells) cancel();
        else reset();
        on.tells("Photo canceled");
    }

    void reset() {
        state = NONE;
        box.removeCallbacks(late);
        for (Runnable r : steps) box.removeCallbacks(r);
        theirsShown = taken = false;
        mine = theirs = null;
        box.removeAllViews();
        box.setVisibility(View.GONE);
    }

    private void say(int what) {
        int r = round;
        Calls.small(PHOTO, new byte[] {(byte) what, (byte) r}, sent -> { if (!sent && r == round && state != NONE && state != CARD) end(true); });
    }

    // -- the count

    private final Runnable[] steps = new Runnable[5];
    { java.util.Arrays.fill(steps, (Runnable) () -> { }); }

    private void yes() {
        if (state != QUESTION) return;
        box.removeCallbacks(late);
        state = COUNT;
        int r = round;
        clock(ms -> {
            if (r != round || state != COUNT) return;
            int second = (int) (ms / 1000) + 3;
            Calls.small(PHOTO, new byte[] {YES, (byte) r, (byte) (second >> 8), (byte) second}, sent -> {
                if (r != round || state != COUNT) return;
                if (sent) count(second);
                else end(true);
            });
        });
    }

    private interface Time { void is(long ms); }

    private void clock(Time then) {
        long asked = SystemClock.elapsedRealtime();
        Calls.ask(() -> Core.json("call-clock").optLong("ms"), ms -> then.is(ms + SystemClock.elapsedRealtime() - asked), () -> end(true));
    }

    /** It begins at this second of the call. */
    private void count(int second) {
        box.removeCallbacks(late);
        state = COUNT;
        int r = round;
        shows(null, null, "Cancel", this::cancel, null, null);
        clock(ms -> {
            if (r != round || state != COUNT) return;
            long in = second * 1000L - ms;
            // Not a second of this call.
            if (in < -1000 || in > 5000) {
                end(true);
                return;
            }
            for (int i = 0; i < 3; i++) {
                int n = 3 - i;
                steps[i] = () -> number(n);
                box.postDelayed(steps[i], Math.max(0, in) + i * 1000);
            }
            steps[3] = () -> take(15);
            box.postDelayed(steps[3], Math.max(0, in) + 3000);
        });
    }

    private void number(int n) {
        shows(String.valueOf(n), null, "Cancel", this::cancel, null, null);
        TextView t = (TextView) box.getChildAt(0);
        t.setTextSize(72);
        t.announceForAccessibility(t.getText());
        // Said once it has been on the screen.
        if (n == 1) {
            steps[4] = () -> say(SHOWN);
            box.postDelayed(steps[4], 100);
        }
    }

    private void take(int tries) {
        if (state != COUNT) return;
        if (!theirsShown) {
            // Their count may be a little behind.
            if (tries == 0) end(true);
            else {
                steps[3] = () -> take(tries - 1);
                box.postDelayed(steps[3], 100);
            }
            return;
        }
        state = WAIT;
        theyFilm = on.theirCamera();
        shows("Waiting for " + who, null, "Cancel", this::cancel, null, null);
        int r = round;
        // Then the card comes with what there is, and theirs is put on it if it is still on the way.
        steps[2] = () -> {
            if (r != round || state != WAIT) return;
            theyFilm = false;
            done();
        };
        box.postDelayed(steps[2], LONGEST);
        if (!on.filming()) {
            taken = true;
            done();
            return;
        }
        // A camera that gives no more frames gives no photo either.
        steps[4] = () -> { if (r == round && state == WAIT && !taken) end(true); };
        box.postDelayed(steps[4], 2000);
        on.still(picture -> {
            if (r != round || state != WAIT || taken) return;
            taken = true;
            mine = picture;
            MainActivity.PICTURES.execute(() -> {
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                picture.compress(Bitmap.CompressFormat.JPEG, 88, o);
                byte[] jpeg = o.toByteArray(), clean = Clean.of(jpeg);
                Calls.ask(() -> Core.json("call-photo-send", r, clean == null ? jpeg : clean).optBoolean("sent"),
                    sent -> { if (!sent && r == round && state == WAIT) end(true); }, () -> { });
            });
            done();
        });
    }

    private void fetch() {
        int r = round;
        Calls.ask(() -> Core.run("call-photo-take"), b -> MainActivity.PICTURES.execute(() -> {
            Bitmap picture = decode(b);
            Calls.MAIN.post(() -> {
                if (r != round || state != COUNT && state != WAIT && state != CARD) return;
                if (picture == null) {
                    if (state != CARD) end(false);
                } else {
                    theirs = picture;
                    if (state == CARD) card();
                    else done();
                }
            });
        }), () -> { });
    }

    /** What the other side sent, only if it is a photo of a size that can be shown. */
    private static Bitmap decode(byte[] b) {
        if (!Clean.kind(b).equals("jpg")) return null;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(b, 0, b.length, o);
        if (o.outWidth < 1 || o.outHeight < 1 || o.outWidth > REFUSED || o.outHeight > REFUSED) return null;
        o.inSampleSize = 1;
        while (Math.max(o.outWidth, o.outHeight) / o.inSampleSize > SHOWS) o.inSampleSize *= 2;
        o.inJustDecodeBounds = false;
        try {
            return BitmapFactory.decodeByteArray(b, 0, b.length, o);
        } catch (OutOfMemoryError | IllegalArgumentException e) {
            return null;
        }
    }

    // -- the card

    private void done() {
        if (state != WAIT || !taken || theyFilm && theirs == null) return;
        if (mine == null && theirs == null) {
            end(false);
            return;
        }
        state = CARD;
        box.removeCallbacks(late);
        card();
    }

    private void card() {
        fresh();
        LinearLayout row = Look.row(on);
        row.setGravity(Gravity.CENTER);
        face(row, theirs, who + "\u2019s photo");
        face(row, mine, "Your photo");
        box.addView(row, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        button(Look.FULL, "Save", this::save);
        button(Look.PLAIN, "Discard", this::reset);
        box.setVisibility(View.VISIBLE);
    }

    private void face(LinearLayout row, Bitmap picture, String says) {
        if (picture == null) return;
        ImageView v = new ImageView(on);
        v.setImageBitmap(picture);
        v.setScaleType(ImageView.ScaleType.FIT_CENTER);
        v.setContentDescription(says);
        int w = Math.min(Look.dp(on, 160), (on.getResources().getDisplayMetrics().widthPixels - Look.dp(on, 80)) / 2);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, w * 16 / 9);
        p.leftMargin = p.rightMargin = Look.dp(on, 4);
        row.addView(v, p);
    }

    /** The two next to each other in one picture, which has nothing in it but what is seen. */
    private void save() {
        Bitmap a = theirs, b = mine;
        android.content.Context c = on.getApplicationContext();
        reset();
        MainActivity.PICTURES.execute(() -> {
            boolean good = false;
            Uri u = null;
            try {
                int high = Math.max(a == null ? 0 : a.getHeight(), b == null ? 0 : b.getHeight());
                int left = a == null ? 0 : a.getWidth() * high / a.getHeight(), right = b == null ? 0 : b.getWidth() * high / b.getHeight();
                Bitmap both = Bitmap.createBitmap(left + right, high, Bitmap.Config.ARGB_8888);
                Canvas x = new Canvas(both);
                x.drawColor(Color.BLACK);
                Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
                if (a != null) x.drawBitmap(a, null, new Rect(0, 0, left, high), p);
                if (b != null) x.drawBitmap(b, null, new Rect(left, 0, left + right, high), p);
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, System.currentTimeMillis() + ".jpg");
                v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
                u = c.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                if (u != null) try (OutputStream o = c.getContentResolver().openOutputStream(u)) {
                    good = both.compress(Bitmap.CompressFormat.JPEG, 92, o);
                }
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                if (u != null) c.getContentResolver().delete(u, null, null);
            }
            String s = good ? "Saved to your photos" : "It couldn\u2019t be saved.";
            Calls.MAIN.post(() -> Toast.makeText(c, s, Toast.LENGTH_LONG).show());
        });
    }

    // -- how it looks

    /** The colors are asked for each time, since the phone may have gone dark during the call. */
    private void fresh() {
        box.removeAllViews();
        box.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, 26)));
    }

    private void shows(String words, String more, String first, Runnable a, String second, Runnable b) {
        fresh();
        if (words != null) line(words, 17, R.color.ink);
        if (more != null) line(more, 14, R.color.mid);
        button(second == null ? Look.SOFT : Look.FULL, first, a);
        if (second != null) button(Look.PLAIN, second, b);
        box.setVisibility(View.VISIBLE);
    }

    private void line(String words, float size, int color) {
        TextView t = Look.weight(Look.text(on, words, size, color), 550);
        t.setGravity(Gravity.CENTER);
        box.addView(t, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
    }

    private void button(int kind, String words, Runnable tap) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        p.topMargin = Look.dp(on, 10);
        box.addView(Look.pill(on, kind, words, tap), p);
    }
}
