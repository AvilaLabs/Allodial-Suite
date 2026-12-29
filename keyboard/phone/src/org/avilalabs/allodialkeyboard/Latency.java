package org.avilalabs.allodialkeyboard;

import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.FrameMetrics;
import android.view.MotionEvent;
import android.view.Window;
import java.util.Arrays;

/**
 * How long it takes from the moment the screen felt the finger until the frame with the pressed key was handed over to be shown. What the
 * screen itself needs before and after that can't be seen from an app: about one frame more, and a few milliseconds for the glass.
 */
final class Latency implements Window.OnFrameMetricsAvailableListener {
    static boolean on;
    private static final int MOST = 2000;
    private static final long[] frames = new long[MOST], thinks = new long[MOST];
    private static int count, thought;
    private static long waiting, drawn;

    static long time(MotionEvent e) { return Build.VERSION.SDK_INT >= 34 ? e.getEventTimeNanos() : e.getEventTime() * 1_000_000; }

    /** The first frame after a touch is being drawn. */
    static void drawing(long touched) {
        if (!on || touched == 0) return;
        waiting = touched;
        drawn = System.nanoTime();
    }

    static void thought(long nanos) {
        if (on) thinks[thought++ % MOST] = nanos;
    }

    static void watch(Window w) {
        w.addOnFrameMetricsAvailableListener(new Latency(), new Handler(Looper.getMainLooper()));
    }

    @Override public void onFrameMetricsAvailable(Window w, FrameMetrics m, int dropped) {
        if (!on || waiting == 0) return;
        long from = m.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP), to = from + m.getMetric(FrameMetrics.TOTAL_DURATION);
        if (drawn < from || drawn > to) return;
        frames[count++ % MOST] = to - waiting;
        waiting = 0;
    }

    static void clear() {
        count = thought = 0;
        waiting = 0;
    }

    static int count() { return Math.min(count, MOST); }

    private static double part(long[] all, int n, double p) {
        if (n == 0) return 0;
        long[] s = Arrays.copyOf(all, n);
        Arrays.sort(s);
        return s[(int) ((n - 1) * p)] / 1e6;
    }

    static String said() {
        int n = count(), t = Math.min(thought, MOST);
        if (n == 0) return "Type something below.";
        return String.format(java.util.Locale.US, "From the touch to the drawn frame\nhalf within %.1f ms, 95 %% within %.1f ms\n\nOf that, to work out the letter and what "
            + "to offer\nhalf within %.2f ms, 95 %% within %.2f ms\n\n%d touches", part(frames, n, .5), part(frames, n, .95), part(thinks, t, .5),
            part(thinks, t, .95), n);
    }
}
