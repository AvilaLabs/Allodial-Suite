package org.avilalabs.allodialmessages;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.Matrix;
import android.graphics.Outline;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Rational;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.TextureView;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewGroup;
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
    private LinearLayout knobs, asks;
    private CallRoom top;
    private TextView name, line, hint, zoom;
    /** Something to decide during the call: a second one, a camera, going on. */
    private LinearLayout offer;
    private String offered = "", of = "", second = "";
    /** Their picture is only shown, and only sent, once somebody here wants to see it. In a video call that is from the beginning. */
    private boolean agreed;
    private int seen = -1;
    private float near = 1;
    private ScaleGestureDetector pinch;
    private Knob speaker, picture, flip, mute, together;
    private CallFun fun;
    private CallPhoto photo;
    /** The app has the camera and their picture now, for a game. */
    private boolean handed;
    /** The other one draws on one's own picture, so that one fills the screen and theirs is the small one. */
    private boolean swapped;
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
        CallFaults.read(this);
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
        pinch = new ScaleGestureDetector(this, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override public boolean onScale(ScaleGestureDetector d) {
                if (camera == null) return false;
                zoom(near * d.getScaleFactor());
                return true;
            }
        });
        Calls.shows = this;
        if (!Calls.any() && !begins(getIntent())) {
            finish();
            return;
        }
        Calls.see(this);
        asked(getIntent());
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (!Calls.any()) begins(i);
        asked(i);
    }

    /** Calling back from the notification of a missed call. If something is missing for it, the conversation is opened instead. */
    private boolean begins(Intent i) {
        if (!"back".equals(i.getAction())) return false;
        i.setAction("");
        int n = i.getIntExtra("n", 0);
        if (Calls.back(this, n, i.getBooleanExtra("video", false))) return true;
        startActivity(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", n).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return false;
    }

    private void asked(Intent i) {
        if ("swap".equals(i.getAction())) {
            i.setAction("");
            Calls.command("call-swap", 0);
        }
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
        fun = new CallFun(this);
        fun.ink.over(new Drawn());
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (r - l != or - ol || b - t != ob - ot) v.post(this::fit);
        });
        root.setOnClickListener(v -> {
            if (fun.open()) fun.close();
            else show(knobs.getAlpha() < .5f || !hides());
        });
        root.setOnTouchListener((v, m) -> {
            pinch.onTouchEvent(m);
            // The second finger of a pinch isn't a tap.
            return pinch.isInProgress();
        });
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
                Gauge.seen.rests();
            }

            /** Now it really is on the screen. */
            @Override public void onSurfaceTextureUpdated(SurfaceTexture t) {
                if (theirs.getVisibility() != View.VISIBLE) return;
                Gauge.seen.beat();
                CallLog log = CallLog.now;
                if (log != null) log.seen(t.getTimestamp());
            }
        });
        theirs.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), dp(18)); }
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
        root.addView(fun.ink, all());
        for (Sky k : fun.skies) root.addView(k, all());

        LinearLayout middle = Look.column(this);
        middle.setGravity(Gravity.CENTER_HORIZONTAL);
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
        offer = Look.column(this);
        offer.setGravity(Gravity.CENTER_HORIZONTAL);
        offer.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        offer.setVisibility(View.GONE);
        Look.add(middle, offer, 16);
        top = new CallRoom(this, middle, face);
        root.addView(top, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        knobs = Look.row(this);
        knobs.setGravity(Gravity.CENTER);
        together = knob(knobs, R.drawable.i_spark, "React, play, take a photo or draw", fun::tap);
        speaker = knob(knobs, R.drawable.i_speaker, "Speaker", this::speakers);
        picture = knob(knobs, R.drawable.i_video, "Camera", this::pictures);
        flip = knob(knobs, R.drawable.i_flip, "Switch camera", this::flips);
        mute = knob(knobs, R.drawable.i_mic, "Microphone", () -> Calls.command("call-mute", s.optBoolean("muted") ? 0 : 1));
        knob(knobs, R.drawable.i_hang, "Hang up", this::end).paint(0xffd23b2c, -1);
        if (CallLog.wanted(this)) logs();
        root.addView(knobs, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        zoom = Look.weight(Look.text(this, "", 14, R.color.ink), 600);
        zoom.setTextColor(-1);
        zoom.setGravity(Gravity.CENTER);
        zoom.setVisibility(View.GONE);
        Look.press(zoom, Look.round(0x66303030, dp(24)), dp(24), () -> zoom(near < 1.95f ? 2 : 1));
        zoom.setAccessibilityDelegate(Look.BUTTON);
        root.addView(zoom, new FrameLayout.LayoutParams(dp(48), dp(48), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));

        root.addView(fun.tray, new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
        root.addView(fun.words, new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));

        asks = Look.row(this);
        asks.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        root.addView(asks, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        photo = new CallPhoto(this);
        root.addView(photo.box, new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));
    }

    /** The numbers in large letters, for a test in which every picture is written down. */
    private void logs() {
        TextView t = Look.text(this, "", 22, R.color.ink);
        t.setTextColor(0xffffffff);
        t.setBackgroundColor(0x99000000);
        t.setPadding(dp(10), dp(6), dp(10), dp(6));
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.START | Gravity.CENTER_VERTICAL);
        p.setMarginStart(dp(10));
        root.addView(t, p);
        Runnable again = new Runnable() {
            @Override public void run() {
                CallLog log = CallLog.now;
                t.setVisibility(log == null || small ? View.GONE : View.VISIBLE);
                if (log != null) t.setText(log.large());
                if (!isDestroyed()) t.postDelayed(this, 1000);
            }
        };
        t.postDelayed(again, 1000);
    }

    /** During such a test a press on volume down says that the picture stood still. */
    @Override public boolean onKeyDown(int key, android.view.KeyEvent e) {
        if (key != android.view.KeyEvent.KEYCODE_VOLUME_DOWN || CallLog.now == null) return super.onKeyDown(key, e);
        if (e.getRepeatCount() == 0) {
            CallLog.tell("froze");
            root.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS);
        }
        return true;
    }

    private static FrameLayout.LayoutParams all() { return new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT); }

    abstract static class Place implements TextureView.SurfaceTextureListener {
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
        if (talking && CallFaults.now("steady")) Calls.command("call-steady", 1);
        if (!now.has("state")) {
            finish();
            return;
        }
        if (!now.optString("id").equals(of)) other(now);
        person(now);
        if (now.optBoolean("video") && !incoming) agreed = true;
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
        else films(wants && !incoming && !now.optBoolean("held"));
        boolean waits = now.optBoolean("held") || now.optBoolean("their_held"), sees = !handed && talking && agreed && !waits && now.optBoolean("their_picture") && !now.optBoolean("their_waits");
        if (waits) Gauge.sent.rests();
        if (sees && theirs.getVisibility() != View.VISIBLE) {
            theirs.setAlpha(1);
            theirs.setVisibility(View.VISIBLE);
            if (Calls.sound() != null) Calls.sound().video();
        } else if (!sees && theirs.getVisibility() == View.VISIBLE) {
            theirs.setVisibility(View.GONE);
            Gauge.seen.rests();
            if (CallLog.now != null) CallLog.now.rests();
        }
        if (turn != now.optInt("their_turn")) {
            turn = now.optInt("their_turn");
            fill();
        }
        offers();
        if (camera != null) {
            camera.little = talking && sees && !swapped;
            camera.rests(rests());
        }
        mine();
        fun.call(now);
        photo.call(now);
        arranges();
        paint();
        show(true);
        tells();
    }

    /** Another call is in front now, and nothing of the last one goes on in it. */
    private void other(JSONObject now) {
        boolean first = of.isEmpty();
        of = now.optString("id");
        seen = -1;
        if (first) return;
        decided = wants = agreed = wasTalking = false;
        turn = -1;
        since = tries = 0;
        films(false);
        theirs.setVisibility(View.GONE);
        fun.end();
        if (decoder != null) decoder.anew();
        // It was answered or taken back here, and without the camera.
        if (Calls.is("talking")) decided = true;
    }

    // -- what two do together

    /** A game opens in the app, with both pictures at its top, and the call goes on. */
    void plays() {
        int n = s.optInt("n");
        if (n == 0 || !Calls.is("talking")) return;
        fun.end();
        photo.away();
        CallFaces.hand(of, camera != null, agreed);
        handed = true;
        // Both are free before the app takes them.
        films(false);
        theirs.setVisibility(View.GONE);
        // Out and in again: its surface goes, and the decoder with it. The next time there is a new one.
        int at = root.indexOfChild(theirs);
        root.removeView(theirs);
        root.addView(theirs, at);
        // Or this page would go into the small window when the app comes.
        tells();
        startActivity(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", n).putExtra("play", true)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION));
    }

    boolean pictured() { return theirs.getVisibility() == View.VISIBLE || camera != null && ownBox.getVisibility() == View.VISIBLE; }

    /** The sheet has opened or closed. */
    void funChanged() {
        arranges();
        paint();
        show(true);
    }

    void asksPhoto() {
        fun.close();
        photo.ask();
    }

    /** Whether somebody looks at this page, so that they can be asked and see a count. */
    boolean answers() { return !stopped && !small && !handed && Calls.is("talking") && !s.optBoolean("held") && !s.optBoolean("their_held"); }

    boolean filming() { return camera != null && !rests(); }

    /** Also while theirs rests for a moment: the camera is meant to be on. */
    boolean theirCamera() { return s.optBoolean("their_picture") || s.optBoolean("their_waits"); }

    boolean caller() { return s.optBoolean("caller"); }

    void still(java.util.function.Consumer<android.graphics.Bitmap> then) {
        if (camera != null) camera.still(then);
    }

    void tells(String words) { fun.tells(words); }

    void small(int what, byte[] b) {
        // Also while nobody looks: a question is answered with no then.
        if (what == CallPhoto.PHOTO) {
            photo.came(b);
            return;
        }
        if (stopped || small || !Calls.is("talking") || s.optBoolean("held") || s.optBoolean("their_held")) return;
        if (what == CallFun.REACTION) fun.came(b);
        // Only on a picture that is there.
        // Without points it takes something away, which is always right.
        if (what == CallFun.DRAWING && b.length > 0 && (b.length == 3 || (b[0] == 1 ? camera != null : theirs.getVisibility() == View.VISIBLE))) fun.ink.came(b);
    }

    /** Which picture is large, after what is drawn or what is there has changed. */
    private void arranges() {
        boolean seen = theirs.getVisibility() == View.VISIBLE, mine = camera != null && ownBox.getVisibility() == View.VISIBLE;
        if (!seen) fun.ink.clear(false);
        if (camera == null) fun.ink.clear(true);
        // Not while you draw yourself: the picture would move away under your finger.
        boolean is = seen && mine && !fun.drawing() && fun.ink.theirs(true);
        if (is != swapped) {
            swapped = is;
            if (camera != null) camera.little = !is && seen;
            lays();
            fill();
        }
        settle.go(Calls.is("talking") && seen && !swapped ? 1 : 0);
        place();
    }

    /** Where their picture is: all of the screen, or the corner that one's own is in otherwise. */
    private void lays() {
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) theirs.getLayoutParams(), o = (FrameLayout.LayoutParams) ownBox.getLayoutParams();
        float[] to = swapped ? corner() : new float[2];
        int w = swapped ? o.width : LayoutParams.MATCH_PARENT, h = swapped ? o.height : LayoutParams.MATCH_PARENT;
        theirs.setTranslationX(to[0]);
        theirs.setTranslationY(to[1]);
        // It is drawn after one's own picture then, though it was there first.
        ownBox.setTranslationZ(swapped ? -1 : 0);
        theirs.setClipToOutline(swapped);
        if (p.width == w && p.height == h) return;
        p.width = w;
        p.height = h;
        theirs.setLayoutParams(p);
    }

    /** Where the two pictures are, and how a point of a picture is one of the screen. */
    private final class Drawn implements CallInk.Pictures {
        private final RectF r = new RectF();

        /** The box in which one of them is seen. */
        private boolean box(boolean mine, RectF to) {
            if (mine) {
                if (camera == null || ownBox.getVisibility() != View.VISIBLE || ownBox.getWidth() == 0) return false;
                float f = ownBox.getScaleX(), w = ownBox.getWidth(), h = ownBox.getHeight();
                float x = ownBox.getTranslationX() + w / 2, y = ownBox.getTranslationY() + h / 2;
                to.set(x - w * f / 2, y - h * f / 2, x + w * f / 2, y + h * f / 2);
                return true;
            }
            if (theirs.getVisibility() != View.VISIBLE || wide == 0) return false;
            ViewGroup.LayoutParams p = theirs.getLayoutParams();
            float x = theirs.getTranslationX(), y = theirs.getTranslationY();
            to.set(x, y, x + (swapped ? p.width : root.getWidth()), y + (swapped ? p.height : root.getHeight()));
            return true;
        }

        /** All of the picture, of which the screen may show only a part. */
        private boolean whole(boolean mine, RectF to) {
            if (!box(mine, to)) return false;
            if (!mine) {
                float pw = turn % 2 == 1 ? tall : wide, ph = turn % 2 == 1 ? wide : tall;
                float in = Math.min(to.width() / pw, to.height() / ph), out = Math.max(to.width() / pw, to.height() / ph), f = in / out > .62f ? out : in;
                float x = to.centerX(), y = to.centerY();
                to.set(x - pw * f / 2, y - ph * f / 2, x + pw * f / 2, y + ph * f / 2);
            }
            return true;
        }

        /** Whether one's own picture is the one that fills the screen. */
        private boolean large() { return swapped || theirs.getVisibility() != View.VISIBLE; }

        /** Whether there is a second one in the corner. It is the one that doesn't fill the screen, and it lies on the other. */
        private boolean corner() { return theirs.getVisibility() == View.VISIBLE && box(!large(), r); }

        @Override public int under(float x, float y) {
            boolean large = large();
            if (corner() && r.contains(x, y)) return large ? 0 : 1;
            return whole(large, r) && r.contains(x, y) ? large ? 1 : 0 : -1;
        }

        @Override public boolean clip(Canvas c, boolean mine) {
            if (!box(mine, r)) return false;
            c.clipRect(r);
            if (mine == large() && corner()) c.clipOutRect(r);
            return true;
        }

        /** Turns a point clockwise by quarters, in a picture that is 1 wide and high. */
        private void turns(float[] p, int quarters) {
            for (int k = quarters & 3; k > 0; k--) {
                float x = p[0];
                p[0] = 1 - p[1];
                p[1] = x;
            }
        }

        @Override public void toScreen(boolean mine, float[] p) {
            if (mine && camera != null) {
                // Back to the way the camera made it, mirrored like a mirror if it looks at you, and as the screen is turned.
                turns(p, -camera.turned());
                if (camera.isFront()) p[0] = 1 - p[0];
                turns(p, -(getDisplay() == null ? 0 : getDisplay().getRotation()));
            }
            if (!whole(mine, r)) return;
            p[0] = r.left + p[0] * r.width();
            p[1] = r.top + p[1] * r.height();
        }

        @Override public void toPicture(boolean mine, float[] p) {
            if (!whole(mine, r)) return;
            p[0] = Look.clamp((p[0] - r.left) / r.width(), 0, 1);
            p[1] = Look.clamp((p[1] - r.top) / r.height(), 0, 1);
            if (mine && camera != null) {
                turns(p, getDisplay() == null ? 0 : getDisplay().getRotation());
                if (camera.isFront()) p[0] = 1 - p[0];
                turns(p, camera.turned());
            }
        }

        @Override public float across(boolean mine) { return whole(mine, r) ? r.width() : 0; }

        @Override public void changed() {
            arranges();
            paint();
        }
    }

    // -- what there is to decide

    private void offers() {
        JSONObject x = s.optJSONObject("side");
        boolean talking = Calls.is("talking"), comes = talking && x != null && x.optString("state").equals("incoming");
        String who = Calls.short_(s), them = x == null ? "" : Calls.who(x);
        String kind = Calls.is("incoming") ? s.optBoolean("trial") || locked() || s.optBoolean("quiet") && Calls.who(s).equals("Someone") ? "" : "words"
            : comes ? "second" : !talking ? "" : s.optBoolean("held") ? "held"
            : s.optBoolean("their_picture") && !agreed ? "picture" : x != null && x.optString("state").equals("talking") ? "beside" : "";
        String key = kind + who + them;
        if (key.equals(offered)) return;
        offered = key;
        offer.removeAllViews();
        switch (kind) {
            case "words" -> pill("Decline with a message", this::words);
            case "second" -> {
                says(them + (x.optBoolean("video") ? " is calling, with video" : " is calling"));
                pill("Hold and answer", () -> Calls.command("call-swap", 0));
                pill("End and answer", () -> Calls.command("call-swap", 1));
                pill("Decline", () -> Calls.command("call-side-end"));
            }
            case "held" -> pill("Go on", () -> Calls.command("call-hold", 0));
            case "picture" -> {
                says(who + " has turned on the camera");
                pill("Watch", () -> agrees(false));
                pill("Turn on my camera", () -> agrees(true));
            }
            case "beside" -> {
                says(them + " is on hold");
                pill("Switch", () -> Calls.command("call-swap", 0));
            }
            default -> { }
        }
        if (comes && !second.equals(x.optString("id"))) {
            second = x.optString("id");
            if (small) return;
            Look.thump(root);
        }
    }

    private void says(String words) {
        TextView t = Look.weight(Look.text(this, words, 16, R.color.ink), 550);
        t.setGravity(Gravity.CENTER);
        Look.add(offer, t, 0);
    }

    /** One below the other, since large letters don't fit next to each other. */
    private void pill(String words, Runnable tap) {
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        q.topMargin = dp(offer.getChildCount() == 0 ? 0 : 9);
        offer.addView(Look.pill(this, Look.SOFT, words, tap), q);
    }

    private void agrees(boolean both) {
        agreed = true;
        if (both && !wants) pictures();
        call(s);
    }

    /** What is sent in the place of answering. */
    private void words() {
        android.widget.PopupMenu m = new android.widget.PopupMenu(this, offer, Gravity.CENTER_HORIZONTAL);
        String[] all = {"I can't talk now. What is it?", "I'll call you back.", "I'm on my way."};
        for (String w : all) m.getMenu().add(w);
        m.getMenu().add("Other message…");
        m.setOnMenuItemClickListener(i -> {
            int n = s.optInt("n");
            String w = String.valueOf(i.getTitle());
            end();
            if (java.util.Arrays.asList(all).contains(w)) new Thread(() -> {
                try {
                    // It goes after the time that was chosen for this conversation, like all others.
                    JSONObject p = Person.find(Core.json("state"), n);
                    Core.json("write", n, w, "", 0, p == null ? 0 : p.optInt("gone"));
                } catch (Core.Problem e) {
                    Calls.MAIN.post(() -> android.widget.Toast.makeText(getApplicationContext(), "The message couldn't be sent.", android.widget.Toast.LENGTH_LONG).show());
                }
            }, "words").start();
            else startActivity(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", n).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        });
        m.show();
    }

    // -- the camera

    boolean films() { return camera != null; }

    boolean isSmall() { return small; }

    void flips() {
        if (camera == null) return;
        camera.flip();
        near = 1;
        paint();
    }

    private void zoom(float to) {
        if (camera == null) return;
        near = Math.max(camera.least(), Math.min(camera.most(), to));
        camera.zoom(near);
        zooms();
    }

    private void zooms() {
        boolean is = camera != null && !small && (!camera.isFront() || near != 1) && knobs.getVisibility() == View.VISIBLE;
        zoom.setVisibility(is ? View.VISIBLE : View.GONE);
        String t = near == Math.round(near) ? Math.round(near) + "\u00d7" : String.format(java.util.Locale.getDefault(), "%.1f\u00d7", near);
        zoom.setText(t);
        zoom.setContentDescription("Zoom " + t);
    }

    /** How large their picture is here. They needn't send more, and nothing at all if nobody looks. */
    private void sees() { sees(false); }

    private final Runnable less = () -> sees(true);

    private void sees(boolean now) {
        root.removeCallbacks(less);
        if (handed || !Calls.is("talking")) return;
        int is = stopped || !agreed ? 0 : Math.min(root.getWidth(), root.getHeight());
        if (is == 0 && !stopped && agreed || is == seen) return;
        // Their encoder begins again with another size. That would fall into the moment in which the page becomes the small window.
        if (is > 0 && is < seen && !now) {
            root.postDelayed(less, 2000);
            return;
        }
        seen = is;
        Calls.command("call-sees", is);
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
    private boolean locked() { return Calls.is("incoming") && Calls.who(s).equals("Someone"); }


    void paint() {
        if (root == null || of.isEmpty()) return;
        boolean over = pictured(), incoming = Calls.is("incoming"), ended = Calls.is("over"), talking = Calls.is("talking"), dark = over || !Look.light(this);
        int ink = over ? -1 : getColor(R.color.ink), mid = over ? 0xe0ffffff : getColor(R.color.mid);
        root.setBackgroundColor(over ? 0xff000000 : getColor(R.color.main));
        shade.setVisibility(over && !small ? View.VISIBLE : View.GONE);
        name.setTextColor(ink);
        line.setTextColor(mid);
        hint.setTextColor(over ? 0xccffffff : getColor(R.color.dim));
        name.setTextSize(over ? 20 : 27);
        face.setVisibility(over ? View.GONE : View.VISIBLE);
        if (s.optBoolean("trial") || locked()) face.sign(R.drawable.i_call);
        else if (them != null && them.optInt("n") == s.optInt("n")) face.set(them);
        offer.setVisibility(small || offer.getChildCount() == 0 ? View.GONE : View.VISIBLE);
        if (offer.getChildCount() > 1 && offer.getChildAt(0) instanceof TextView t && !t.isClickable()) t.setTextColor(ink);
        for (View v : new View[] {name, line, hint}) if (small) v.setVisibility(View.GONE);
        if (!small) name.setVisibility(View.VISIBLE);
        if (!small) line.setVisibility(View.VISIBLE);
        name.setText(s.optBoolean("trial") ? "Test call" : locked() ? "Someone" : s.optString("name"));
        says();
        View decor = getWindow().getDecorView();
        int light = dark ? 0 : android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        if (decor.getWindowInsetsController() != null) decor.getWindowInsetsController().setSystemBarsAppearance(light,
            android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);

        knobs.setVisibility(small || incoming || ended ? View.GONE : View.VISIBLE);
        CallSound sound = Calls.sound();
        Route.Way way = sound == null ? null : sound.way();
        speaker.icon(way == null ? R.drawable.i_speaker : icon(way));
        speaker.setContentDescription("Sound: " + (way == null ? "Phone" : way.title()));
        lit(speaker, way != null && way.kind() != Route.Kind.EAR, over);
        boolean waits = s.optBoolean("held") || s.optBoolean("their_held");
        together.setVisibility(talking && !waits ? View.VISIBLE : View.GONE);
        lit(together, fun.open(), over);
        zooms();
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
        String row = incoming ? "answer" + s.optBoolean("video") : leaves ? "leave" : asked;
        if (!row.equals(asked)) {
            asked = row;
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

    private static int icon(Route.Way w) {
        return switch (w.kind()) {
            case WIRE -> R.drawable.i_phones;
            case AIR, AID, CAR, WATCH -> R.drawable.i_air;
            default -> R.drawable.i_speaker;
        };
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
                if (s.optBoolean("held") || s.optBoolean("their_held")) yield "On hold";
                if (s.optBoolean("gone")) yield "Reconnecting";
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
        if (Calls.is("talking") && !s.optBoolean("held") && !s.optBoolean("their_held") && !s.optBoolean("gone")) {
            String who = Calls.short_(s);
            if (fun.drawing()) line.setText(fun.ink.onOwn() || theirs.getVisibility() != View.VISIBLE ? "Drawing on yourself" : "Drawing on " + who);
            else if (fun.ink.theirs(false)) line.setText(who + " is drawing" + (fun.ink.theirs(true) ? " on you" : ""));
        }
        if (Calls.is("talking")) {
            CallSound sound = Calls.sound();
            if (sound != null && sound.failed) more = "The microphone or the speaker is in use by another app.";
            else if (s.optBoolean("held")) more = "They can’t see or hear you.";
            else if (s.optBoolean("their_held")) more = Calls.short_(s) + " will be back.";
            else if (s.optBoolean("gone")) more = "Reconnecting…";
            else if (rests() && camera != null || s.optBoolean("their_waits") && s.optBoolean("their_picture")) more = "Your phone is "
                + "busy. "
                + (camera == null ? "Their video is paused" : s.optBoolean("their_waits") && s.optBoolean("their_picture") ? "The pictures wait" : "Your video is paused") + ", so that the voice goes on.";
            else if (s.optBoolean("narrow") && camera != null) more = "Your connection is too slow for video. Audio still works.";
            else if (s.optBoolean("their_busy")) more = "Their phone is busy. Their video will come back.";
            else if (s.optBoolean("their_narrow")) more = "Their connection is too slow for video.";
            else if (s.optBoolean("weak")) more = "Weak connection";
            else if (s.optBoolean("their_weak")) more = "Their connection is weak";
            else if (sound != null && sound.lost()) more = "Hold the phone to your ear or turn on the speaker.";
            else if (s.optBoolean("their_muted")) more = "Their microphone is off";
        } else if (lost) more = "Their phone may be off or offline. Still trying.";
        else if (Calls.is("over")) {
            more = s.optString("trouble");
            // It came from the server and not from this phone, so it took the way of a real one.
            if (s.optBoolean("trial")) more = s.optLong("late") < 5000 ? "This is how a call rings." : "But it came " + s.optLong("late") / 1000 + " seconds late.";
            if (more.isEmpty() && Calls.leaves(s)) more = "They\'ll see that you called.";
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
        // They don't fit next to each other on every screen as large as they should be.
        int shown = 0;
        for (int i = 0; i < knobs.getChildCount(); i++) if (knobs.getChildAt(i).getVisibility() == View.VISIBLE) shown++;
        int each = (root.getWidth() - bars.left - bars.right - dp(12)) / Math.max(5, shown), one = each <= 0 ? dp(58) : Math.min(dp(58), each - dp(4)),
            gap = Math.max(dp(2), Math.min(dp(7), (each - one) / 2));
        int keys = one + dp(flat() ? 14 : 30);
        if (asks.getVisibility() == View.VISIBLE) {
            asks.measure(View.MeasureSpec.makeMeasureSpec(root.getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.UNSPECIFIED);
            keys = asks.getMeasuredHeight() + dp(flat() ? 14 : 44);
        }
        int above = small ? 0 : bars.top + dp(14), below_ = small ? 0 : bars.bottom + keys + dp(10), gravity = small ? Gravity.CENTER : Gravity.TOP;
        top.wants(small || over ? 0 : Math.max(0, Math.round(h * (flat() ? .06f : .13f)) - dp(14)),
            small ? Math.max(1, Math.min(root.getWidth(), h) * 6 / 10) : dp(flat() ? 72 : 116));
        if (p.topMargin != above || p.bottomMargin != below_ || p.leftMargin != (small ? 0 : side) || p.gravity != gravity) {
            p.gravity = gravity;
            p.setMargins(small ? 0 : side, above, small ? 0 : side, below_);
            top.setLayoutParams(p);
        }
        FrameLayout.LayoutParams z = (FrameLayout.LayoutParams) zoom.getLayoutParams();
        int over_ = bars.bottom + dp(flat() ? 82 : 104);
        if (z.bottomMargin != over_) {
            z.bottomMargin = over_;
            zoom.setLayoutParams(z);
        }
        for (View v : new View[] {knobs, asks}) {
            FrameLayout.LayoutParams k = (FrameLayout.LayoutParams) v.getLayoutParams();
            int below = bars.bottom + dp(flat() ? 14 : v == asks ? 44 : 30);
            if (k.bottomMargin == below) continue;
            k.bottomMargin = below;
            v.setLayoutParams(k);
        }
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
        // The words don't run under the small picture in a corner above them. As much is left free on the other side, so that they stay in the middle.
        boolean beside = over && !small && !low && (camera != null && ownBox.getVisibility() == View.VISIBLE);
        int free = beside ? Math.max(0, o.width + dp(14 + 6) + Math.max(bars.left, bars.right) - side) : 0;
        for (TextView v : new TextView[] {name, line, hint}) {
            // What doesn't fit between them like this has the whole of the other side, and is a little off the middle then.
            boolean tight = free > 0 && v.getPaint().measureText(v.getText().toString()) > root.getWidth() - 2 * (side + free);
            int l = tight && !left ? 0 : free, r = tight && left ? 0 : free;
            if (v.getPaddingLeft() != l || v.getPaddingRight() != r) v.setPadding(l, v.getPaddingTop(), r, v.getPaddingBottom());
        }
        // What was chosen, and a reaction in words, stand above the buttons.
        for (View v : new View[] {fun.tray, fun.words}) {
            FrameLayout.LayoutParams k = (FrameLayout.LayoutParams) v.getLayoutParams();
            int below = bars.bottom + dp(flat() ? 14 : 30) + one + dp(v == fun.words && fun.open() ? 156 : 12);
            int wide_ = v == fun.tray && fun.sheet() ? Math.min(dp(380), root.getWidth() - dp(32)) : LayoutParams.WRAP_CONTENT;
            if (k.bottomMargin == below && k.width == wide_) continue;
            k.bottomMargin = below;
            k.width = wide_;
            v.setLayoutParams(k);
        }
        own.post(this::mirror);
        sees();
        lays();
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
        ViewGroup.LayoutParams box = theirs.getLayoutParams();
        int w = swapped ? box.width : root.getWidth(), h = swapped ? box.height : root.getHeight();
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
        fun.ink.invalidate();
        tells();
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
        fun.ink.invalidate();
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
                    // The words make room for it, or take it back.
                    root.post(CallPage.this::fit);
                }
                default -> { }
            }
            return true;
        }
    }

    // -- the controls come and go

    private boolean hides() { return !handed && Calls.is("talking") && theirs.getVisibility() == View.VISIBLE; }

    /** As long as there is something to decide, it stays in view. */
    private boolean asks() { return offer.getChildCount() > 0 && !offered.startsWith("beside") || fun.open(); }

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
        float to = is || reads || asks() ? 1 : 0;
        for (View v : new View[] {knobs, top, shade, zoom}) {
            v.animate().cancel();
            v.animate().alpha(to).setDuration(Look.moves() ? 220 : 0).setInterpolator(Look.EASE);
        }
        for (int i = 0; i < knobs.getChildCount(); i++) knobs.getChildAt(i).setClickable(to == 1);
        for (int i = 0; i < offer.getChildCount(); i++) if (offer.getChildAt(i).hasOnClickListeners()) offer.getChildAt(i).setClickable(to == 1);
        zoom.setClickable(to == 1);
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

    /** The keys for the volume silence the ringtone, wherever they lead otherwise. */
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (!Calls.is("incoming") || k != KeyEvent.KEYCODE_VOLUME_DOWN && k != KeyEvent.KEYCODE_VOLUME_UP && k != KeyEvent.KEYCODE_VOLUME_MUTE) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN) Calls.hush();
        return true;
    }

    void pictures() {
        if (wants) wants = false;
        else if (Calls.has(this, Manifest.permission.CAMERA)) wants = true;
        else {
            requestPermissions(new String[] {Manifest.permission.CAMERA}, PICTURE);
            return;
        }
        // Android lets the service go on using the camera only if it was told while the page is there.
        Calls.CallStay.begin(this);
        // Whoever shows themselves in a voice call also wants to see the other one.
        if (wants) agreed = true;
        call(s);
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        if (request == ANSWER && Calls.has(this, Manifest.permission.RECORD_AUDIO)) answer(s.optBoolean("video"));
        else if (request == PICTURE && Calls.has(this, Manifest.permission.CAMERA)) pictures();
        else hint.setText(request == ANSWER ? "Allow the microphone so they can hear you." : "Messages doesn't have permission to use "
            + "the camera.");
        hint.setVisibility(View.VISIBLE);
    }

    private void speakers() {
        CallSound sound = Calls.sound();
        if (sound == null) return;
        java.util.List<Route.Way> all = sound.ways();
        if (all.size() < 2) return;
        if (all.size() == 2) {
            sound.choose(all.get(all.get(0).equals(sound.way()) ? 1 : 0));
            return;
        }
        android.widget.PopupMenu m = new android.widget.PopupMenu(this, speaker);
        for (int i = 0; i < all.size(); i++) m.getMenu().add(0, i, i, all.get(i).title()).setCheckable(true).setChecked(all.get(i).equals(sound.way()));
        m.setOnMenuItemClickListener(i -> {
            sound.choose(all.get(i.getItemId()));
            return true;
        });
        m.show();
    }

    /** The phone has too much to do, and the camera is closed so that the voice goes on. */
    private boolean rests() { return s.optBoolean("waits"); }

    private void films(boolean on) {
        // Not again while the app has it: it would say "no picture" when it goes, after the app has said that there is one.
        boolean may = on && !stopped && !handed;
        if (may && camera == null) {
            mine();
            Look.rise(own, 0);
            near = 1;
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

    /** Whether the call goes on in the small window when you leave: with their picture, or with your own while they have none or still have to answer. */
    private boolean leaves() {
        return !handed && (theirs.getVisibility() == View.VISIBLE || camera != null) && (Calls.is("talking") || Calls.is("calling") || Calls.is("rings"));
    }

    /** One's own picture is in the corner of the page. The small window has room for one, and that is theirs if there is one. */
    private void mine() {
        boolean theirsOnly = small && theirs.getVisibility() == View.VISIBLE;
        ownBox.setVisibility(camera == null || rests() || theirsOnly ? View.GONE : View.VISIBLE);
        if (camera != null) camera.unseen = theirsOnly;
    }

    private String told = "";

    /** Android has to know before you leave what the small window will be like. It is only told if something has changed. */
    private void tells() {
        if (Build.VERSION.SDK_INT < 31 || root == null || of.isEmpty()) return;
        String is = shape() + " " + place(shape()) + " " + s.optBoolean("muted") + wants + leaves();
        if (is.equals(told)) return;
        told = is;
        setPictureInPictureParams(small());
    }

    /** The shape of the small window, which is that of the picture in it. */
    private Rational shape() {
        boolean across = turn % 2 == 1, seen = theirs.getVisibility() == View.VISIBLE;
        int w = !seen ? 0 : across ? tall : wide, h = across ? wide : tall;
        return w == 0 || h == 0 ? new Rational(9, 16) : new Rational(Math.max(w, h * 10 / 23), Math.max(h, w * 10 / 23));
    }

    /** The part of the page that becomes the small window: the middle of the picture, in the same shape. Then it shrinks to its place without a jump. */
    private android.graphics.Rect place(Rational shape) {
        int w = root.getWidth(), h = root.getHeight();
        if (small || w == 0 || h == 0) return null;
        float f = shape.floatValue();
        int pw = Math.min(w, Math.round(h * f)), ph = Math.min(h, Math.round(w / f));
        return new android.graphics.Rect((w - pw) / 2, (h - ph) / 2, (w + pw) / 2, (h + ph) / 2);
    }

    private PictureInPictureParams small() {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
        Rational shape = shape();
        b.setAspectRatio(shape).setSourceRectHint(place(shape));
        java.util.ArrayList<RemoteAction> all = new java.util.ArrayList<>();
        boolean muted = s.optBoolean("muted");
        all.add(action(muted ? R.drawable.i_mic_off : R.drawable.i_mic, muted ? "Turn the microphone on" : "Turn the microphone off", 7, "mute"));
        all.add(action(wants ? R.drawable.i_video : R.drawable.i_video_off, wants ? "Turn the camera off" : "Turn the camera on", 8, "camera"));
        all.add(action(R.drawable.i_hang, "Hang up", 2, "no"));
        all.add(action(R.drawable.i_speaker, "Speaker", 9, "speaker"));
        all.add(action(R.drawable.i_flip, "Switch camera", 10, "flip"));
        b.setActions(all.subList(0, Math.min(all.size(), Math.max(1, getMaxNumPictureInPictureActions()))));
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(leaves()).setSeamlessResizeEnabled(true);
        return b.build();
    }

    private RemoteAction action(int icon, String says, int no, String what) {
        return new RemoteAction(android.graphics.drawable.Icon.createWithResource(this, icon), says, says, Calls.stay(no, what));
    }

    @Override protected void onUserLeaveHint() { if (Build.VERSION.SDK_INT < 31 && leaves()) enterPictureInPictureMode(small()); }

    @Override public void onBackPressed() {
        if (Calls.is("incoming")) return;
        if (fun.open()) {
            fun.close();
            return;
        }
        if (leaves()) enterPictureInPictureMode(small());
        else if (!moveTaskToBack(true)) super.onBackPressed();
    }

    @Override public void onPictureInPictureModeChanged(boolean is, Configuration c) {
        super.onPictureInPictureModeChanged(is, c);
        small = is;
        CallLog.tell(is ? "small" : "large");
        Calls.moves();
        mine();
        if (is) {
            fun.end();
            photo.away();
        }
        photo.box.setTranslationX(is ? 100_000 : 0);
        arranges();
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
        if (handed) {
            handed = false;
            CallFaces.back();
            seen = -1;
        }
        if (Calls.is("talking") || Calls.is("calling") || Calls.is("rings")) Calls.CallStay.begin(this);
        call(Calls.now());
    }

    /** Nobody is filmed who doesn't see that they are. */
    @Override protected void onStop() {
        super.onStop();
        stopped = true;
        if (!handed) Calls.page = false;
        sees();
        // Before the camera goes: a count that is on ends with it.
        photo.away();
        films(false);
        fun.end();
        arranges();
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        Calls.leave(this);
        if (Calls.shows == this) Calls.shows = null;
        Calls.moves();
        root.removeCallbacks(clock);
        root.removeCallbacks(away);
        root.removeCallbacks(less);
        films(false);
    }
}
