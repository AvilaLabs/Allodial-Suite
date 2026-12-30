package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.text.TextPaint;
import android.view.View;
import org.json.JSONObject;

/** The round picture of a person: a photo, a drawn face, or the first letter. All of them are only on this phone. */
final class Face extends View {
    /** How many faces there are to draw. */
    static final int ALL = 6 * 8 * 4 * 5 * 3;
    private static final int[] BACKS = {0xffcfe0d8, 0xffd9d6ea, 0xffefdcc3, 0xffcfdeed, 0xffecd2d0, 0xffdcdfc4};
    private static final int[] SKINS = {0xfff6dcc4, 0xffe8bd97, 0xffc98f63, 0xff96623d, 0xff6a4329};
    private static final int[] HAIRS = {0xff2b2320, 0xff5b3a26, 0xffa8703a, 0xffd9b56c, 0xff8a8f94, 0xff16413a};
    private static final int INK = 0xff2a2624;

    /** Behind a letter, and the letter itself. */
    private static final int[] TINTS = {0xffd3e6df, 0xffd6e2f0, 0xffe0dcf1, 0xffeedae7, 0xffdde2e8, 0xffe4e7d0, 0xffd0e6ea, 0xfff2dcde},
        LETTERS = {0xff11604f, 0xff28517f, 0xff52468c, 0xff7c3a68, 0xff46525f, 0xff55602a, 0xff1b5e6a, 0xff8a3a44};

    private final Context on;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG), photo = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final TextPaint letter;
    private final Path path = new Path();
    private final RectF r = new RectF();
    private int drawn;
    private String first = "", hash = "";
    private int tint;
    private Bitmap bitmap;
    /** Those of a group whose faces stand for it, or null. */
    private Face[] of;
    /** Says that there is something new to draw, if another face draws this one. */
    Runnable again = this::invalidate;
    /** The sign of the notes to oneself. */
    private android.graphics.drawable.Drawable note;

    Face(Context on) {
        super(on);
        this.on = on;
        letter = Ink.pen(on, 18, on.getColor(R.color.mid), 520);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** A sign in place of a face, as long as nobody may see who it is. */
    void sign(int icon) {
        if (note != null) return;
        note = Look.icon(on, icon, on.getColor(R.color.accent));
        invalidate();
    }

    void set(JSONObject c) {
        if (People.alone(c)) {
            if (note != null) return;
            note = Look.icon(on, R.drawable.i_note, on.getColor(R.color.accent));
            invalidate();
            return;
        }
        if (note != null) invalidate();
        note = null;
        boolean grouped = c.optBoolean("group");
        // A group with a picture shows it in place of its people.
        if (grouped && !c.optString("face").isEmpty()) of = null;
        else if (group(c)) return;
        String name = People.name(c), f = c.optString("face");
        String one = name.substring(0, name.offsetByCodePoints(0, 1)).toUpperCase();
        int d = c.optInt("drawn");
        int t = Math.floorMod(name.hashCode() * 0x9e3779b1 >>> 12, TINTS.length);
        if (one.equals(first) && t == tint && d == drawn && f.equals(hash)) return;
        first = one;
        tint = t;
        drawn = d;
        if (!f.equals(hash)) {
            hash = f;
            bitmap = null;
            photo.setShader(null);
            if (!f.isEmpty()) Pictures.face(on, grouped ? "group-face" : "face", c.optInt("n"), f, b -> {
                if (!f.equals(hash)) return;
                bitmap = b;
                photo.setShader(null);
                again.run();
            });
        }
        invalidate();
    }

    /** A group shows up to three of its people. With fewer than two it has a letter like anybody else. */
    private boolean group(JSONObject c) {
        org.json.JSONArray all = c.optBoolean("group") ? c.optJSONArray("faces") : null;
        if (all == null || all.length() < 2) {
            if (of != null) invalidate();
            of = null;
            return false;
        }
        // What this view showed as one face is gone, so that it is made again if it is asked for.
        first = "";
        if (of == null || of.length != Math.min(3, all.length())) of = new Face[Math.min(3, all.length())];
        MainActivity main = on instanceof MainActivity m ? m : null;
        for (int i = 0; i < of.length; i++) {
            if (of[i] == null) {
                of[i] = new Face(on);
                of[i].again = this::invalidate;
            }
            // An invitation only has their names.
            JSONObject one = all.optJSONObject(i), known = null;
            if (one != null && one.has("n") && main != null) known = Person.find(main.state(), one.optInt("n"));
            if (known == null) {
                known = new JSONObject();
                try {
                    known.put("name", one != null ? one.optString("name") : all.optString(i));
                } catch (org.json.JSONException e) {
                    throw new IllegalStateException(e);
                }
            }
            of[i].set(known);
        }
        invalidate();
        return true;
    }

    /** Where they stand on a square of 1: the middle of each and then how large they are. */
    private static final float[][] TWO = {{.33f, .33f}, {.67f, .67f}, {.32f}}, THREE = {{.29f, .29f}, {.71f, .36f}, {.49f, .71f}, {.28f}};

    private void several(Canvas c, float s) {
        float[][] at = of.length == 2 ? TWO : THREE;
        float r = at[of.length][0] * s, edge = Look.dp(on, 2);
        for (int i = 0; i < of.length; i++) {
            float x = at[i][0] * s, y = at[i][1] * s;
            p.setStyle(Paint.Style.FILL);
            p.setColor(on.getColor(R.color.main));
            c.drawCircle(x, y, r + edge, p);
            int d = Math.round(2 * r);
            of[i].layout(0, 0, d, d);
            c.save();
            c.translate(x - r, y - r);
            of[i].draw(c);
            c.restore();
        }
    }

    /** A picture that isn't kept anywhere yet. */
    void show(Bitmap b) {
        of = null;
        hash = "shown";
        bitmap = b;
        photo.setShader(null);
        invalidate();
    }

    /** The color of a name, where several write. It is that of the letter. */
    static int color(Context c, String name) {
        int t = Math.floorMod(name.hashCode() * 0x9e3779b1 >>> 12, TINTS.length);
        return Look.light(c) ? LETTERS[t] : TINTS[t];
    }

    void draw(int which) {
        of = null;
        drawn = which;
        hash = "";
        bitmap = null;
        invalidate();
    }

    @Override protected void onDraw(Canvas c) {
        float s = Math.min(getWidth(), getHeight());
        c.save();
        c.translate((getWidth() - s) / 2f, (getHeight() - s) / 2f);
        if (note != null) {
            p.setStyle(Paint.Style.FILL);
            p.setColor(Look.mix(on.getColor(R.color.main), on.getColor(R.color.accent), .16f));
            c.drawCircle(s / 2, s / 2, s / 2, p);
            int in = Math.round(s * .22f), out = Math.round(s) - in;
            note.setBounds(in, in, out, out);
            note.draw(c);
        } else if (of != null) {
            several(c, s);
        } else if (bitmap != null) {
            if (photo.getShader() == null) {
                BitmapShader b = new BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
                Matrix m = new Matrix();
                float f = s / Math.min(bitmap.getWidth(), bitmap.getHeight());
                m.setScale(f, f);
                m.postTranslate((s - bitmap.getWidth() * f) / 2, (s - bitmap.getHeight() * f) / 2);
                b.setLocalMatrix(m);
                photo.setShader(b);
            }
            c.drawCircle(s / 2, s / 2, s / 2, photo);
        } else if (drawn > 0) {
            c.scale(s / 100, s / 100);
            face(c, drawn - 1);
        } else {
            p.setStyle(Paint.Style.FILL);
            boolean light = Look.light(on);
            p.setColor(light ? TINTS[tint] : Look.mix(0xff1c1c1c, LETTERS[tint], .62f));
            c.drawCircle(s / 2, s / 2, s / 2, p);
            letter.setColor(light ? LETTERS[tint] : TINTS[tint]);
            letter.setTextSize(s * .4f);
            c.drawText(first, s / 2 - letter.measureText(first) / 2, s / 2 - (letter.ascent() + letter.descent()) / 2, letter);
        }
        c.restore();
    }

    @Override protected void onSizeChanged(int w, int h, int a, int b) { photo.setShader(null); }

    private void oval(Canvas c, float x, float y, float a, float b) {
        r.set(x - a, y - b, x + a, y + b);
        c.drawOval(r, p);
    }

    /** On a square of 100. The number says which back, hair, eyes, mouth and what else. */
    private void face(Canvas c, int n) {
        int back = n % 6, hair = n / 6 % 8, eyes = n / 48 % 4, mouth = n / 192 % 5, more = n / 960 % 3;
        // Not every color goes with every other one, so they are mixed by the whole number.
        int mix = Math.floorMod(n * 0x9e3779b1 >>> 8, 1 << 20), skin = SKINS[mix % 5], dark = HAIRS[mix / 5 % 6];
        if (mix % 5 > 2 && mix / 5 % 6 > 1 && mix / 5 % 6 < 4) dark = HAIRS[0];
        path.rewind();
        path.addCircle(50, 50, 50, Path.Direction.CW);
        c.clipPath(path);
        c.drawColor(BACKS[back]);
        p.setStyle(Paint.Style.FILL);
        p.setColor(dark);
        if (hair == 3) oval(c, 50, 56, 31, 36);
        if (hair == 5) {
            oval(c, 24, 60, 11, 15);
            oval(c, 76, 60, 11, 15);
        }
        if (hair == 6) c.drawCircle(50, 15, 11, p);
        // shoulders, neck, ears and head
        p.setColor(Look.mix(BACKS[(back + 2 + mix % 3) % 6], INK, .45f));
        oval(c, 50, 108, 36, 27);
        p.setColor(Look.mix(skin, INK, .13f));
        r.set(41, 64, 59, 88);
        c.drawRoundRect(r, 9, 9, p);
        p.setColor(skin);
        c.drawCircle(27, 53, 5, p);
        c.drawCircle(73, 53, 5, p);
        r.set(27, 24, 73, 77);
        c.drawRoundRect(r, 23, 25, p);
        // hair in front
        p.setColor(dark);
        path.rewind();
        switch (hair) {
            case 0 -> { // short, to one side
                path.moveTo(26, 47);
                path.cubicTo(22, 18, 48, 12, 60, 18);
                path.cubicTo(76, 20, 77, 36, 74, 47);
                path.cubicTo(71, 40, 69, 36, 66, 33);
                path.cubicTo(54, 38, 38, 36, 33, 33);
                path.cubicTo(29, 37, 28, 42, 26, 47);
            }
            case 1 -> { // curls
                for (int i = 0; i < 6; i++) {
                    double a = Math.PI * (1.04 + i * .184);
                    c.drawCircle(50 + 22 * (float) Math.cos(a), 40 + 19 * (float) Math.sin(a), 9.5f, p);
                }
            }
            case 2 -> { // nearly none
                p.setColor(Look.mix(skin, dark, .35f));
                path.moveTo(27, 44);
                path.cubicTo(26, 20, 74, 20, 73, 44);
                path.cubicTo(68, 30, 32, 30, 27, 44);
            }
            case 3, 5 -> { // parted in the middle
                path.moveTo(25, 55);
                path.cubicTo(19, 14, 81, 14, 75, 55);
                path.cubicTo(73, 40, 62, 34, 50, 25);
                path.cubicTo(38, 34, 27, 40, 25, 55);
            }
            case 4 -> { // a fringe
                path.moveTo(25, 52);
                path.cubicTo(19, 14, 81, 14, 75, 52);
                path.cubicTo(74, 46, 73, 42, 71, 40);
                path.cubicTo(58, 43, 42, 43, 29, 40);
                path.cubicTo(27, 42, 26, 46, 25, 52);
            }
            case 6 -> { // pulled back
                path.moveTo(26, 46);
                path.cubicTo(24, 16, 76, 16, 74, 46);
                path.cubicTo(66, 27, 34, 27, 26, 46);
            }
            default -> { // a cap
                p.setColor(Look.mix(BACKS[(back + 3) % 6], INK, .35f));
                path.moveTo(25, 41);
                path.cubicTo(24, 12, 76, 12, 75, 41);
                path.lineTo(88, 43);
                path.cubicTo(90, 47, 87, 48, 84, 47);
                path.cubicTo(60, 40, 40, 40, 25, 41);
            }
        }
        c.drawPath(path, p);
        // eyes
        p.setColor(INK);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(2.4f);
        for (int s = -1; s < 2; s += 2) {
            float x = 50 + s * 10.5f, y = 52;
            p.setStyle(eyes == 1 ? Paint.Style.STROKE : Paint.Style.FILL);
            switch (eyes) {
                case 0 -> c.drawCircle(x, y, 2.7f, p);
                case 1 -> {
                    r.set(x - 4, y - 2, x + 4, y + 5);
                    c.drawArc(r, 200, 140, false, p);
                }
                case 2 -> oval(c, x, y, 2.4f, 3.7f);
                default -> {
                    c.drawCircle(x, y, 2.7f, p);
                    p.setStyle(Paint.Style.STROKE);
                    r.set(x - 5.5f, y - 10, x + 5.5f, y - 3);
                    c.drawArc(r, 215, 110, false, p);
                }
            }
        }
        p.setStyle(Paint.Style.STROKE);
        p.setColor(Look.mix(skin, INK, .32f));
        r.set(47, 54, 53, 60);
        c.drawArc(r, 20, 140, false, p);
        p.setColor(INK);
        switch (mouth) {
            case 0 -> {
                r.set(42, 56, 58, 69);
                c.drawArc(r, 25, 130, false, p);
            }
            case 1 -> {
                p.setStyle(Paint.Style.FILL);
                r.set(41, 57, 59, 72);
                c.drawArc(r, 0, 180, true, p);
                p.setColor(-1);
                r.set(43, 64.4f, 57, 67);
                c.drawRoundRect(r, 1.2f, 1.2f, p);
            }
            case 2 -> c.drawLine(45, 67, 55, 67, p);
            case 3 -> {
                r.set(44, 58, 61, 69);
                c.drawArc(r, 10, 105, false, p);
            }
            default -> {
                p.setStyle(Paint.Style.FILL);
                c.drawCircle(50, 67.5f, 2.9f, p);
            }
        }
        p.setStyle(Paint.Style.STROKE);
        if (more == 1) { // glasses
            p.setColor(INK);
            p.setStrokeWidth(2);
            c.drawCircle(39.5f, 52, 7.6f, p);
            c.drawCircle(60.5f, 52, 7.6f, p);
            c.drawLine(47.2f, 51, 52.8f, 51, p);
        } else if (more == 2) { // red cheeks
            p.setStyle(Paint.Style.FILL);
            p.setColor(0x40d8685a);
            c.drawCircle(35.5f, 60, 4.4f, p);
            c.drawCircle(64.5f, 60, 4.4f, p);
        }
    }
}
