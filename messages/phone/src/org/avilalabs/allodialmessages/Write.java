package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The foot of a conversation: where one writes and speaks, and the strip above it for an answer or a change. */
final class Write extends LinearLayout {
    private final Talk talk;
    private final MainActivity on;
    private final Ink ink;
    final EditText field;
    private final LinearLayout strip, row;
    private final FrameLayout box, room;
    private final ImageView send, mic, plus;
    private final Spring ready = new Spring(0, .003f, this::swap), open = new Spring(0, .003f, this::opened);
    private Record record;
    /** What the strip is about. */
    Note reply, edit;
    private String before = "";
    private boolean quiet;
    private final Runnable keep;

    Write(Talk talk, Ink ink, Runnable changed) {
        super(talk.on);
        this.talk = talk;
        this.ink = ink;
        keep = changed;
        on = talk.on;
        setOrientation(VERTICAL);
        setClickable(true);
        ready.like(.3f, .7f);
        open.like(.3f, .9f);
        int side = Look.dp(on, 6);
        setPadding(0, 0, 0, 0);
        strip = Look.row(on);
        strip.setPadding(Look.dp(on, 20), 0, Look.dp(on, 6), 0);
        room = new FrameLayout(on);
        room.addView(strip, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(on, 50)));
        room.setVisibility(GONE);
        addView(room, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        row = Look.row(on);
        row.setGravity(Gravity.BOTTOM);
        row.setPadding(side, Look.dp(on, 5), Look.dp(on, 10), Look.dp(on, 6));
        plus = Look.button(on, R.drawable.i_plus, ink.mid, "Pictures, files, games and more", talk::more);
        row.addView(plus, new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        box = new FrameLayout(on);
        GradientDrawable shape = Look.round(on.getColor(R.color.main), Look.dp(on, 23));
        shape.setStroke(Look.dp(on, 1), ink.line);
        box.setBackground(shape);
        field = new EditText(on);
        field.setHint("Message");
        field.setBackground(null);
        field.setTextSize(16.5f);
        field.setTextColor(ink.ink);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
            | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        field.setMaxLines(6);
        field.setLineSpacing(0, 1.12f);
        field.setMinHeight(Look.dp(on, 48));
        field.setGravity(Gravity.CENTER_VERTICAL);
        field.setPadding(Look.dp(on, 17), Look.dp(on, 10), Look.dp(on, 50), Look.dp(on, 11));
        box.addView(field, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        mic = round(R.drawable.i_mic, 0, ink.mid);
        mic.setContentDescription("Speak a message");
        mic.setOnClickListener(v -> talk.speak());
        send = round(R.drawable.i_up, ink.accent, ink.onAccent);
        send.setContentDescription("Send. Hold for effects");
        send.setOnClickListener(v -> talk.send(0));
        send.setOnLongClickListener(v -> {
            Look.thump(v);
            if (edit == null) talk.effects();
            return true;
        });
        for (ImageView i : new ImageView[] {mic, send}) {
            i.setAccessibilityDelegate(Look.BUTTON);
            FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48), Gravity.BOTTOM | Gravity.END);
            p.bottomMargin = -Look.dp(on, 1);
            box.addView(i, p);
        }
        box.setClipChildren(false);
        row.addView(box, new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        addView(row);
        ready.set(0);
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable e) {
                look();
                if (!quiet) keep.run();
            }
        });
    }

    /** A round thing to press that looks smaller than it is. */
    private ImageView round(int icon, int back, int color) {
        ImageView i = new ImageView(on);
        i.setImageDrawable(Look.icon(on, icon, color));
        i.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        int in = Look.dp(on, back == 0 ? 11 : 12);
        i.setPadding(in, in, in, in);
        if (back != 0) i.setBackground(new android.graphics.drawable.InsetDrawable(Look.round(back, Look.dp(on, 18)), Look.dp(on, 6)));
        i.setOnTouchListener((v, m) -> {
            if (m.getActionMasked() == MotionEvent.ACTION_DOWN) v.animate().scaleX(.86f).scaleY(.86f).setDuration(90);
            if (m.getActionMasked() == MotionEvent.ACTION_UP || m.getActionMasked() == MotionEvent.ACTION_CANCEL) look();
            return false;
        });
        return i;
    }

    String text() { return field.getText().toString(); }

    void put(String s) {
        quiet = true;
        field.setText(s);
        field.setSelection(field.length());
        quiet = false;
    }

    private void look() {
        send.animate().cancel();
        mic.animate().cancel();
        ready.go(edit != null || !text().isBlank() ? 1 : 0);
        if (!ready.busy()) swap(ready.now());
    }

    private void swap(float v) {
        float a = Look.clamp(v, 0, 1.2f), b = Look.clamp(1 - v, 0, 1);
        send.setScaleX(a);
        send.setScaleY(a);
        send.setVisibility(a < .02f ? INVISIBLE : VISIBLE);
        mic.setScaleX(b);
        mic.setScaleY(b);
        mic.setAlpha(b);
        mic.setVisibility(b < .02f ? INVISIBLE : VISIBLE);
    }

    // -- the strip

    private void opened(float v) {
        tall(room, Math.round(Look.dp(on, 50) * Math.max(0, v)));
        strip.setAlpha(Look.clamp(v * 1.4f - .4f, 0, 1));
        room.setVisibility(v <= 0.001f ? GONE : VISIBLE);
    }

    private static void tall(View v, int h) {
        v.getLayoutParams().height = h;
        v.requestLayout();
    }

    private void strip(int icon, String title, String words) {
        strip.removeAllViews();
        ImageView i = new ImageView(on);
        i.setImageDrawable(Look.icon(on, icon, ink.accent));
        strip.addView(i, new LayoutParams(Look.dp(on, 20), Look.dp(on, 20)));
        LinearLayout c = Look.column(on);
        TextView t = Look.weight(Look.text(on, title, 13, R.color.accent), 550), w = Look.text(on, words.replace('\n', ' '), 13.5f, R.color.dim);
        for (TextView x : new TextView[] {t, w}) {
            x.setSingleLine();
            x.setEllipsize(android.text.TextUtils.TruncateAt.END);
            Look.add(c, x, 0);
        }
        LayoutParams p = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        p.leftMargin = Look.dp(on, 12);
        strip.addView(c, p);
        strip.addView(Look.button(on, R.drawable.i_close, ink.dim, "Leave it", this::leave), new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        open.go(1);
    }

    void answer(Note n) {
        if (edit != null) leave();
        reply = n;
        strip(R.drawable.i_reply, n.mine ? "Reply to yourself" : "Reply to " + talk.name(), n.said());
        on.showKeys(field);
        keep.run();
    }

    void change(Note n) {
        if (edit == null) before = text();
        reply = null;
        edit = n;
        strip(R.drawable.i_edit, "Change the message", n.text);
        put(n.text);
        send.setImageDrawable(Look.icon(on, R.drawable.i_check, ink.onAccent));
        send.setContentDescription("Change it");
        look();
        on.showKeys(field);
    }

    /** Nothing is answered or changed any more. */
    void leave() {
        reply = null;
        if (edit != null) {
            edit = null;
            put(before);
            send.setImageDrawable(Look.icon(on, R.drawable.i_up, ink.onAccent));
            send.setContentDescription("Send. Hold for effects");
        }
        look();
        open.go(0);
        keep.run();
    }

    boolean busy() { return reply != null || edit != null; }

    /** Where the first letter is, and the box around it, in the window. */
    RectF where() {
        int[] at = new int[2];
        box.getLocationInWindow(at);
        return new RectF(at[0], at[1], at[0] + box.getWidth(), at[1] + box.getHeight());
    }

    // -- speaking

    void speak() {
        if (record != null) return;
        on.hideKeys();
        record = new Record();
        row.setVisibility(INVISIBLE);
        FrameLayout f = new FrameLayout(on);
        removeView(row);
        f.addView(row);
        f.addView(record);
        addView(f, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        record.come();
    }

    boolean speaking() { return record != null; }

    void quiet() { if (record != null) record.away(false); }

    private void spoken(Record r) {
        if (record != r) return;
        record = null;
        FrameLayout f = (FrameLayout) row.getParent();
        f.removeAllViews();
        removeView(f);
        row.setVisibility(VISIBLE);
        addView(row);
        if (Look.moves()) {
            row.setAlpha(0);
            row.animate().alpha(1).setDuration(Look.SHORT);
        }
    }

    /** What stands there while somebody speaks: throw it away, how loud it is, how long, and send. */
    private final class Record extends LinearLayout {
        private final Voice.Recorder from;
        private final Loud loud;
        private final ImageView stop;
        private byte[] got;
        private boolean send, over, thrown;
        private long ms;

        Record() {
            super(on);
            setGravity(Gravity.CENTER_VERTICAL);
            setPadding(Look.dp(on, 6), Look.dp(on, 5), Look.dp(on, 10), Look.dp(on, 6));
            setBackgroundColor(ink.main);
            addView(Look.button(on, R.drawable.i_trash, ink.mid, "Throw it away", () -> away(true)),
                new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            loud = new Loud();
            addView(loud, new LayoutParams(0, Look.dp(on, 48), 1));
            stop = Look.button(on, R.drawable.i_pause, ink.mid, "Stop and listen", this::listen);
            addView(stop, new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            ImageView go = round(R.drawable.i_up, ink.accent, ink.onAccent);
            go.setContentDescription("Send it");
            go.setAccessibilityDelegate(Look.BUTTON);
            go.setOnClickListener(v -> {
                send = true;
                if (over) sent();
                else from().end();
            });
            addView(go, new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            from = new Voice.Recorder(v -> loud.more(v), b -> {
                over = true;
                got = b;
                ms = from().ms;
                if (thrown) return;
                if (b == null) {
                    on.tell("The microphone doesn't work.");
                    spoken(this);
                } else if (send) sent();
                else {
                    loud.whole = Voice.wave(hex(from().waves()));
                    loud.invalidate();
                    stop.setImageDrawable(Look.icon(on, R.drawable.i_play, ink.mid));
                    stop.setContentDescription("Listen to it");
                    listen();
                }
            });
        }

        private Voice.Recorder from() { return from; }

        void come() {
            setKeepScreenOn(true);
            Look.tick(this);
            if (Look.moves()) {
                setAlpha(0);
                animate().alpha(1).setDuration(Look.SHORT);
            }
            from.start();
        }

        private void listen() {
            if (!over) {
                from.end();
                return;
            }
            if (Voice.at("draft") >= 0) Voice.press(on, 0, "draft", -1, this::heard);
            else Voice.begin(on, "draft", got, 0, this::heard);
        }

        private void heard() {
            stop.setImageDrawable(Look.icon(on, Voice.plays("draft") ? R.drawable.i_pause : R.drawable.i_play, ink.mid));
            loud.invalidate();
        }

        private void sent() {
            Voice.quiet();
            if (ms < 600) {
                on.tell("That was too short. Tap, speak, and tap the arrow.");
                spoken(this);
                return;
            }
            talk.spoken(got, ms, from.waves());
            spoken(this);
        }

        void away(boolean asked) {
            thrown = true;
            from.end();
            Voice.quiet();
            spoken(this);
        }

        private String hex(byte[] b) {
            StringBuilder s = new StringBuilder();
            for (byte x : b) s.append(String.format("%02x", x & 255));
            return s.toString();
        }

        private final class Loud extends View {
            private final Paint red = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final android.text.TextPaint words = Ink.pen(on, 14, ink.ink, 500);
            private final java.util.ArrayList<Float> all = new java.util.ArrayList<>();
            private float[] whole;
            private long last;

            Loud() {
                super(on);
                setBackground(Look.round(ink.on, Look.dp(on, 23)));
                words.setFontFeatureSettings("tnum");
                red.setColor(ink.red);
                setContentDescription("It is listening");
            }

            void more(float v) {
                all.add(v);
                last = android.os.SystemClock.uptimeMillis();
                invalidate();
            }

            @Override protected void onDraw(Canvas c) {
                float d = ink.d, cy = getHeight() / 2f, x0 = 34 * d, right = getWidth() - 14 * d;
                String t = Voice.time(whole != null && Voice.at("draft") >= 0 ? (long) (ms * Voice.at("draft")) : from.ms);
                right -= words.measureText("00:00") + 8 * d;
                c.drawText(t, getWidth() - 14 * d - words.measureText(t), cy + words.getTextSize() * .36f, words);
                ink.stroke.setStrokeWidth(2.4f * d);
                ink.stroke.setColor(ink.ink);
                if (whole != null) {
                    float w = (right - 16 * d) / whole.length, at = Voice.at("draft");
                    for (int i = 0; i < whole.length; i++) {
                        float x = 16 * d + (i + .5f) * w, h = (1.2f + 12 * whole[i]) * d;
                        ink.stroke.setColor(at >= 0 && i > at * whole.length ? ink.dim : ink.ink);
                        c.drawLine(x, cy - h, x, cy + h, ink.stroke);
                    }
                    if (Voice.plays("draft")) postInvalidateOnAnimation();
                    return;
                }
                float beat = .5f + .5f * (float) Math.sin(getDrawingTime() / 260.0);
                red.setAlpha((int) (120 + 135 * beat));
                c.drawCircle(19 * d, cy, 5 * d, red);
                // The newest one comes in at the right, and all of them flow to the left between two of them.
                float step = 4.6f * d, part = Look.clamp((android.os.SystemClock.uptimeMillis() - last) / 43f, 0, 1);
                c.save();
                c.clipRect(x0, 0, right, getHeight());
                for (int i = all.size() - 1, k = 0; i >= 0 && right - k * step > x0 - step; i--, k++) {
                    float x = right - (k + part) * step, h = (1.2f + 13 * all.get(i)) * d;
                    c.drawLine(x, cy - h, x, cy + h, ink.stroke);
                }
                c.restore();
                if (!over) postInvalidateOnAnimation();
            }
        }
    }
}
