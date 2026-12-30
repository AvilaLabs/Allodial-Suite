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
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The foot of a conversation: where one writes and speaks, and the strip above it for an answer or a change. */
final class Write extends LinearLayout {
    private final Talk talk;
    private final MainActivity on;
    private final Ink ink;
    final Field field;
    private final LinearLayout strip, row;
    private final FrameLayout box, room, line;
    private final ImageView send, mic, plus;
    final Tray tray;
    private final Mentions mentions;
    /** Says who is new in the group. */
    private final LinearLayout newcomer;
    private final Spring ready = new Spring(0, .003f, this::swap), open = new Spring(0, .003f, this::opened);
    private Record record;
    /** What the strip is about. */
    Note reply, edit;
    /** How the next message arrives, if that was chosen before it was written. */
    private int effect;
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
        field = new Field(on);
        mentions = new Mentions(talk, field);
        LayoutParams over = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        over.setMargins(Look.dp(on, 12), 0, Look.dp(on, 12), Look.dp(on, 4));
        newcomer = Look.row(on);
        newcomer.setPadding(Look.dp(on, 20), 0, Look.dp(on, 6), 0);
        newcomer.setMinimumHeight(Look.dp(on, 50));
        newcomer.setVisibility(GONE);
        addView(newcomer, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        addView(mentions.box, over);
        strip = Look.row(on);
        strip.setPadding(Look.dp(on, 20), 0, Look.dp(on, 6), 0);
        room = new FrameLayout(on);
        room.addView(strip, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(on, 50)));
        room.setVisibility(GONE);
        addView(room, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        tray = new Tray(on, talk.n, ink, this::look);
        addView(tray, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        row = Look.row(on);
        row.setGravity(Gravity.BOTTOM);
        row.setPadding(side, Look.dp(on, 5), Look.dp(on, 10), Look.dp(on, 6));
        row.addView(Look.button(on, R.drawable.i_camera, ink.mid, "Camera", talk::camera), new LayoutParams(Look.dp(on, 44), Look.dp(on, 48)));
        plus = Look.button(on, R.drawable.i_plus, ink.mid, "Photos, games and more", talk::more);
        row.addView(plus, new LayoutParams(Look.dp(on, 44), Look.dp(on, 48)));
        box = new FrameLayout(on);
        GradientDrawable shape = Look.round(on.getColor(R.color.main), Look.dp(on, 23));
        shape.setStroke(Look.dp(on, 1), ink.line);
        box.setBackground(shape);
        // Nothing that is to disappear stays behind in what the keyboard knows.
        field.learns = () -> talk.timer() == 0;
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
        field.setOnTouchListener((v, m) -> {
            if (m.getActionMasked() == MotionEvent.ACTION_UP) talk.writes();
            return false;
        });
        box.addView(field, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        mic = round(R.drawable.i_mic, 0, ink.mid);
        mic.setContentDescription("Voice message. Tap, or hold while you speak");
        mic.setOnClickListener(v -> talk.speak());
        mic.setOnTouchListener(new Hold());
        send = round(R.drawable.i_up, ink.accent, ink.onAccent);
        send.setContentDescription(sends());
        send.setOnClickListener(v -> talk.send(0));
        send.setOnLongClickListener(v -> {
            if (talk.alone()) return false;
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
        LayoutParams wide = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        wide.leftMargin = Look.dp(on, 4);
        row.addView(box, wide);
        // What stands there while somebody speaks lies over it, so the keyboard can stay.
        line = new FrameLayout(on);
        line.addView(row);
        line.setClipChildren(false);
        setClipToPadding(false);
        setClipChildren(false);
        addView(line, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        ready.set(0);
        field.addTextChangedListener(new Coin(on));
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable e) {
                mentions.whole(e);
                mentions.look();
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

    /** What was written, in the form that is kept and sent. */
    String text() { return Mentions.coded(field.getText()); }

    /** As it reads here. */
    String plain() { return field.getText().toString(); }

    /** Whoever somebody else added since we last wrote. It stands until it is closed or we write. */
    void newcomers(org.json.JSONArray all) {
        int many = all == null ? 0 : all.length();
        if (many == 0) {
            newcomer.setVisibility(GONE);
            return;
        }
        String who = all.optJSONObject(0).optString("name"), by = all.optJSONObject(0).optString("added_by");
        for (int i = 1; i < many; i++) if (!all.optJSONObject(i).optString("added_by").equals(by)) by = "";
        if (many == 2) who += " and " + all.optJSONObject(1).optString("name");
        String title = (many > 2 ? many + " people are" : who + (many == 2 ? " are" : " is")) + " new here";
        boolean was = newcomer.getVisibility() == VISIBLE;
        newcomer.removeAllViews();
        ImageView i = new ImageView(on);
        i.setImageDrawable(Look.icon(on, R.drawable.i_add, ink.accent));
        newcomer.addView(i, new LayoutParams(Look.dp(on, 20), Look.dp(on, 20)));
        LinearLayout c = Look.column(on);
        c.addView(Look.weight(Look.text(on, title, 14, R.color.accent), 550));
        c.addView(Look.text(on, (by.isEmpty() ? "Added" : "Added by " + by) + " since you last wrote.", 13.5f, R.color.dim));
        LayoutParams p = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        p.leftMargin = Look.dp(on, 14);
        newcomer.addView(c, p);
        newcomer.addView(Look.button(on, R.drawable.i_close, ink.dim, "Close", () -> {
            newcomer.setVisibility(GONE);
            on.command("group-seen", talk.n);
        }), new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        newcomer.setVisibility(VISIBLE);
        if (!was) Look.rise(newcomer, 14);
    }

    /** The members of the group are known now. */
    void knows() {
        // What was put in before that reads better now.
        String s = text();
        if (s.contains("\ue000") && plain().contains("@someone")) put(s);
        mentions.look();
    }

    void put(String s) {
        quiet = true;
        field.setText(mentions.read(s));
        field.setSelection(field.length());
        quiet = false;
    }

    private void look() {
        send.animate().cancel();
        mic.animate().cancel();
        boolean is = edit != null || !text().isBlank() || !tray.isEmpty();
        field.setHint(edit == null && !tray.isEmpty() ? "Add a message" : "Message");
        if (is && ready.now() == 0 && edit == null && !quiet) talk.hint();
        if (!is) talk.unhint();
        ready.go(is ? 1 : 0);
        if (!ready.busy()) swap(ready.now());
    }

    /** The panel is open, and the plus becomes the way back. */
    void turned(boolean open) {
        plus.animate().rotation(open ? 45 : 0).setDuration(Look.moves() ? 200 : 0).setInterpolator(Look.EASE);
        plus.setContentDescription(open ? "Back to the keyboard" : "Photos, games and more");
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
        strip.addView(Look.button(on, R.drawable.i_close, ink.dim, "Cancel", this::leave), new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        open.go(1);
    }

    void answer(Note n) {
        if (edit != null) leave();
        reply = n;
        strip(R.drawable.i_reply, (n.mine ? "Reply to yourself" : "Reply to " + talk.who(n)) + (effect > 0 ? ", " + named() : ""), n.said());
        on.showKeys(field);
        keep.run();
    }

    private String named() { return Effects.NAMES[effect - 1].toLowerCase(java.util.Locale.ROOT); }

    /** The next message arrives like this. */
    void with(int k) {
        effect = k;
        if (reply != null) answer(reply);
        else strip(R.drawable.i_spark, "With an effect", Effects.NAMES[k - 1]);
    }

    int effect() { return effect; }

    void change(Note n) {
        if (edit == null) before = text();
        reply = null;
        edit = n;
        strip(R.drawable.i_edit, "Edit message", n.said());
        put(Mentions.coded(n.words, n.e.optJSONArray("mentions")));
        send.setImageDrawable(Look.icon(on, R.drawable.i_check, ink.onAccent));
        send.setContentDescription("Save");
        look();
        on.showKeys(field);
    }

    /** Nothing is answered or changed any more. */
    void leave() {
        reply = null;
        effect = 0;
        if (edit != null) {
            edit = null;
            put(before);
            send.setImageDrawable(Look.icon(on, R.drawable.i_up, ink.onAccent));
            send.setContentDescription(sends());
        }
        look();
        open.go(0);
        keep.run();
    }

    private String sends() { return talk.alone() ? "Send" : "Send. Hold for effects"; }

    boolean busy() { return reply != null || edit != null || effect > 0; }

    /** Where the first letter is, and the box around it, in the window. */
    RectF where() {
        int[] at = new int[2];
        box.getLocationInWindow(at);
        return new RectF(at[0], at[1], at[0] + box.getWidth(), at[1] + box.getHeight());
    }

    // -- speaking

    void speak() { speak(false); }

    private void speak(boolean held) {
        if (record != null) return;
        record = new Record(held);
        line.addView(record);
        row.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        record.come();
        on.arm();
    }

    boolean speaking() { return record != null; }

    void quiet() { if (record != null) record.away(); }

    private void spoken(Record r) {
        if (record != r) return;
        record = null;
        line.removeView(r.lock);
        line.removeView(r);
        row.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        on.arm();
        if (Look.moves()) {
            row.setAlpha(0);
            row.animate().alpha(1).setDuration(Look.SHORT);
        }
    }

    /** A tap begins, and a tap ends it. Whoever holds it speaks as long as they hold, slides to the side to cancel, and up to go on without holding. */
    private final class Hold implements OnTouchListener {
        private float x, y;
        private final Runnable begin = () -> {
            if (on.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) talk.speak();
            else speak(true);
        };

        @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouch(View v, MotionEvent m) {
            switch (m.getActionMasked()) {
                case MotionEvent.ACTION_DOWN -> {
                    x = m.getRawX();
                    y = m.getRawY();
                    v.setPressed(true);
                    v.getParent().requestDisallowInterceptTouchEvent(true);
                    v.postDelayed(begin, 220);
                }
                case MotionEvent.ACTION_MOVE -> { if (record != null) record.drag(m.getRawX() - x, m.getRawY() - y); }
                case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    v.removeCallbacks(begin);
                    v.setPressed(false);
                    if (record != null) record.let();
                    else if (m.getActionMasked() == MotionEvent.ACTION_UP) v.performClick();
                }
                default -> { }
            }
            return true;
        }
    }

    /** What stands there while somebody speaks: throw it away, how loud it is, how long, and send. */
    private final class Record extends LinearLayout {
        private final Voice.Recorder from;
        private final Loud loud;
        private final ImageView stop, trash, go;
        private final TextView slide;
        /** Over the button, while it is held: slide there, and it goes on by itself. */
        final ImageView lock;
        private boolean held;
        private final Spring back = new Spring(0, .5f, this::slid);
        private byte[] got;
        private boolean send, over, thrown;
        private long ms;

        Record(boolean held) {
            super(on);
            this.held = held;
            setClickable(true);
            back.like(.3f, .8f);
            setGravity(Gravity.CENTER_VERTICAL);
            setPadding(Look.dp(on, 6), Look.dp(on, 5), Look.dp(on, 10), Look.dp(on, 6));
            setBackgroundColor(ink.main);
            trash = Look.button(on, R.drawable.i_trash, ink.mid, "Delete", this::away);
            addView(trash, new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            loud = new Loud();
            addView(loud, new LayoutParams(0, Look.dp(on, 48), 1));
            stop = Look.button(on, R.drawable.i_pause, ink.mid, "Stop and listen", this::listen);
            addView(stop, new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            slide = Look.weight(Look.text(on, "\u2039  Slide to cancel", 14.5f, R.color.mid), 500);
            slide.setGravity(Gravity.CENTER);
            slide.setSingleLine();
            slide.setPadding(Look.dp(on, 10), 0, Look.dp(on, 12), 0);
            addView(slide, new LayoutParams(LayoutParams.WRAP_CONTENT, Look.dp(on, 48)));
            lock = new ImageView(on);
            lock.setImageDrawable(Look.icon(on, R.drawable.i_lock, ink.mid));
            lock.setScaleType(ImageView.ScaleType.CENTER);
            GradientDrawable shape = Look.round(on.getColor(R.color.sheet), Look.dp(on, 22));
            shape.setStroke(Look.dp(on, 1), ink.line);
            lock.setBackground(shape);
            lock.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            go = round(R.drawable.i_up, ink.accent, ink.onAccent);
            go.setContentDescription("Send");
            go.setAccessibilityDelegate(Look.BUTTON);
            go.setOnClickListener(v -> {
                send = true;
                if (over) sent();
                else from().end();
            });
            addView(go, new LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
            looks();
            from = new Voice.Recorder(v -> loud.more(v), b -> {
                over = true;
                got = b;
                ms = from().ms;
                if (thrown) return;
                if (b == null) {
                    on.tell("The microphone isn't working.");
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
            if (!held) return;
            FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Look.dp(on, 44), Look.dp(on, 56), Gravity.BOTTOM | Gravity.END);
            p.rightMargin = Look.dp(on, 12);
            line.addView(lock, p);
            lock.setTranslationY(-Look.dp(on, 74));
            Look.pop(lock, .5f);
            Look.pop(go, .8f);
        }

        /** Whether a finger is on it decides what is there to press. */
        private void looks() {
            trash.setVisibility(held ? GONE : VISIBLE);
            stop.setVisibility(held ? GONE : VISIBLE);
            slide.setVisibility(held ? VISIBLE : GONE);
        }

        private void slid(float x) {
            slide.setTranslationX(x * .6f);
            slide.setAlpha(Look.clamp(1 + x / Look.dp(on, 120), 0, 1));
            go.setTranslationX(x * .35f);
        }

        void drag(float dx, float dy) {
            if (!held) return;
            back.set(Math.min(0, dx));
            float up = Look.clamp(-dy / Look.dp(on, 80), 0, 1);
            lock.setTranslationY(-Look.dp(on, 74) + Look.dp(on, 10) * up);
            if (dx < -Look.dp(on, 120)) {
                Look.thump(this);
                away();
            } else if (up == 1 && dx > -Look.dp(on, 60)) {
                Look.tick(this);
                held = false;
                back.go(0);
                line.removeView(lock);
                looks();
            }
        }

        /** The finger is gone. */
        void let() {
            if (!held) return;
            if (from.ms < 500) {
                on.tell("Hold it while you speak, or tap it once.");
                away();
                return;
            }
            send = true;
            from.end();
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
                on.tell("That was too short.");
                spoken(this);
                return;
            }
            talk.spoken(got, ms, from.waves());
            spoken(this);
        }

        void away() {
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
