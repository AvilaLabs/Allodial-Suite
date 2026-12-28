package org.avilalabs.allodialmessages;

import android.animation.ValueAnimator;
import android.os.Build;
import android.view.Choreographer;

/**
 * A number that goes to where it is told, as if a spring pulled it. It can be sent somewhere else at any moment and keeps its speed,
 * so nothing that moves has to be waited for.
 */
final class Spring implements Choreographer.FrameCallback {
    interface Each { void at(float v); }

    private final Each each;
    private final float fine;
    private float v, speed, to, k, damp;
    private boolean on;
    private long last;
    private Runnable then;

    /** `fine` is the smallest step that can be seen. */
    Spring(float v, float fine, Each each) {
        this.v = to = v;
        this.fine = fine;
        this.each = each;
        like(.28f, 1);
    }

    /** How long it takes, in seconds, and how much it swings: 1 doesn't, and .6 does it a few times. */
    Spring like(float seconds, float ratio) {
        double w = 2 * Math.PI / seconds;
        k = (float) (w * w);
        damp = (float) (2 * ratio * w);
        return this;
    }

    float now() { return v; }

    float target() { return to; }

    float speed() { return speed; }

    boolean busy() { return on; }

    void go(float to) { go(to, speed, null); }

    void go(float to, float speed, Runnable then) {
        this.to = to;
        this.speed = speed;
        this.then = then;
        if (!Look.moves()) {
            set(to);
            if (then != null) then.run();
            return;
        }
        if (on) return;
        on = true;
        last = 0;
        Choreographer.getInstance().postFrameCallback(this);
    }

    /** Is there at once, and stays. */
    void set(float v) {
        halt();
        this.v = to = v;
        speed = 0;
        each.at(v);
    }

    void halt() {
        if (on) Choreographer.getInstance().removeFrameCallback(this);
        on = false;
    }

    @Override public void doFrame(long now) {
        float left = last == 0 ? .008f : Math.min(.05f, (now - last) / 1e9f);
        last = now;
        // Who has made all of the phone's movements slower or faster gets that here too.
        if (Build.VERSION.SDK_INT >= 33) left /= Math.max(.1f, ValueAnimator.getDurationScale());
        for (; left > 0; left -= .002f) {
            float t = Math.min(left, .002f);
            speed += (k * (to - v) - damp * speed) * t;
            v += speed * t;
        }
        if (Math.abs(to - v) < fine && Math.abs(speed) < fine * 30) {
            on = false;
            v = to;
            speed = 0;
            each.at(v);
            Runnable t = then;
            then = null;
            if (t != null) t.run();
            return;
        }
        each.at(v);
        if (on) Choreographer.getInstance().postFrameCallback(this);
    }
}
