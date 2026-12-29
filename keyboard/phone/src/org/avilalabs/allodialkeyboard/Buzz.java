package org.avilalabs.allodialkeyboard;

import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.HapticFeedbackConstants;
import android.view.View;

/** What is felt under a key. By default the phone decides how strong it is, and whether there is anything at all. */
final class Buzz {
    private static Vibrator with;
    private static VibrationEffect key, small;
    private static int made = -2;

    private Buzz() { }

    static void press(View v) {
        int s = Set.buzz(v.getContext());
        if (s < 0) v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        else if (s > 0 && ready(v, s)) play(key);
    }

    static void tick(View v) {
        int s = Set.buzz(v.getContext());
        if (s < 0) v.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        else if (s > 0 && ready(v, s)) play(small);
    }

    private static boolean ready(View v, int s) {
        if (with == null) with = v.getContext().getSystemService(Vibrator.class);
        if (with == null || !with.hasVibrator()) return false;
        if (made == s) return true;
        made = s;
        float f = s / 100f;
        if (with.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK, VibrationEffect.Composition.PRIMITIVE_TICK)) {
            key = VibrationEffect.startComposition().addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, f).compose();
            small = VibrationEffect.startComposition().addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, f).compose();
        } else {
            int most = with.hasAmplitudeControl() ? Math.max(1, Math.round(255 * f)) : VibrationEffect.DEFAULT_AMPLITUDE;
            key = VibrationEffect.createOneShot(Math.round(6 + 12 * f), most);
            small = VibrationEffect.createOneShot(4, most);
        }
        return true;
    }

    /** As touch feedback, so that somebody who has switched that off for the whole phone feels nothing. */
    private static void play(VibrationEffect e) {
        if (Build.VERSION.SDK_INT >= 33) with.vibrate(e, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        else with.vibrate(e, new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build());
    }
}
