package org.avilalabs.allodialmessages;

import java.nio.ByteBuffer;
import org.json.JSONObject;

/** One move, with what was to be seen before it. */
final class Step {
    /** The game before it. */
    final JSONObject before;
    /** And after it, for the games in which a move alone doesn't tell that. */
    final JSONObject after;
    /** The move itself. */
    final int[] move;
    final boolean mine, first;
    /** Where the balls were, for the games that have some. */
    final Track track;

    Step(JSONObject at, byte[] track) {
        JSONObject v = at.optJSONObject("view");
        before = v == null ? new JSONObject() : v;
        v = at.optJSONObject("after");
        after = v == null ? new JSONObject() : v;
        String m = at.optString("move");
        move = new int[m.length() / 2];
        for (int i = 0; i < move.length; i++) move[i] = Integer.parseInt(m.substring(2 * i, 2 * i + 2), 16);
        mine = at.optBoolean("mine");
        first = at.optBoolean("first");
        this.track = track.length < 6 ? null : new Track(track);
    }

    /** Every 128th of a second, and what happened in between. */
    static final class Track {
        static final int BALL = 0, CUSHION = 1, POCKET = 2, CUP = 3, TABLE = 4, IN = 5;
        static final int STICK = 6, MISS = 7;
        static final short NOWHERE = Short.MIN_VALUE;
        /** When, what, which, the other one, and how hard up to 255. */
        final int[][] events;
        final int count, balls;
        private final short[] all;

        Track(byte[] raw) {
            ByteBuffer b = ByteBuffer.wrap(raw);
            events = new int[b.getShort() & 0xffff][];
            count = b.getShort() & 0xffff;
            balls = b.getShort() & 0xffff;
            for (int i = 0; i < events.length; i++)
                events[i] = new int[] {b.getShort() & 0xffff, b.get() & 255, b.get() & 255, b.get() & 255, b.get() & 255};
            all = new short[count * balls * 5];
            b.asShortBuffer().get(all);
        }

        float seconds() { return (count - 1) / 128f; }

        short at(int frame, int ball, int what) {
            return all[(Math.min(frame, count - 1) * balls + ball) * 5 + what];
        }

        /** Between two moments. */
        float between(float time, int ball, int what) {
            float t = Math.min(time * 128, count - 1);
            int i = (int) t;
            short a = at(i, ball, what), b = at(i + 1, ball, what);
            return b == NOWHERE ? a : a + (b - a) * (t - i);
        }
    }
}
