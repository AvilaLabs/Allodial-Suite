package org.avilalabs.allodialmessages;

/**
 * When the parts of a call that can fail are tried again, and when something has stopped without saying so. Without these a picture could stand still
 * until the end of the call. Times are in nanoseconds of the phone's clock.
 */
final class CallRules {
    private static final long HALF = 500_000_000, SECOND = 1_000_000_000, MOST = 4 * SECOND;

    private CallRules() { }

    /** Asks for a whole picture after the decoder has failed: at once, then after half a second, and more and more seldom as long as it doesn't help. */
    static final class Asks {
        private long next = Long.MIN_VALUE, pause = HALF;

        synchronized boolean now(long at) {
            if (at < next) return false;
            next = at + pause;
            pause = Math.min(2 * pause, MOST);
            return true;
        }

        /** A picture came out. */
        synchronized void works() { pause = HALF; }
    }

    /** Makes a new encoder after one has failed: at once the first time, then after a pause. After three in a row it takes another kind. */
    static final class Tries {
        private static final int THREE = 3;
        private int failed;
        private long next = Long.MIN_VALUE, pause = HALF;

        /** True if another codec or size should be tried. */
        synchronized boolean failed(long at) {
            if (++failed > 1) {
                next = at + pause;
                pause = Math.min(2 * pause, MOST);
            }
            if (failed < THREE) return false;
            failed = 0;
            return true;
        }

        synchronized boolean may(long at) { return at >= next; }

        /** So many pictures came out of it that it isn't the encoder. */
        synchronized void works() {
            failed = 0;
            pause = HALF;
        }
    }

    /** Sees that pictures go in and none comes out, or that putting one in doesn't end. */
    static final class Flow {
        private int in;
        private long since, puts;
        private boolean putting;

        synchronized void puts(long at) {
            if (in++ == 0) since = at;
            puts = at;
            putting = true;
        }

        synchronized void put() { putting = false; }

        synchronized void out() { in = 0; }

        synchronized boolean stands(long at) { return in >= 10 && at - since >= SECOND || putting && at - puts >= SECOND; }

        synchronized boolean isEmpty() { return in == 0 && !putting; }
    }
}
