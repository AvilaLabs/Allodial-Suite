package org.avilalabs.allodialmessages;

import android.app.KeyguardManager;
import android.graphics.Insets;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Lies over everything until the owner of the phone has shown a finger or the screen lock. It keeps out somebody who picks up the unlocked
 * phone. The notes are sealed under the phone's key store with or without it.
 */
final class Guard extends FrameLayout {
    private static final int WHO = BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private final MainActivity on;
    private final LinearLayout in;
    private final Runnable free;
    private boolean asking, done;

    Guard(MainActivity on, Runnable free) {
        super(on);
        this.on = on;
        this.free = free;
        setBackgroundColor(on.getColor(R.color.main));
        setClickable(true);
        in = Look.column(on);
        in.setGravity(Gravity.CENTER_HORIZONTAL);
        View sign = Look.small(on, R.drawable.i_lock, R.color.accent);
        in.addView(sign, new LinearLayout.LayoutParams(Look.dp(on, 44), Look.dp(on, 44)));
        TextView t = Look.title(on, "Messages is locked");
        t.setTextSize(24);
        t.setGravity(Gravity.CENTER);
        Look.add(in, t, 14);
        Look.add(in, Look.pill(on, Look.FULL, "Unlock", this::ask), 26, Look.dp(on, 180), 0);
        addView(in, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));
    }

    void fit(Insets b) { setPadding(b.left + Look.dp(on, 24), b.top, b.right + Look.dp(on, 24), b.bottom); }

    /** Without a screen lock there is nothing to ask for, and nobody is shut out for good. */
    static boolean can(MainActivity on) { return on.getSystemService(KeyguardManager.class).isDeviceSecure(); }

    void ask() {
        if (asking || done) return;
        asking = true;
        who(on, "Unlock Messages", ok -> {
            asking = false;
            if (!ok || done) return;
            done = true;
            free.run();
            if (!Look.moves()) {
                on.root().removeView(this);
                return;
            }
            new Spring(1, .004f, v -> {
                setAlpha(Look.clamp(v, 0, 1));
                in.setScaleX(.94f + .06f * v);
                in.setScaleY(.94f + .06f * v);
            }).like(.3f, 1).go(0, 0, () -> on.root().removeView(this));
        });
    }

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent m) { return !done && super.dispatchTouchEvent(m); }

    static void who(MainActivity on, String title, java.util.function.Consumer<Boolean> then) {
        new BiometricPrompt.Builder(on).setTitle(title).setAllowedAuthenticators(WHO).setConfirmationRequired(false).build()
            .authenticate(new CancellationSignal(), on.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { then.accept(true); }
                @Override public void onAuthenticationError(int code, CharSequence says) { then.accept(false); }
            });
    }
}
