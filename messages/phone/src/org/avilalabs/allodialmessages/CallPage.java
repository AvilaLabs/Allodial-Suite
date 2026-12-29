package org.avilalabs.allodialmessages;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.graphics.Matrix;
import android.graphics.Outline;
import android.graphics.SurfaceTexture;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Rational;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.TextureView;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.ViewOutlineProvider;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/** The page of a call. The other person fills the screen, and you are in a small picture that can be put into any corner. */
public final class CallPage extends Activity implements Calls.Seer {
    private static final int ANSWER = 1, PICTURE = 2;
    /** A phone that sleeps answers within a few seconds. After this time the caller is told that it doesn't. */
    private static final long PATIENCE = 12_000;

    private FrameLayout root;
    private TextureView theirs, own;
    private FrameLayout ownBox;
    private View shade;
    private Face face;
    private JSONObject them;
    private LinearLayout top, knobs, asks;
    private TextView name, line, hint;
    private Knob speaker, picture, flip, mute;
    private CallCodec.Decoder decoder;
    private CallCamera camera;
    private JSONObject s = new JSONObject();
    private Insets bars = Insets.NONE;
    /** Somebody wants the camera to be on. */
    private boolean wants;
    private boolean decided, small, stopped, wasTalking;
    /** What the buttons at the bottom are for, and since when it tries to reach them. */
    private String asked = "";
    private long tries;
    private int wide, tall, turn = -1, drawn;
    private long since;

    /** 0 while one's own picture fills the screen, and 1 when it is in its corner. */
    private final Spring settle = new Spring(0, .002f, v -> place());
    private final Spring x = new Spring(1, .5f, v -> place()), y = new Spring(1, .5f, v -> place());
    private boolean left, low;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setShowWhenLocked(true);
        setTurnScreenOn(true);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (!Stay.kept(this).getBoolean("shots", true)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setDecorFitsSystemWindows(false);
        setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
        settle.like(.42f, .86f);
        x.like(.4f, .8f);
        y.like(.4f, .8f);
        make();
        setContentView(root);
        Calls.see(this);
        if (!Calls.any()) finish();
        else asked(getIntent());
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        asked(i);
    }

    private void asked(Intent i) {
        if (!"answer".equals(i.getAction())) return;
        i.setAction("");
        if (Calls.is("incoming")) answer(s.optBoolean("video"));
    }

    // -- how it is put together

    private int dp(float v) { return Look.dp(this, v); }

    @SuppressLint("ClickableViewAccessibility") private void make() {
        root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            fit();
            return WindowInsets.CONSUMED;
        });
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (r - l != or - ol || b - t != ob - ot) v.post(this::fit);
        });
        root.setOnClickListener(v -> show(knobs.getAlpha() < .5f || !hides()));
        theirs = new TextureView(this);
        theirs.setVisibility(View.GONE);
        theirs.setSurfaceTextureListener(new Place() {
            @Override void came(SurfaceTexture t) {
                decoder = new CallCodec.Decoder(t, (w, h) -> {
                    wide = w;
                    tall = h;
                    fill();
                });
            }

            @Override void went() {
                if (decoder != null) decoder.end();
                decoder = null;
            }
        });
        root.addView(theirs, all());
        ownBox = new FrameLayout(this);
        ownBox.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline o) {
                // It is scaled while it moves, and the corners stay as round as they look.
                float f = Math.max(.01f, v.getScaleX());
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), dp(18) * Math.min(1, settle.now()) / f);
            }
        });
        ownBox.setClipToOutline(true);
        ownBox.setVisibility(View.GONE);
        ownBox.setContentDescription("You");
        own = new TextureView(this);
        own.setSurfaceTextureListener(new Place() {
            @Override void came(SurfaceTexture t) { if (camera != null) camera.own(t); }

            @Override void went() { if (camera != null) camera.own(null); }

            // After a turn of the screen it has another shape.
            @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) { came(t); }
        });
        ownBox.addView(own, all());
        ownBox.setOnTouchListener(new Drag());
        root.addView(ownBox, new FrameLayout.LayoutParams(1, 1));
        shade = new View(this);
        shade.setBackground(new android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] {0x88000000, 0, 0, 0x99000000}));
        root.addView(shade, all());

        LinearLayout middle = Look.column(this);
        middle.setGravity(Gravity.CENTER_HORIZONTAL);
        top = middle;
        face = new Face(this);
        middle.addView(face, new LinearLayout.LayoutParams(dp(116), dp(116)));
        name = Look.weight(Look.text(this, "", 27, R.color.ink), 420);
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        name.setAccessibilityHeading(true);
        Look.add(middle, name, 18);
        line = Look.text(this, "", 16, R.color.mid);
        line.setGravity(Gravity.CENTER);
        line.setFontFeatureSettings("tnum");
        line.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_NONE);
        Look.add(middle, line, 5);
        hint = Look.text(this, "", 14, R.color.dim);
        hint.setGravity(Gravity.CENTER);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        Look.add(middle, hint, 4);
        root.addView(middle, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        knobs = Look.row(this);
        knobs.setGravity(Gravity.CENTER);
        speaker = knob(knobs, R.drawable.i_speaker, "Speaker", this::speakers);
        picture = knob(knobs, R.drawable.i_video, "Camera", this::pictures);
        flip = knob(knobs, R.drawable.i_flip, "Turn the camera around", () -> { if (camera != null) camera.flip(); });
        mute = knob(knobs, R.drawable.i_mic, "Microphone", () -> Calls.command("call-mute", s.optBoolean("muted") ? 0 : 1));
        knob(knobs, R.drawable.i_hang, "Hang up", this::end).paint(0xffd23b2c, -1);
        root.addView(knobs, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        asks = Look.row(this);
        asks.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        root.addView(asks, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
    }

    private static FrameLayout.LayoutParams all() { return new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT); }

    private abstract static class Place implements TextureView.SurfaceTextureListener {
        abstract void came(SurfaceTexture t);

        abstract void went();

        @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { came(t); }

        @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) { }

        /** Whoever draws on it lets go of it. */
        @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) {
            went();
            return false;
        }

        @Override public void onSurfaceTextureUpdated(SurfaceTexture t) { }
    }

    /** A round thing to press. */
    private static final class Knob extends ImageView {
        private int icon;

        Knob(Context c, int icon, String says, Runnable tap) {
            super(c);
            this.icon = icon;
            setScaleType(ScaleType.CENTER);
            setContentDescription(says);
            setTooltipText(says);
            setAccessibilityDelegate(Look.BUTTON);
            setOnClickListener(v -> {
                Look.tick(v);
                tap.run();
            });
            Look.gives(this);
        }

        void icon(int id) { icon = id; }

        void paint(int back, int front) {
            setImageDrawable(Look.icon(getContext(), icon, front));
            android.graphics.drawable.GradientDrawable d = Look.round(back, Look.dp(getContext(), 40));
            setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x40808080), d, d));
        }
    }

    private Knob knob(LinearLayout to, int icon, String says, Runnable tap) {
        Knob k = new Knob(this, icon, says, tap);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(58), dp(58));
        p.leftMargin = p.rightMargin = dp(7);
        to.addView(k, p);
        return k;
    }

    // -- what the call is like

    @Override public void call(JSONObject now) {
        s = now;
        boolean incoming = Calls.is("incoming"), talking = Calls.is("talking"), over = Calls.is("over");
        if (!now.has("state")) {
            finish();
            return;
        }
        person(now);
        if (!decided && !incoming) {
            decided = true;
            // The caller sees themselves at once. Whoever is called has decided by the way they answered.
            if (now.optBoolean("video") && now.optBoolean("caller") && Calls.has(this, Manifest.permission.CAMERA)) wants = true;
        }
        if (talking && !wasTalking) {
            wasTalking = true;
            Look.thump(root);
            fades();
        }
        if (over) films(false);
        else films(wants && !incoming);
        boolean sees = talking && now.optBoolean("their_picture");
        if (sees && theirs.getVisibility() != View.VISIBLE) {
            theirs.setAlpha(1);
            theirs.setVisibility(View.VISIBLE);
            if (Calls.sound() != null) Calls.sound().video();
        } else if (!sees && theirs.getVisibility() == View.VISIBLE) theirs.setVisibility(View.GONE);
        if (turn != now.optInt("their_turn")) {
            turn = now.optInt("their_turn");
            fill();
        }
        if (Calls.sound() != null) Calls.sound().changed = this::paint;
        settle.go(talking && theirs.getVisibility() == View.VISIBLE ? 1 : 0);
        paint();
        show(true);
        if (Build.VERSION.SDK_INT >= 31) setPictureInPictureParams(small());
    }

    private void person(JSONObject now) {
        if (drawn == now.optInt("n")) return;
        drawn = now.optInt("n");
        Thread t = new Thread(() -> {
            try {
                JSONArray all = Core.json("state").optJSONArray("contacts");
                for (int i = 0; all != null && i < all.length(); i++) {
                    JSONObject p = all.optJSONObject(i);
                    if (p.optInt("n") == drawn) Calls.MAIN.post(() -> {
                        them = p;
                        if (!locked()) face.set(p);
                    });
                }
            } catch (Core.Problem e) {
                // Then there is no picture.
            }
        }, "person");
        t.start();
    }

    /** With the app lock, a call that comes in doesn't say who it is on a phone that lies around. */
    private boolean locked() { return Calls.is("incoming") && Calls.who(s).equals("Somebody"); }

    private boolean pictured() { return theirs.getVisibility() == View.VISIBLE || camera != null && ownBox.getVisibility() == View.VISIBLE; }

    private void paint() {
        boolean over = pictured(), incoming = Calls.is("incoming"), ended = Calls.is("over"), talking = Calls.is("talking"), dark = over || !Look.light(this);
        int ink = over ? -1 : getColor(R.color.ink), mid = over ? 0xe0ffffff : getColor(R.color.mid);
        root.setBackgroundColor(over ? 0xff000000 : getColor(R.color.main));
        shade.setVisibility(over && !small ? View.VISIBLE : View.GONE);
        name.setTextColor(ink);
        line.setTextColor(mid);
        hint.setTextColor(over ? 0xccffffff : getColor(R.color.dim));
        name.setTextSize(over ? 20 : 27);
        face.setVisibility(over && !small ? View.GONE : View.VISIBLE);
        if (s.optBoolean("trial") || locked()) face.sign(R.drawable.i_call);
        else if (them != null && them.optInt("n") == s.optInt("n")) face.set(them);
        for (View v : new View[] {name, line, hint}) if (small) v.setVisibility(View.GONE);
        if (!small) name.setVisibility(View.VISIBLE);
        if (!small) line.setVisibility(View.VISIBLE);
        name.setText(s.optBoolean("trial") ? "Test call" : locked() ? "Somebody" : s.optString("name"));
        says();
        View decor = getWindow().getDecorView();
        int light = dark ? 0 : android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        if (decor.getWindowInsetsController() != null) decor.getWindowInsetsController().setSystemBarsAppearance(light,
            android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);

        knobs.setVisibility(small || incoming || ended ? View.GONE : View.VISIBLE);
        CallSound sound = Calls.sound();
        int kind = sound == null ? CallSound.EAR : sound.kind();
        speaker.icon(kind == CallSound.AIR ? R.drawable.i_air : kind == CallSound.WIRE ? R.drawable.i_phones : R.drawable.i_speaker);
        speaker.setContentDescription("Sound: " + CallSound.name(kind));
        lit(speaker, kind != CallSound.EAR, over);
        picture.icon(wants ? R.drawable.i_video : R.drawable.i_video_off);
        picture.setContentDescription(wants ? "Turn the camera off" : "Turn the camera on");
        lit(picture, wants, over);
        flip.setVisibility(wants ? View.VISIBLE : View.GONE);
        lit(flip, false, over);
        boolean muted = s.optBoolean("muted");
        mute.icon(muted ? R.drawable.i_mic_off : R.drawable.i_mic);
        mute.setContentDescription(muted ? "Turn the microphone on" : "Turn the microphone off");
        lit(mute, muted, over);

        boolean leaves = ended && Calls.leaves(s);
        asks.setVisibility(!small && (incoming || leaves) ? View.VISIBLE : View.GONE);
        String kind2 = incoming ? "answer" + s.optBoolean("video") : leaves ? "leave" : asked;
        if (!kind2.equals(asked)) {
            asked = kind2;
            asks.removeAllViews();
            if (leaves) {
                ask(R.drawable.i_close, "Close", 0xff6b6b6b, () -> Calls.command("call-seen"));
                ask(R.drawable.i_mic, "Voice message", 0xff11604f, () -> Calls.speak(this, s));
            } else ask(R.drawable.i_hang, "Decline", 0xffd23b2c, this::end);
            if (incoming && s.optBoolean("video")) ask(R.drawable.i_call, "Voice only", 0xff11604f, () -> answer(false));
            if (incoming) ask(s.optBoolean("video") ? R.drawable.i_video : R.drawable.i_call, "Answer", 0xff11604f, () -> answer(s.optBoolean("video")));
        }
        for (int i = 0; i < asks.getChildCount(); i++) ((TextView) ((LinearLayout) asks.getChildAt(i)).getChildAt(1)).setTextColor(ink);
        fit();
    }

    /** Lit is the one that is different from how a call usually is. */
    private void lit(Knob k, boolean is, boolean over) {
        if (over) k.paint(is ? 0xf2ffffff : 0x66303030, is ? 0xff0d0d0d : -1);
        else k.paint(getColor(is ? R.color.ink : R.color.on), getColor(is ? R.color.main : R.color.ink));
        k.setSelected(is);
    }

    private void ask(int icon, String words, int color, Runnable tap) {
        LinearLayout c = Look.column(this);
        c.setGravity(Gravity.CENTER_HORIZONTAL);
        Knob k = new Knob(this, icon, words, tap);
        k.paint(color, -1);
        c.addView(k, new LinearLayout.LayoutParams(dp(70), dp(70)));
        TextView t = Look.text(this, words, 14, R.color.ink);
        t.setGravity(Gravity.CENTER);
        t.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        Look.add(c, t, 9);
        asks.addView(c, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
    }

    private final Runnable clock = this::says;

    private void says() {
        root.removeCallbacks(clock);
        String more = "";
        boolean lost = false;
        if (!Calls.is("calling")) tries = 0;
        else {
            if (tries == 0) tries = SystemClock.elapsedRealtime();
            long left = PATIENCE - (SystemClock.elapsedRealtime() - tries);
            lost = left <= 0;
            if (!lost) root.postDelayed(clock, left);
        }
        line.setText(switch (s.optString("state")) {
            case "calling" -> lost ? "Can't reach their phone" : "Calling";
            case "rings" -> "Ringing";
            case "incoming" -> s.optBoolean("trial") ? "This phone rings" : s.optBoolean("video") ? "Video call" : "Voice call";
            case "talking" -> {
                if (since == 0) since = SystemClock.elapsedRealtime() - s.optLong("seconds") * 1000;
                root.postDelayed(clock, 1000 - (SystemClock.elapsedRealtime() - since) % 1000);
                yield Voice.time((SystemClock.elapsedRealtime() - since) / 1000 * 1000);
            }
            default -> s.optBoolean("trial") ? "It works" : switch (s.optString("why")) {
                case "missed" -> s.optBoolean("caller") ? "No answer" : "Missed call";
                case "declined" -> "Declined";
                case "busy" -> "In another call";
                case "failed" -> s.optBoolean("caller") ? "Couldn't reach their phone" : "Not connected";
                default -> "Call ended";
            };
        });
        if (Calls.is("talking")) {
            CallSound sound = Calls.sound();
            if (sound != null && sound.failed) more = "The microphone or the speaker is in use by another app.";
            else if (s.optBoolean("weak")) more = "Weak connection";
            else if (s.optBoolean("their_muted")) more = "Their microphone is off";
        } else if (lost) more = "It may be off or without a network. This goes on trying.";
        else if (Calls.is("over")) {
            more = s.optString("trouble");
            // It came from the server and not from this phone, so it took the way of a real one.
            if (s.optBoolean("trial")) more = s.optLong("late") < 5000 ? "A call would ring like this." : "But it came " + s.optLong("late") / 1000 + " seconds late.";
            if (more.isEmpty() && Calls.leaves(s)) more = "They will see that you called.";
        }
        if (!more.contentEquals(hint.getText())) hint.setText(more);
        hint.setVisibility(more.isEmpty() || small ? View.GONE : View.VISIBLE);
    }

    // -- where everything is

    private boolean flat() { return root.getWidth() > root.getHeight(); }

    private void fit() {
        boolean over = pictured();
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) top.getLayoutParams();
        int h = root.getHeight(), side = dp(24);
        int above = small ? 0 : over ? bars.top + dp(14) : bars.top + Math.round(h * (flat() ? .06f : .13f));
        int face = small ? Math.max(1, Math.min(root.getWidth(), h) * 6 / 10) : dp(flat() ? 72 : 116);
        LinearLayout.LayoutParams f = (LinearLayout.LayoutParams) this.face.getLayoutParams();
        if (f.width != face) {
            f.width = f.height = face;
            this.face.setLayoutParams(f);
        }
        int gravity = small ? Gravity.CENTER : Gravity.TOP;
        if (p.topMargin != above || p.leftMargin != side || p.gravity != gravity) {
            p.gravity = gravity;
            p.setMargins(small ? 0 : side, above, small ? 0 : side, 0);
            top.setLayoutParams(p);
        }
        for (View v : new View[] {knobs, asks}) {
            FrameLayout.LayoutParams k = (FrameLayout.LayoutParams) v.getLayoutParams();
            int below = bars.bottom + dp(flat() ? 14 : v == asks ? 44 : 30);
            if (k.bottomMargin == below) continue;
            k.bottomMargin = below;
            v.setLayoutParams(k);
        }
        // Five of them don't fit next to each other on every screen as large as they should be.
        int room = root.getWidth() - bars.left - bars.right - dp(12), one = room <= 0 ? dp(58) : Math.min(dp(58), room / 5 - dp(4)),
            gap = Math.max(dp(2), Math.min(dp(7), (room / 5 - one) / 2));
        for (int i = 0; i < knobs.getChildCount(); i++) {
            LinearLayout.LayoutParams k = (LinearLayout.LayoutParams) knobs.getChildAt(i).getLayoutParams();
            if (k.width == one && k.leftMargin == gap) continue;
            k.width = k.height = one;
            k.leftMargin = k.rightMargin = gap;
            knobs.getChildAt(i).setLayoutParams(k);
        }
        // Its long side is a fifth of the screen's, whichever way the phone is held.
        int w = root.getWidth(), a = Math.round(Math.max(w, h) * .205f), b = a * 9 / 16;
        boolean up = !flat();
        FrameLayout.LayoutParams o = (FrameLayout.LayoutParams) ownBox.getLayoutParams();
        if (w > 0 && (o.width != (up ? b : a) || o.height != (up ? a : b))) {
            o.width = up ? b : a;
            o.height = up ? a : b;
            ownBox.setLayoutParams(o);
            if (x.target() <= 1) {
                left = false;
                low = false;
            }
            corner(false);
        }
        own.post(this::mirror);
        fill();
        place();
    }

    /** One's own picture always comes the way the phone is when it is held upright. */
    private void mirror() {
        int r = getDisplay() == null ? 0 : getDisplay().getRotation(), w = own.getWidth(), h = own.getHeight();
        if (w == 0) return;
        Matrix m = new Matrix();
        if (r != 0) {
            m.postTranslate(-w / 2f, -h / 2f);
            boolean across = r % 2 == 1;
            if (across) m.postScale(h / (float) w, w / (float) h);
            m.postRotate(-90 * r);
            m.postTranslate(w / 2f, h / 2f);
        }
        own.setTransform(m);
    }

    /** The other one fills the screen if not too much is cut off by that, and is seen whole otherwise. */
    private void fill() {
        int w = root.getWidth(), h = root.getHeight();
        if (w == 0 || wide == 0) return;
        boolean across = turn % 2 == 1;
        float pw = across ? tall : wide, ph = across ? wide : tall;
        float in = Math.min(w / pw, h / ph), out = Math.max(w / pw, h / ph), f = in / out > .62f ? out : in;
        Matrix m = new Matrix();
        m.postTranslate(-w / 2f, -h / 2f);
        m.postScale(wide * f / w, tall * f / h);
        m.postRotate(90 * Math.max(0, turn));
        m.postTranslate(w / 2f, h / 2f);
        theirs.setTransform(m);
        theirs.invalidate();
    }

    private float[] corner() {
        int gap = dp(14);
        float l = bars.left + gap, r = root.getWidth() - bars.right - gap - ownBox.getLayoutParams().width;
        float t = bars.top + gap, b = root.getHeight() - bars.bottom - gap - ownBox.getLayoutParams().height - (knobs.getAlpha() > .5f && knobs.getVisibility() == View.VISIBLE
            ? knobs.getHeight() + dp(24) : 0);
        return new float[] {left ? l : r, low ? b : t};
    }

    private void corner(boolean moves) {
        float[] to = corner();
        if (moves) {
            x.go(to[0]);
            y.go(to[1]);
        } else {
            x.set(to[0]);
            y.set(to[1]);
        }
    }

    private void place() {
        if (ownBox == null || root.getWidth() == 0) return;
        float v = settle.now(), w = ownBox.getLayoutParams().width, h = ownBox.getLayoutParams().height;
        float full = Math.max(root.getWidth() / w, root.getHeight() / h), f = full + (1 - full) * v;
        float x0 = (root.getWidth() - w) / 2, y0 = (root.getHeight() - h) / 2;
        ownBox.setScaleX(f);
        ownBox.setScaleY(f);
        ownBox.setTranslationX(x0 + (x.now() - x0) * v);
        ownBox.setTranslationY(y0 + (y.now() - y0) * v);
        ownBox.setElevation(0);
        ownBox.invalidateOutline();
    }

    /** It goes with the finger, and into the corner that it is thrown at. */
    private final class Drag implements View.OnTouchListener {
        private float dx, dy, sx, sy;
        private VelocityTracker pace;

        @SuppressLint("ClickableViewAccessibility") @Override public boolean onTouch(View v, MotionEvent m) {
            if (settle.target() < 1) return false;
            if (pace == null) pace = VelocityTracker.obtain();
            MotionEvent raw = MotionEvent.obtain(m);
            raw.setLocation(m.getRawX(), m.getRawY());
            pace.addMovement(raw);
            raw.recycle();
            switch (m.getActionMasked()) {
                case MotionEvent.ACTION_DOWN -> {
                    dx = m.getRawX() - x.now();
                    dy = m.getRawY() - y.now();
                    sx = m.getRawX();
                    sy = m.getRawY();
                }
                case MotionEvent.ACTION_MOVE -> {
                    x.set(m.getRawX() - dx);
                    y.set(m.getRawY() - dy);
                }
                case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    pace.computeCurrentVelocity(1000);
                    float vx = pace.getXVelocity(), vy = pace.getYVelocity();
                    pace.recycle();
                    pace = null;
                    if (Math.hypot(m.getRawX() - sx, m.getRawY() - sy) < dp(6)) {
                        root.performClick();
                        return true;
                    }
                    left = x.now() + vx * .18f + v.getWidth() / 2f < root.getWidth() / 2f;
                    low = y.now() + vy * .18f + v.getHeight() / 2f > root.getHeight() / 2f;
                    float[] to = corner();
                    x.go(to[0], vx, null);
                    y.go(to[1], vy, null);
                }
                default -> { }
            }
            return true;
        }
    }

    // -- the controls come and go

    private boolean hides() { return Calls.is("talking") && theirs.getVisibility() == View.VISIBLE; }

    private final Runnable away = () -> { if (hides()) show(false); };

    private void fades() {
        root.removeCallbacks(away);
        // Android's settings can ask for more time to press something.
        root.postDelayed(away, getSystemService(AccessibilityManager.class).getRecommendedTimeoutMillis(4500, AccessibilityManager.FLAG_CONTENT_CONTROLS));
    }

    private void show(boolean is) {
        root.removeCallbacks(away);
        // Somebody who uses the screen reader can't look for something that is gone.
        boolean reads = getSystemService(AccessibilityManager.class).isTouchExplorationEnabled();
        if (is && hides() && !reads) fades();
        float to = is || reads ? 1 : 0;
        for (View v : new View[] {knobs, top, shade}) {
            v.animate().cancel();
            v.animate().alpha(to).setDuration(Look.moves() ? 220 : 0).setInterpolator(Look.EASE);
        }
        for (int i = 0; i < knobs.getChildCount(); i++) knobs.getChildAt(i).setClickable(to == 1);
        knobs.post(() -> { if (settle.target() == 1) corner(true); });
    }

    // -- what can be done

    private void end() { Calls.command("call-end"); }

    private void answer(boolean video) {
        wants = video && Calls.has(this, Manifest.permission.CAMERA);
        decided = true;
        if (!Calls.has(this, Manifest.permission.RECORD_AUDIO)) {
            requestPermissions(video ? new String[] {Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA}
                : new String[] {Manifest.permission.RECORD_AUDIO}, ANSWER);
            return;
        }
        Calls.command("call-answer");
        if (locked()) drawn = 0;
    }

    private void pictures() {
        if (wants) wants = false;
        else if (Calls.has(this, Manifest.permission.CAMERA)) wants = true;
        else {
            requestPermissions(new String[] {Manifest.permission.CAMERA}, PICTURE);
            return;
        }
        // Android lets the service go on using the camera only if it was told while the page is there.
        Calls.CallStay.begin(this);
        call(s);
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        if (request == ANSWER && Calls.has(this, Manifest.permission.RECORD_AUDIO)) answer(s.optBoolean("video"));
        else if (request == PICTURE && Calls.has(this, Manifest.permission.CAMERA)) pictures();
        else hint.setText(request == ANSWER ? "Without the microphone nobody would hear you." : "The app may not use the camera.");
        hint.setVisibility(View.VISIBLE);
    }

    private void speakers() {
        CallSound sound = Calls.sound();
        if (sound == null) return;
        java.util.List<Integer> all = sound.kinds();
        if (all.size() < 2) return;
        if (all.size() == 2) {
            sound.choose(all.get(1 - Math.max(0, all.indexOf(sound.kind()))));
            return;
        }
        android.widget.PopupMenu m = new android.widget.PopupMenu(this, speaker);
        for (int k : all) m.getMenu().add(0, k, k, CallSound.name(k)).setCheckable(true).setChecked(k == sound.kind());
        m.setOnMenuItemClickListener(i -> {
            sound.choose(i.getItemId());
            return true;
        });
        m.show();
    }

    private void films(boolean on) {
        boolean may = on && !stopped;
        if (may && camera == null) {
            ownBox.setVisibility(View.VISIBLE);
            Look.rise(own, 0);
            camera = new CallCamera(this, () -> {
                wants = false;
                call(s);
                hint.setText("The camera is in use by another app.");
                hint.setVisibility(View.VISIBLE);
            });
            if (own.isAvailable()) camera.own(own.getSurfaceTexture());
            if (Calls.sound() != null) Calls.sound().video();
        } else if (!may && camera != null) {
            camera.end();
            camera = null;
            // The surface went with it, so the next time there is a new one.
            ownBox.removeView(own);
            ownBox.addView(own, all());
            ownBox.setVisibility(View.GONE);
        }
    }

    // -- in the corner of other apps

    private PictureInPictureParams small() {
        boolean across = turn % 2 == 1;
        int w = across ? tall : wide, h = across ? wide : tall;
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
        b.setAspectRatio(w == 0 || h == 0 ? new Rational(9, 16) : new Rational(Math.max(w, h * 10 / 23), Math.max(h, w * 10 / 23)));
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(hides()).setSeamlessResizeEnabled(true);
        return b.build();
    }

    @Override protected void onUserLeaveHint() { if (Build.VERSION.SDK_INT < 31 && hides()) enterPictureInPictureMode(small()); }

    @Override public void onBackPressed() {
        if (Calls.is("incoming")) return;
        if (hides()) enterPictureInPictureMode(small());
        else if (!moveTaskToBack(true)) super.onBackPressed();
    }

    @Override public void onPictureInPictureModeChanged(boolean is, Configuration c) {
        super.onPictureInPictureModeChanged(is, c);
        small = is;
        ownBox.setVisibility(is || camera == null ? View.GONE : View.VISIBLE);
        paint();
        show(!is);
        // Closed with the cross, and not opened again.
        if (!is && stopped) films(false);
    }

    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        paint();
    }

    @Override protected void onStart() {
        super.onStart();
        stopped = false;
        Calls.page = true;
        if (Calls.is("talking") || Calls.is("calling") || Calls.is("rings")) Calls.CallStay.begin(this);
        call(Calls.now());
    }

    /** Nobody is filmed who doesn't see that they are. */
    @Override protected void onStop() {
        super.onStop();
        stopped = true;
        Calls.page = false;
        films(false);
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        Calls.leave(this);
        root.removeCallbacks(clock);
        root.removeCallbacks(away);
        films(false);
    }
}
