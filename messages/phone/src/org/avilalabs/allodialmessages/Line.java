package org.avilalabs.allodialmessages;

import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.widget.LinearLayout;
import android.widget.TextView;

/** One row of a conversation, with what belongs to it. Rows are used again for other messages while the list scrolls. */
final class Line extends ViewGroup {
    static final String[] MARKS = {"\u2764\ufe0f", "\ud83d\udc4d", "\ud83d\udc4e", "\ud83d\ude02", "\u203c\ufe0f", "\u2753"};

    final Talk talk;
    final MainActivity on;
    private final Ink ink;
    /** What the list needs to know about where it stands. */
    int index, top;
    float from;
    Unit u;
    /** Only shown as an example. */
    boolean preview;
    /** The message itself. */
    View body;
    private Words words;
    private Photos photos;
    private Both both;
    private Voice.Wave wave;
    private GameCard game;
    private Note card;

    private StaticLayout head, note, late, quote;
    /** In a group: the name over the first of somebody's messages, and their face beside the last. */
    private StaticLayout name;
    private Face who;
    private TextPaint color;
    private float nameY;
    private boolean quoteMine;
    private String said = "", was = "";
    private float quoteY, bodyY, saidY, noteY, lateY;
    private final RectF r = new RectF();
    private final Spring grow = new Spring(1, .002f, this::grown);
    private final Spring press = new Spring(1, .001f, v -> grown(0));
    private final Spring badge = new Spring(1, .003f, v -> invalidate());
    private final Spring change = new Spring(1, .01f, v -> invalidate());
    private final Spring back = new Spring(0, .3f, this::pulled);
    private final Spring flash = new Spring(0, .004f, v -> invalidate());
    private String marks = "";
    private float reveal, select;
    private boolean ticked;
    private Drawable reply, check;

    private final GestureDetector gestures;
    private boolean swallow, taken;
    private float fromX, fromY;

    Line(Talk talk, Ink ink) {
        super(talk.on);
        this.talk = talk;
        this.ink = ink;
        on = talk.on;
        setClipChildren(false);
        setClipToPadding(false);
        setWillNotDraw(false);
        grow.like(.34f, .72f);
        press.like(.24f, 1);
        badge.like(.38f, .52f);
        change.like(.3f, 1);
        back.like(.3f, .8f);
        flash.like(.9f, 1);
        gestures = new GestureDetector(on, new GestureDetector.SimpleOnGestureListener() {
            @Override public void onShowPress(MotionEvent m) {
                if (touches(m) && !talk.selecting()) press.go(.965f);
            }

            @Override public void onLongPress(MotionEvent m) {
                if (!touches(m) || u.n.is("note") || talk.selecting()) return;
                swallow = true;
                press.go(1);
                getParent().requestDisallowInterceptTouchEvent(true);
                talk.hold(Line.this, noteAt(m));
            }

            @Override public boolean onDoubleTap(MotionEvent m) {
                if (taken || !touches(m) || !u.plain() && !low(m.getY()) || talk.selecting() || u.n.opened) return false;
                talk.quick(u.w);
                return true;
            }

            @Override public boolean onSingleTapUp(MotionEvent m) {
                if (!taken) tap(m.getX(), m.getY());
                return true;
            }
        });
    }

    private int dp(float n) { return Math.round(n * ink.d); }

    boolean mine() { return u.n.mine; }

    private int side() { return dp(16); }

    /** Where somebody else's bubble begins. In a group their face stands in front of it. */
    private int in() { return side() + (talk.group() ? dp(36) : 0); }

    private int most() { return Math.min(dp(480), Math.round((getWidth() > 0 ? getWidth() : talk.width()) * .76f) - (talk.group() && !mine() ? dp(30) : 0)); }

    // -- what it shows

    void show(Unit now) {
        Unit old = u;
        boolean same = old != null && old.key.equals(now.key);
        u = now;
        if (!same) {
            for (Spring s : new Spring[] {grow, press, badge, change}) s.set(1);
            back.set(0);
            flash.set(0);
            setAlpha(1);
            marks = "";
            card = null;
        }
        Note n = now.n;
        int w = talk.width(), wide = w - dp(48);
        head = now.head.isEmpty() ? null : centre(now.head, ink.smallMid, wide);
        late = n.e.has("late") ? centre("Arrived late, written " + Talk.full(on, n.e.optLong("late")), ink.small, wide) : null;
        CharSequence line = n.text;
        if (n.e.optBoolean("may_remove")) {
            android.text.SpannableString x = new android.text.SpannableString(n.text + "  Remove");
            x.setSpan(new android.text.style.ForegroundColorSpan(ink.accent), n.text.length(), x.length(), 0);
            x.setSpan(new android.text.style.StyleSpan(android.graphics.Typeface.BOLD), n.text.length(), x.length(), 0);
            line = x;
        }
        note = n.is("note") ? centre(line, ink.small, wide) : null;
        Note to = n.reply.isEmpty() ? null : talk.find(n.reply);
        quote = null;
        if (!n.reply.isEmpty()) {
            String s = to != null ? to.said() : n.e.optString("reply_text");
            quote = Ink.lay((s.isEmpty() ? "This message was deleted" : s).replace('\n', ' '), ink.quote, most() - dp(40), 2);
            quoteMine = to != null ? to.mine : n.e.optBoolean("reply_mine");
        }
        name = null;
        boolean theirs = talk.group() && !n.mine && note == null;
        if (theirs && !now.above && !n.writer.isEmpty()) {
            if (color == null) color = Ink.pen(on, 12.5f, Face.color(on, n.writer), 620);
            color.setColor(Face.color(on, n.writer));
            name = StaticLayout.Builder.obtain(n.writer, 0, n.writer.length(), color, Math.max(1, most())).setMaxLines(1)
                .setEllipsize(android.text.TextUtils.TruncateAt.END).setIncludePad(false).build();
        }
        if (theirs && !now.below) {
            if (who == null) {
                who = new Face(on);
                who.again = this::invalidate;
            }
            who.set(talk.writer(n));
        } else who = null;
        View b = null;
        if (note == null) b = switch (n.kind) {
            case "file" -> n.picture() ? photos(now) : both(now, file());
            case "voice" -> voice();
            case "ask" -> n == card ? body : ask();
            case "game" -> n == card && body.getParent() == this ? body : game();
            case "invite" -> n == card ? body : invite();
            case "offer" -> n == card ? body : offer();
            case "poll" -> n == card && body.getParent() == this ? body : poll();
            default -> words();
        };
        card = n;
        if (b != body || b != null && b.getParent() != this) {
            if (body != null) removeViewInLayout(body);
            body = b;
            if (b != null) {
                if (b.getParent() instanceof Both o) o.empty();
                b.setScaleX(1);
                b.setScaleY(1);
                b.setTranslationX(0);
                b.setAlpha(1);
                addViewInLayout(b, -1, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT), true);
            }
        }
        if (b == words && b != null) words.set(now, most());
        else if (b == wave && b != null) wave.set(now);
        String label = label();
        if (!label.equals(said)) {
            was = same ? said : "";
            said = label;
            if (same) {
                change.set(0);
                change.go(1);
            }
        }
        String m = String.join("|", mark(now).marks);
        if (!m.equals(marks)) {
            boolean more = m.length() > marks.length();
            marks = m;
            if (same && more) {
                badge.set(.2f);
                badge.go(1, 6, null);
            }
        }
        requestLayout();
        invalidate();
    }

    /** The one of several pictures that has a reaction. */
    private static Note mark(Unit u) {
        for (Note n : u.notes) if (n.marked()) return n;
        return u.n;
    }

    private String label() {
        String s = "";
        if (u.w.e.has("before")) s = "Edited";
        if (!u.last) return s;
        // A note goes nowhere, so there is only the time.
        if (talk.alone()) return (s.isEmpty() ? "" : s + ", ") + Talk.clock(on, u.w.at);
        String state = switch (u.state) {
            case Note.WAY -> "Sending";
            case Note.HOST -> "Sent";
            default -> "Delivered";
        };
        // A group says how many of its phones have it.
        int of = u.w.e.optInt("of"), has = u.w.e.optInt("delivered");
        // With nobody it could go to, it is only sent.
        if (of == 0 && u.w.e.has("of") && u.state != Note.WAY) state = "Sent";
        if (of > 0 && u.state != Note.WAY) state = has == 0 ? "Sent" : has < of ? "Delivered to " + has + " of " + of : "Delivered";
        return s.isEmpty() ? state : s + ", " + state.substring(0, 1).toLowerCase() + state.substring(1);
    }

    private StaticLayout centre(CharSequence s, TextPaint p, int wide) {
        return StaticLayout.Builder.obtain(s, 0, s.length(), p, Math.max(1, wide)).setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setLineSpacing(0, 1.15f).setIncludePad(false).build();
    }

    private View words() {
        if (words == null) words = new Words(this, ink);
        return words;
    }

    private View photos(Unit u) {
        if (photos == null) photos = new Photos(this, ink, talk.n);
        photos.more = 0;
        photos.with(!u.w.words.isEmpty());
        photos.set(u, most());
        return both(u, photos);
    }

    /** With what was written to it, if there is something. */
    private View both(Unit u, View top) {
        if (!Both.is(u)) return top;
        if (both == null) both = new Both(this, ink);
        both.set(u, top, most());
        return both;
    }

    /** The photos of this row, alone or with words, or null. */
    Photos seen() { return body == photos || body != null && body == both && both.top == photos ? photos : null; }

    /** The words that can be read here, or null. */
    private Words read() { return body == null ? null : body == words ? words : body == both ? both.words : null; }

    private boolean covered() { return read() != null && read().covered(); }

    /** Whether this height is that of the words under something else. */
    private boolean low(float y) { return body != null && body == both && y - body.getY() >= both.split(); }

    private View voice() {
        if (wave == null) wave = new Voice.Wave(this, ink, talk.n);
        return wave;
    }

    @Override protected void onMeasure(int a, int b) {
        int w = MeasureSpec.getSize(a);
        float y = dp(u.above || u.n.small() ? 2 : 9);
        if (head != null) {
            y += dp(13) + head.getHeight() + dp(11);
        }
        if (late != null) {
            lateY = y + dp(2);
            y = lateY + late.getHeight() + dp(4);
        }
        if (note != null) {
            noteY = y + dp(7);
            setMeasuredDimension(w, Math.round(noteY + note.getHeight() + dp(7)));
            return;
        }
        if (name != null) {
            nameY = y + dp(2);
            y = nameY + name.getHeight() + dp(3);
        }
        if (quote != null) {
            quoteY = y + dp(4);
            y = quoteY + quote.getHeight() + dp(14) + dp(5);
        }
        if (mark(u).marked()) y += dp(quote != null ? 14 : 17);
        bodyY = y;
        if (body != null) {
            body.measure(MeasureSpec.makeMeasureSpec(most(), MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            y += body.getMeasuredHeight();
        }
        if (!said.isEmpty()) {
            saidY = y + dp(3);
            y = saidY + ink.small.getFontSpacing() + dp(1);
        }
        setMeasuredDimension(w, Math.round(y));
    }

    @Override protected void onLayout(boolean c, int l, int t, int r, int b) {
        if (body == null) return;
        int w = body.getMeasuredWidth(), x = mine() ? getWidth() - side() - w : in(), y = Math.round(bodyY);
        body.layout(x, y, x + w, y + body.getMeasuredHeight());
        body.setPivotX(mine() ? w : 0);
        body.setPivotY(body.getMeasuredHeight());
        place();
    }

    // -- how it moves

    private float shift() { return back.now() + (mine() ? -reveal : 0) + (mine() ? 0 : select * dp(38)); }

    private void place() {
        if (body != null) body.setTranslationX(shift());
        invalidate();
    }

    private void pulled(float v) { place(); }

    private void grown(float v) {
        if (body == null) return;
        float s = Math.max(.01f, grow.now()) * press.now();
        body.setScaleX(s);
        body.setScaleY(s);
        invalidate();
    }

    /** How far the times at the side are pulled in, for all rows alike. */
    void reveal(float px) {
        if (reveal == px) return;
        reveal = px;
        place();
    }

    void select(float v) {
        if (select == v) return;
        select = v;
        place();
    }

    /** A finger pulls it to the side to answer it. */
    void swipe(float px) {
        float far = dp(58), v = px <= 0 ? 0 : px < far ? px : far + Look.rubber(px - far, dp(40));
        back.set(v);
        boolean now = v >= far * .96f;
        if (now && !ticked) Look.tick(this);
        ticked = now;
    }

    /** True if it was pulled far enough. */
    boolean release() {
        boolean yes = ticked;
        ticked = false;
        back.go(0);
        return yes;
    }

    boolean canSwipe() { return !talk.closed() && !u.n.is("note") && !u.n.small() && !u.n.opened && !talk.selecting(); }

    /** Something inside follows the finger to the side, so the list keeps out of it. */
    boolean drags(float x, float y) {
        if (body == null || talk.selecting() || !inside(x, y, 0)) return false;
        return covered() || body == wave && wave.drags(x - body.getX());
    }

    void enter() {
        if (body == null || !Look.moves()) return;
        grow.like(.34f, .72f);
        grow.set(.45f);
        grow.go(1, 2, null);
        setAlpha(0);
        animate().alpha(1).setDuration(110);
    }

    /** It lands with weight. Those above are pushed away by the list. */
    void slam(float turn) {
        if (body == null || !Look.moves()) return;
        body.setTranslationZ(1);
        body.animate().cancel();
        body.setScaleX(3.4f);
        body.setScaleY(3.4f);
        body.setRotation(turn);
        body.setAlpha(0);
        body.animate().scaleX(1).scaleY(1).rotation(0).alpha(1).setDuration(230)
            .setInterpolator(new android.view.animation.AccelerateInterpolator(1.8f)).withEndAction(() -> {
                body.setTranslationZ(0);
                Look.thump(this);
                talk.wave(this);
                press.set(.9f);
                press.like(.26f, .45f).go(1, 0, () -> press.like(.24f, 1));
            });
    }

    void loud() {
        if (body == null || !Look.moves()) return;
        float most = Math.min(1.75f, (getWidth() - side() * 2f) / Math.max(1, body.getWidth()));
        body.setTranslationZ(1);
        grow.like(.42f, .6f).set(.7f);
        grow.go(Math.max(1.12f, most), 0, null);
        android.animation.ValueAnimator shake = android.animation.ValueAnimator.ofFloat(0, 1);
        shake.setDuration(850);
        shake.setInterpolator(null);
        View b = body;
        shake.addUpdateListener(a -> {
            float t = (float) a.getAnimatedValue();
            b.setRotation((float) Math.sin(t * 46) * 2.6f * (1 - t));
        });
        shake.start();
        postDelayed(() -> {
            b.setTranslationZ(0);
            b.setRotation(0);
            grow.like(.5f, .75f).go(1);
        }, 860);
    }

    void gentle() {
        if (body == null || !Look.moves()) return;
        grow.like(.3f, 1).set(.52f);
        body.setAlpha(0);
        body.animate().alpha(1).setDuration(700);
        postDelayed(() -> grow.like(1.7f, 1).go(1, 0, () -> grow.like(.34f, .72f)), 650);
    }

    /** Somebody looked for it, and here it is. */
    void flash() {
        flash.set(1);
        flash.go(0);
        press.set(1.05f);
        press.like(.4f, .5f).go(1, 0, () -> press.like(.24f, 1));
    }

    void uncovered() { if (!preview) for (Note n : u.notes) if (n.effect == Sky.HIDDEN) talk.played(n); }

    /** A heart grows out of it. */
    void beat() {
        press.set(.94f);
        press.like(.3f, .4f).go(1, 0, () -> press.like(.24f, 1));
    }

    /** Shows how dust is rubbed off, as if a finger went over it. */
    void rubbed() {
        View b = body;
        Words w = read();
        if (w == null || !Look.moves()) return;
        android.animation.ValueAnimator a = android.animation.ValueAnimator.ofFloat(0, 1);
        a.setDuration(1700);
        a.setStartDelay(900);
        a.addUpdateListener(v -> {
            float t = (float) v.getAnimatedValue();
            if (w.covered()) w.rub(b.getWidth() * (.5f - .46f * (float) Math.cos(t * 3 * Math.PI)), b.getHeight() * (.2f + .6f * t));
        });
        a.start();
    }

    // -- drawing

    @Override protected void onDraw(Canvas c) {
        float f = flash.now();
        if (f > .01f && body != null) {
            ink.fill.setColor(Look.mix(ink.accent & 0xffffff, ink.accent, .16f * f));
            c.drawRect(0, bodyY - dp(6), getWidth(), bodyY + body.getHeight() + dp(6), ink.fill);
        }
        float x = dp(24);
        if (head != null) lay(c, head, x, dp(u.above || u.n.small() ? 2 : 9) + dp(13));
        if (late != null) lay(c, late, x, lateY);
        if (note != null) lay(c, note, x, noteY);
        if (quote != null) {
            float w = Ink.wide(quote) + dp(26), h = quote.getHeight() + dp(14), s = shift();
            float qx = mine() ? getWidth() - side() - w + s : in() + s;
            r.set(qx, quoteY, qx + w, quoteY + h);
            ink.stroke.setStrokeWidth(ink.d);
            ink.stroke.setColor(ink.line);
            c.drawRoundRect(r, dp(15), dp(15), ink.stroke);
            // Whose it was shows in the small bar.
            ink.fill.setColor(quoteMine ? ink.accent : ink.dim);
            c.drawRoundRect(qx + dp(9), quoteY + dp(9), qx + dp(11.5f), quoteY + h - dp(9), dp(2), dp(2), ink.fill);
            lay(c, quote, qx + dp(18), quoteY + dp(7));
        }
        if (name != null) lay(c, name, in() + dp(12) + shift(), nameY);
        if (who != null && body != null) {
            int d = dp(28);
            who.layout(0, 0, d, d);
            c.save();
            c.translate(side() - dp(6) + shift(), bodyY + body.getHeight() - d);
            who.draw(c);
            c.restore();
        }
        float b = back.now();
        if (b > dp(4) && body != null) {
            if (reply == null) reply = Look.icon(on, R.drawable.i_reply, ink.ink);
            float p = Look.clamp(b / dp(58), 0, 1), s = ticked ? 1 : .55f + .35f * p, cx = mine() ? dp(26) : dp(26) - dp(38) * (1 - p);
            float cy = bodyY + body.getHeight() / 2f, h = dp(17) * s;
            ink.fill.setColor(Look.mix(ink.on & 0xffffff, ticked ? ink.accent : ink.on, p));
            c.drawCircle(cx, cy, h, ink.fill);
            reply.setTint(ticked ? ink.onAccent : ink.mid);
            reply.setAlpha((int) (255 * p));
            int k = Math.round(dp(10) * s);
            reply.setBounds(Math.round(cx) - k, Math.round(cy) - k, Math.round(cx) + k, Math.round(cy) + k);
            reply.draw(c);
        }
        if (select > 0 && body != null && !u.n.is("note")) {
            boolean yes = talk.chosen(u);
            float cx = side() + dp(10) - dp(40) * (1 - select), cy = bodyY + body.getHeight() / 2f;
            if (yes) {
                ink.fill.setColor(ink.accent);
                c.drawCircle(cx, cy, dp(11), ink.fill);
                if (check == null) check = Look.icon(on, R.drawable.i_check, ink.onAccent);
                check.setBounds(Math.round(cx) - dp(8), Math.round(cy) - dp(8), Math.round(cx) + dp(8), Math.round(cy) + dp(8));
                check.draw(c);
            } else {
                ink.stroke.setStrokeWidth(1.6f * ink.d);
                ink.stroke.setColor(ink.dim);
                c.drawCircle(cx, cy, dp(10.5f), ink.stroke);
            }
        }
    }

    private static void lay(Canvas c, StaticLayout l, float x, float y) {
        c.save();
        c.translate(x, y);
        l.draw(c);
        c.restore();
    }

    @Override protected void dispatchDraw(Canvas c) {
        super.dispatchDraw(c);
        if (body == null) return;
        if (!said.isEmpty()) {
            float p = change.now(), y = saidY - ink.small.ascent(), s = shift();
            if (p < 1 && !was.isEmpty()) label(c, was, y - dp(5) * p, s, 1 - p);
            label(c, said, y + dp(6) * (1 - p), s, p);
        }
        if (reveal > 0) {
            ink.tiny.setAlpha((int) (255 * Look.clamp(reveal / dp(50), 0, 1)));
            c.drawText(Talk.clock(on, u.n.at), getWidth() + dp(10) - reveal, bodyY + body.getHeight() / 2f + dp(4), ink.tiny);
            ink.tiny.setAlpha(255);
        }
        badges(c);
    }

    private void label(Canvas c, String s, float y, float shift, float a) {
        TextPaint p = ink.small;
        p.setAlpha((int) (255 * Look.clamp(a, 0, 1)));
        c.drawText(s, mine() ? getWidth() - side() - dp(4) - p.measureText(s) + shift : in() + dp(4) + shift, y, p);
        p.setAlpha(255);
    }

    private void badges(Canvas c) {
        Note n = mark(u);
        if (!n.marked()) return;
        float s = Math.max(0, badge.now()), h = dp(14.5f), y = bodyY - dp(3), k = grow.now() * press.now();
        float edge = mine() ? body.getLeft() + body.getWidth() * (1 - k) : body.getLeft() + body.getWidth() * k;
        // A narrow message has them beside each other further out.
        float x = edge + shift() + (mine() ? dp(3) : -dp(3)), step = (mine() ? -1 : 1) * dp(21);
        y += body.getHeight() * (1 - k);
        int count = 0;
        for (int i = 1; i >= 0; i--) {
            if (n.marks[i].isEmpty()) continue;
            boolean both = n.marks[0].equals(n.marks[1]);
            if (both && i == 0) continue;
            badge(c, n.marks[i], x + step * count, y, h * s, i == 0 || both);
            count++;
        }
    }

    /** One reaction: a small bubble with two smaller ones that lead to the message. */
    private void badge(Canvas c, String mark, float x, float y, float h, boolean mine) {
        int color = mine ? ink.accent : Look.mix(ink.on, ink.dim, .12f);
        float way = mine() ? 1 : -1;
        for (int k = 0; k < 2; k++) {
            ink.fill.setColor(k == 0 ? ink.main : color);
            float more = k == 0 ? 1.8f * ink.d : 0;
            c.drawCircle(x, y, h + more, ink.fill);
            c.drawCircle(x + way * h * .72f, y + h * .74f, h * .27f + more, ink.fill);
        }
        TextPaint p = ink.large;
        float size = p.getTextSize();
        p.setTextSize(h * 1.08f);
        c.drawText(mark, x - p.measureText(mark) / 2, y - (p.ascent() + p.descent()) / 2, p);
        p.setTextSize(size);
    }

    // -- fingers

    private boolean inside(float x, float y, int more) {
        if (body == null) return false;
        float l = body.getLeft() + body.getTranslationX();
        return x >= l - more && x <= l + body.getWidth() + more && y >= body.getTop() - more && y <= body.getBottom() + more;
    }

    private boolean touches(MotionEvent m) { return inside(m.getX(), m.getY(), dp(6)); }

    /** The one that stands for all of them: the one with the words, if there are any. */
    Note whole() { return u.w.words.isEmpty() ? u.n : u.w; }

    private Note noteAt(MotionEvent m) {
        return low(m.getY()) ? u.w : seen() != null ? u.notes[photos.at(m.getX() - body.getX(), m.getY() - body.getY())] : u.n;
    }

    @Override public boolean dispatchTouchEvent(MotionEvent m) {
        if (m.getActionMasked() == MotionEvent.ACTION_DOWN) swallow = taken = false;
        if (preview) {
            if (covered()) read().rub(m.getX() - body.getX(), m.getY() - body.getY());
            return true;
        }
        if (talk.selecting()) {
            gestures.onTouchEvent(m);
            return true;
        }
        if (m.getActionMasked() == MotionEvent.ACTION_DOWN) taken = super.dispatchTouchEvent(m) && over(this, m);
        if (m.getActionMasked() == MotionEvent.ACTION_DOWN) {
            fromX = m.getX();
            fromY = m.getY();
        }
        // A very quick swipe can end without having moved in between, and it isn't a tap.
        boolean far = m.getActionMasked() == MotionEvent.ACTION_UP && Math.hypot(m.getX() - fromX, m.getY() - fromY) > dp(24);
        if (far) {
            MotionEvent end = MotionEvent.obtain(m);
            end.setAction(MotionEvent.ACTION_CANCEL);
            gestures.onTouchEvent(end);
            end.recycle();
        } else gestures.onTouchEvent(m);
        if (m.getActionMasked() == MotionEvent.ACTION_UP || m.getActionMasked() == MotionEvent.ACTION_CANCEL) press.go(1);
        if (swallow) {
            talk.trail(m.getRawX(), m.getRawY(), m.getActionMasked() == MotionEvent.ACTION_UP);
            MotionEvent end = MotionEvent.obtain(m);
            end.setAction(MotionEvent.ACTION_CANCEL);
            super.dispatchTouchEvent(end);
            end.recycle();
            return true;
        }
        if (m.getActionMasked() != MotionEvent.ACTION_DOWN) super.dispatchTouchEvent(m);
        return true;
    }

    /** Whether the finger is on something that does its own thing, such as a button or a board. */
    private static boolean over(ViewGroup g, MotionEvent m) {
        int[] at = new int[2];
        for (int i = 0; i < g.getChildCount(); i++) {
            View v = g.getChildAt(i);
            v.getLocationOnScreen(at);
            if (m.getRawX() < at[0] || m.getRawY() < at[1] || m.getRawX() > at[0] + v.getWidth() || m.getRawY() > at[1] + v.getHeight()) continue;
            if (v.isClickable() || v instanceof ViewGroup h && over(h, m)) return true;
        }
        return false;
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        // Rubbing dust away, or moving along something that was spoken. The list has let go of it by then.
        if (m.getActionMasked() == MotionEvent.ACTION_MOVE && body != null) {
            float x = m.getX() - body.getX(), y = m.getY() - body.getY();
            if (covered()) read().rub(x, y);
            else if (body == wave && wave != null && wave.drags(x)) wave.drag(x);
        }
        return true;
    }

    private void tap(float x, float y) {
        if (talk.selecting()) {
            if (!u.n.is("note")) talk.choose(u);
            return;
        }
        if (quote != null && r(x, y)) {
            talk.jump(u.n.reply);
            return;
        }
        if (u.w.is("note") && u.w.e.optBoolean("call")) {
            talk.again(u.w.e.optBoolean("video"));
            return;
        }
        if (u.w.e.optBoolean("may_remove")) {
            talk.remove(u.w);
            return;
        }
        // Their face, or their name, leads to what is known of them.
        if (talk.group() && !mine() && body != null && (who != null && x < in() + body.getTranslationX() && y > bodyY + body.getHeight() - dp(36)
            || name != null && y >= nameY && y < nameY + name.getHeight() && x < in() + Ink.wide(name) + dp(24))) {
            on.push(new Member(on, talk.n, u.n.by));
            return;
        }
        if (u.w.e.has("before") && y > bodyY + (body == null ? 0 : body.getHeight()) && !said.isEmpty()) {
            talk.history(u.w);
            return;
        }
        if (!inside(x, y, 0)) {
            on.hideKeys();
            return;
        }
        float bx = x - body.getX(), by = y - body.getY();
        if (covered()) read().rub(bx, by);
        else if (body == words || low(y)) {
            String link = read().link(bx, by);
            if (link != null) talk.link(link);
            else if (u.w.long_()) talk.whole(u.w);
        } else if (body == wave) wave.tap(bx);
        else if (seen() != null) talk.picture(this, photos, photos.at(bx, by));
        else if (body == game) game.open();
        else if (u.n.is("file")) talk.file(u.n);
    }

    private boolean r(float x, float y) { return y >= quoteY && y <= quoteY + quote.getHeight() + dp(14) && r.contains(x, r.centerY()); }

    // -- being read aloud

    @Override public CharSequence getContentDescription() {
        if (u == null) return "";
        StringBuilder s = new StringBuilder();
        if (!u.head.isEmpty()) s.append(u.head).append(". ");
        Note n = u.n;
        if (n.is("note")) return s.append(n.text);
        s.append(talk.who(n)).append(": ");
        if (u.notes.length > 1) s.append(u.notes.length).append(" photos");
        else if (n.is("voice")) s.append("Voice message, ").append(Voice.time(n.e.optLong("long")));
        else if (game != null && body == game) s.append(game.says());
        else if (n.is("file") && !n.hidden()) s.append(n.what());
        else s.append(n.said());
        if (n.is("file") && !u.w.words.isEmpty() && !u.w.hidden()) s.append(". ").append(u.w.words);
        if (!n.reply.isEmpty() && quote != null) s.append(". Reply to ").append(quote.getText());
        Note m = mark(u);
        if (!m.marks[0].isEmpty()) s.append(". You reacted with ").append(m.marks[0]);
        if (!m.marks[1].isEmpty()) s.append(". ").append(talk.group() ? "Someone else" : talk.name()).append(" reacted with ").append(m.marks[1]);
        s.append(". ").append(Talk.clock(on, n.at));
        if (!said.isEmpty() && (!talk.alone() || u.w.e.has("before"))) s.append(". ").append(talk.alone() ? "Edited" : said);
        if (talk.selecting() && talk.chosen(u)) s.append(". Selected");
        return s;
    }

    /** How far down in the row the bubble begins. */
    int head() { return body == null ? 0 : body.getTop(); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo i) {
        super.onInitializeAccessibilityNodeInfo(i);
        i.setContentDescription(getContentDescription());
        if (u != null && u.w.e.optBoolean("may_remove")) {
            i.setClickable(true);
            i.addAction(new AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, "Remove"));
        }
        if (u == null || u.n.is("note")) return;
        i.setClickable(true);
        i.setLongClickable(true);
        i.addAction(new AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, null));
        i.addAction(new AccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, "Reactions and more"));
        if (u.w.links.length > 0) i.addAction(new AccessibilityAction(R.id.link, "Open link"));
        if (covered()) i.addAction(new AccessibilityAction(R.id.show, "Show it"));
        if (canSwipe()) i.addAction(new AccessibilityAction(R.id.reply, "Reply"));
        if (!u.n.reply.isEmpty()) i.addAction(new AccessibilityAction(R.id.jump, "Go to the original message"));
        if (u.w.e.has("before")) i.addAction(new AccessibilityAction(R.id.before, "Earlier versions"));
    }

    @Override public boolean performAccessibilityAction(int a, Bundle b) {
        if (u == null) return false;
        if (a == AccessibilityNodeInfo.ACTION_CLICK) {
            // Of a photo with words, that is the photo.
            if (u.w.e.optBoolean("may_remove")) talk.remove(u.w);
            else if (body != null) tap(body.getX() + body.getWidth() / 2f, body.getY() + (body == both ? both.split() : body.getHeight()) / 2f);
        } else if (a == AccessibilityNodeInfo.ACTION_LONG_CLICK) talk.hold(this, whole());
        else if (a == R.id.link) talk.link(u.w.link(0));
        else if (a == R.id.show) read().uncover();
        else if (a == R.id.reply) talk.answer(whole());
        else if (a == R.id.jump) talk.jump(u.n.reply);
        else if (a == R.id.before) talk.history(u.w);
        else return super.performAccessibilityAction(a, b);
        return true;
    }

    // -- cards

    private LinearLayout card() {
        LinearLayout c = Look.column(on);
        c.setPadding(dp(16), dp(13), dp(16), dp(14));
        GradientDrawable d = Look.round(on.getColor(R.color.side), dp(20));
        d.setStroke(dp(1), on.getColor(R.color.line));
        c.setBackground(d);
        return c;
    }

    private View file() {
        LinearLayout c = Look.row(on);
        GradientDrawable d = Look.round(on.getColor(R.color.side), dp(20));
        d.setStroke(dp(1), on.getColor(R.color.line));
        c.setBackground(d);
        c.setPadding(dp(12), dp(11), dp(18), dp(11));
        android.widget.ImageView i = new android.widget.ImageView(on);
        boolean whole = u.n.e.optBoolean("whole");
        i.setImageDrawable(Look.icon(on, whole ? R.drawable.i_file : R.drawable.i_save, ink.ink));
        i.setScaleType(android.widget.ImageView.ScaleType.CENTER);
        i.setBackground(Look.round(ink.on, dp(13)));
        c.addView(i, new LinearLayout.LayoutParams(dp(42), dp(42)));
        LinearLayout t = Look.column(on);
        TextView name = Look.weight(Look.text(on, u.n.text, 15.5f, R.color.ink), 500);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        Look.add(t, name, 0, LayoutParams.WRAP_CONTENT, 0);
        String size = android.text.format.Formatter.formatShortFileSize(on, u.n.e.optLong("size"));
        String words = whole ? "tap to save" : u.n.coming() ? "on its way" : "tap to download";
        Look.add(t, Look.text(on, size + ", " + words, 13, R.color.dim), 1, LayoutParams.WRAP_CONTENT, 0);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        p.leftMargin = dp(12);
        c.addView(t, p);
        return c;
    }

    /** The question whether it is really them, and what came of it. */
    private View ask() {
        String proof = u.n.e.optString("proof"), at = Talk.full(on, u.n.e.optLong("proof_at")), id = u.n.id, who = talk.name();
        boolean known = Prove.known(Person.find(on.state(), talk.n));
        boolean mine = mine(), yes = proof.equals("proven"), no = proof.equals("no"), wrong = proof.equals("wrong"), open = !yes && !no && !wrong;
        LinearLayout c = card();
        c.setMinimumWidth(Math.min(most(), dp(270)));
        LinearLayout r = Look.row(on);
        Seal s = new Seal(yes ? 1 : wrong ? 2 : 0, yes && System.currentTimeMillis() / 1000 - u.n.e.optLong("proof_at") < 20);
        r.addView(s, new LinearLayout.LayoutParams(dp(38), dp(38)));
        String title = mine ? yes ? known ? "It’s really " + who : "Confirmed with " + who + "’s key" : no ? "Not confirmed" : wrong ? "This isn’t " + who + "’s key" : "Waiting for " + who
            : yes ? "You confirmed it’s you" : no ? "You didn’t confirm" : who + " asked you to confirm it’s you";
        TextView t = Look.weight(Look.text(on, title, 16.5f, wrong ? R.color.red : R.color.ink), 580);
        t.setPadding(dp(11), 0, 0, 0);
        Look.add(r, t, 0, 0, 1);
        Look.add(c, r, 0, LayoutParams.MATCH_PARENT, 0);
        if (!u.n.text.isBlank()) Look.add(c, Look.text(on, "\u201c" + u.n.text + "\u201d", 15.5f, R.color.ink), 10, LayoutParams.WRAP_CONTENT, 0);
        String words = mine ? yes ? (known ? who + " confirmed this with their key. " : "Compare the four words with " + who + " to make "
            + "sure it’s their key. ") + at + "." : no ? who + " chose \"Not now\". If it’s important, check another way." : wrong ? "The answer wasn’t signed with " + who + "’s key. Don’t share anything until "
                + "you’ve talked to them." : who + " has "
                + "to confirm with their key." : yes ? at : no ? "You can keep chatting." : "Confirm with your key, but only if you "
                + "expected this.";
        Look.add(c, Look.text(on, words, 14.5f, R.color.mid), 8, LayoutParams.WRAP_CONTENT, 0);
        if (open) Look.add(c, Look.text(on, "Code " + u.n.e.optString("code") + (mine ? "" : ". Your key shows the same one."), 13, R.color.dim), 6, LayoutParams.WRAP_CONTENT, 0);
        if (!mine && open) {
            Look.add(c, Look.pill(on, Look.FULL, "Confirm it’s me", () -> on.act(() -> Core.json("prove", talk.n, id, 1), on::fresh)), 14);
            Look.add(c, Look.pill(on, Look.PLAIN, "Not now", () -> on.command("prove", talk.n, id, 0)), 2);
        }
        return c;
    }

    /** Somebody was asked into a group, in a conversation between two. */
    private View invite() {
        Note n = u.n;
        LinearLayout c = card();
        c.setMinimumWidth(Math.min(most(), dp(250)));
        Look.add(c, Look.weight(Look.text(on, n.text, 16.5f, R.color.ink), 580), 0, LayoutParams.WRAP_CONTENT, 0);
        boolean answered = n.e.optBoolean("answered");
        Look.add(c, Look.text(on, n.mine ? "You invited " + talk.name() + " to this group." : talk.name() + " invites you to this group.", 14.5f, R.color.mid), 4,
            LayoutParams.WRAP_CONTENT, 0);
        if (n.mine || answered) Look.add(c, Look.text(on, n.mine ? "Invited" : "Answered", 13, R.color.dim), 6, LayoutParams.WRAP_CONTENT, 0);
        else Look.add(c, Look.pill(on, Look.FULL, "See the invitation", () -> on.push(new GroupNew.Invitation(on, talk.n, n.id))), 12);
        return c;
    }

    /** What came through a group for us alone: a way into their contacts, or into a new group. */
    private View offer() {
        Note n = u.n;
        boolean group = n.e.optBoolean("group");
        LinearLayout c = card();
        c.setMinimumWidth(Math.min(most(), dp(250)));
        Look.add(c, Look.text(on, n.writer + (group ? " invites you to a new group." : " wants to add you to their contacts."), 15.5f, R.color.ink), 0,
            LayoutParams.WRAP_CONTENT, 0);
        if (n.played) Look.add(c, Look.text(on, "Answered", 13, R.color.dim), 6, LayoutParams.WRAP_CONTENT, 0);
        else Look.add(c, Look.pill(on, Look.FULL, group ? "Join" : "Add to my contacts", () -> on.act(() -> {
            int k = group ? Core.json("group-ask", n.e.optString("letters"), on.state().optString("name")).optInt("n")
                : Core.json("accept", n.e.optString("letters"), n.writer).optInt("n");
            Core.run("group-no", talk.n, n.id);
            return k;
        }, k -> on.push(group ? new Talk(on, k) : new Person(on, k)))), 12);
        return c;
    }

    /** A check, a cross, or a question that is still open. */
    private final class Seal extends View {
        private final int what;
        private final Spring at;

        Seal(int what, boolean now) {
            super(on);
            this.what = what;
            at = new Spring(now && Look.moves() ? 0 : 1, .003f, v -> invalidate());
            at.like(.5f, .62f);
            if (now) postDelayed(() -> at.go(1), 160);
        }

        @Override protected void onDraw(Canvas c) {
            float v = at.now(), x = getWidth() / 2f, y = getHeight() / 2f;
            ink.fill.setColor(what == 1 ? ink.accent : what == 2 ? ink.red : ink.on);
            c.drawCircle(x, y, x * Math.max(0, v), ink.fill);
            if (what == 1) Prove.check(c, x, y, x * .5f, Look.clamp(v, 0, 1), ink.onAccent, ink);
            else {
                String s = what == 2 ? "!" : "?";
                ink.bold.setTextSize(x);
                ink.bold.setColor(what == 2 ? ink.main : ink.mid);
                c.drawText(s, x - ink.bold.measureText(s) / 2, y + x * .36f, ink.bold);
                ink.bold.setTextSize(14 * getResources().getDisplayMetrics().scaledDensity);
                ink.bold.setColor(ink.ink);
            }
        }
    }

    private View poll() {
        Poll.Card c = talk.ballot(u.n.id);
        c.set(u.n);
        return c;
    }

    private View game() {
        // A row is used again for other messages, and a card belongs to one game.
        if (game == null || game.getParent() != this || !game.is(u.n.id)) game = talk.card(u.n.id);
        game.set(u.n.e);
        return game;
    }

    static void open(MainActivity on, String where) {
        try {
            on.startActivity(new Intent(where.startsWith("mailto:") ? Intent.ACTION_SENDTO : Intent.ACTION_VIEW, android.net.Uri.parse(where)));
        } catch (android.content.ActivityNotFoundException x) {
            on.tell("No app on this phone can open it.");
        }
    }
}
