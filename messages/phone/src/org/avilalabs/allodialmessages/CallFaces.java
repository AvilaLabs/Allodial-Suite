package org.avilalabs.allodialmessages;

import android.graphics.Matrix;
import android.graphics.Outline;
import android.graphics.SurfaceTexture;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import org.json.JSONObject;

/**
 * Both pictures, small, at the top of the app while the two play a game during a call. The page of the call hands the camera and their picture
 * over to it, and takes them back. They are only here while the app is in front.
 */
final class CallFaces extends LinearLayout {
    /** The call whose pictures are here, "" if none, and whether one was filming and watching when it handed them over. */
    private static String of = "";
    private static boolean films, watches;

    private final MainActivity on;
    private TextureView theirs, own;
    private FrameLayout theirBox, ownBox;
    private CallCamera camera;
    private CallCodec.Decoder decoder;
    private boolean front;
    private int wide, tall, turn;

    static void hand(String call, boolean filming, boolean watching) {
        of = call;
        films = filming;
        watches = watching;
    }

    /** The page of the call has them again. */
    static void back() { of = ""; }

    static boolean playing() { return !of.isEmpty(); }

    CallFaces(MainActivity on) {
        super(on);
        this.on = on;
        setGravity(Gravity.CENTER);
        setBackgroundColor(on.getColor(R.color.main));
        setVisibility(GONE);
    }

    static int high(View v) { return Look.dp(v.getContext(), 128); }

    /** Whether the app is in front. */
    void front(boolean is) {
        front = is;
        call(Calls.now());
    }

    /** Takes what there is to see, or lets go of it. True if that changed how high it is. */
    boolean call(JSONObject s) {
        boolean ours = !of.isEmpty() && of.equals(s.optString("id")) && Calls.is("talking");
        if (!ours && !Calls.is("talking")) of = "";
        boolean is = ours && front, held = s.optBoolean("held") || s.optBoolean("their_held");
        boolean shown = getVisibility() == VISIBLE;
        if (is && !shown) {
            setVisibility(VISIBLE);
            Calls.page = true;
            theirBox = box("Their video");
            ownBox = box("Your video");
        }
        if (is) {
            turn = s.optInt("their_turn");
            sees(watches && !held && s.optBoolean("their_picture") && !s.optBoolean("their_waits"));
            films(films && !held && !s.optBoolean("waits"));
            fill();
        } else if (shown) {
            sees(false);
            films(false);
            removeAllViews();
            setVisibility(GONE);
            if (of.equals(s.optString("id")) && Calls.is("talking")) {
                Calls.page = false;
                Calls.command("call-sees", 0);
            }
        }
        return is != shown;
    }

    private FrameLayout box(String says) {
        FrameLayout b = new FrameLayout(on);
        b.setContentDescription(says);
        b.setBackgroundColor(on.getColor(R.color.side));
        b.setClipToOutline(true);
        b.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), Look.dp(on, 16)); }
        });
        LayoutParams p = new LayoutParams(Look.dp(on, 90), Look.dp(on, 120));
        p.leftMargin = p.rightMargin = Look.dp(on, 5);
        addView(b, p);
        return b;
    }

    private void sees(boolean is) {
        if (is && theirs == null) {
            theirs = new TextureView(on);
            theirs.setSurfaceTextureListener(new CallPage.Place() {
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
            });
            theirBox.addView(theirs);
            theirs.addOnLayoutChangeListener((v, a, b, c, d, e, f, g, h) -> fill());
            // They needn't send more than is seen here.
            Calls.command("call-sees", Look.dp(on, 90));
            if (Calls.sound() != null) Calls.sound().video();
        } else if (!is && theirs != null) {
            if (decoder != null) decoder.end();
            decoder = null;
            theirBox.removeView(theirs);
            theirs = null;
            Gauge.seen.rests();
        }
    }

    private void films(boolean is) {
        if (is && camera == null) {
            own = new TextureView(on);
            camera = new CallCamera(on, () -> {
                films = false;
                call(Calls.now());
            });
            camera.little = true;
            own.setSurfaceTextureListener(new CallPage.Place() {
                @Override void came(SurfaceTexture t) { if (camera != null) camera.own(t); }

                @Override void went() { if (camera != null) camera.own(null); }
            });
            ownBox.addView(own);
            if (Calls.sound() != null) Calls.sound().video();
        } else if (!is && camera != null) {
            camera.end();
            camera = null;
            ownBox.removeView(own);
            own = null;
        }
    }

    /** Their picture fills its box, whichever way they hold the phone. */
    private void fill() {
        if (theirs == null || wide == 0) return;
        int w = theirs.getWidth(), h = theirs.getHeight();
        if (w == 0) return;
        boolean across = turn % 2 == 1;
        float f = Math.max(w / (float) (across ? tall : wide), h / (float) (across ? wide : tall));
        Matrix m = new Matrix();
        m.postTranslate(-w / 2f, -h / 2f);
        m.postScale(wide * f / w, tall * f / h);
        m.postRotate(90 * Math.max(0, turn));
        m.postTranslate(w / 2f, h / 2f);
        theirs.setTransform(m);
        theirs.invalidate();
    }
}
