package org.avilalabs.allodialmessages;

import org.json.JSONArray;
import org.json.JSONObject;

/** Shows a game move by move, until the board is where the game is. */
final class Show {
    private final MainActivity on;
    private final GameView view;
    private final Runnable settled;
    private JSONObject e = new JSONObject();
    private int n, at = -1, turnOf;
    private boolean busy;
    /** Whose move is being shown, and who wants to know. */
    boolean theirs;
    Runnable begun = () -> { };

    Show(MainActivity on, GameView view, Runnable settled) {
        this.on = on;
        this.view = view;
        this.settled = settled;
    }

    /** `from` is what was watched already, or -1 for all of it. */
    void set(int n, JSONObject e, int from) {
        this.n = n;
        this.e = e;
        int steps = e.optInt("steps");
        // Nobody is looking, so there is nothing to show.
        if (from < 0 && !view.isShown()) {
            at = -1;
            turnOf++;
        }
        if (at < 0 || at > steps) {
            at = from < 0 ? steps : Math.max(Math.max(from, e.optInt("from")), steps - 8);
            at = Math.min(at, steps);
            busy = false;
        }
        go();
    }

    boolean busy() { return busy; }

    /** The last move once more. */
    void again() {
        if (busy || e.optInt("steps") <= e.optInt("from")) return;
        // All that one side did in a row belongs together.
        at = e.optInt("steps") - 1;
        go();
    }

    void refused() { view.refused(); }

    private void go() {
        if (busy) return;
        if (at >= e.optInt("steps") || at < e.optInt("from") || Games.rounds(e.optInt("game"))) {
            at = e.optInt("steps");
            view.take(e, e.optJSONObject("view"));
            settled.run();
            return;
        }
        busy = true;
        int k = at, turn = ++turnOf;
        String id = e.optString("id");
        boolean rolls = e.optInt("game") == Games.EIGHT || e.optInt("game") == Games.CUPS;
        on.act(() -> new Step(Core.json("game-at", n, id, k), rolls ? Core.run("track", n, id, k) : new byte[0]), s -> {
            if (turn != turnOf) return;
            // An answer to a shot belongs to whoever shot.
            theirs = s.mine == (e.optInt("game") == Games.SEA && !s.before.optString("flying").isEmpty());
            begun.run();
            view.step(s, () -> {
                if (turn != turnOf) return;
                at = k + 1;
                busy = false;
                go();
            });
        });
    }

    /** To the end at once. */
    void skip() {
        if (!busy) return;
        turnOf++;
        busy = false;
        at = e.optInt("steps");
        go();
    }

    // -- the little ones that play by themselves

    /** A game out of the box, again and again. */
    static final class Demo implements Runnable {
        private final MainActivity on;
        private final GameView view;
        private final int pause;
        private Step[] steps = {};
        private JSONObject whole;
        private int k;
        private boolean stopped;

        /** Without a time to wait it only shows how the game looks. */
        Demo(MainActivity on, GameView view, int kind, int wait) {
            this.on = on;
            this.view = view;
            pause = kind == Games.SEA ? 500 : 650;
            boolean plays = wait >= 0 && Look.moves();
            on.act(() -> {
                whole = Core.json("demo", kind);
                JSONArray a = whole.optJSONArray("all");
                int from = whole.optInt("from");
                steps = new Step[a.length()];
                boolean rolls = plays && (kind == Games.EIGHT || kind == Games.CUPS);
                for (int i = 0; i < steps.length; i++)
                    steps[i] = new Step(a.optJSONObject(i), rolls ? Core.run("demo-track", kind, from + i) : new byte[0]);
                return whole;
            }, w -> {
                if (steps.length == 0) return;
                view.take(w, plays ? steps[0].before : w.optJSONObject("view"));
                if (plays) view.postDelayed(this, wait);
            });
        }

        void stop() {
            stopped = true;
            view.removeCallbacks(this);
        }

        @Override public void run() {
            if (stopped || !view.isAttachedToWindow()) return;
            Step s = steps[k];
            view.step(s, () -> {
                if (stopped) return;
                k = (k + 1) % steps.length;
                view.take(whole, k == 0 ? whole.optJSONObject("view") : steps[k].before);
                view.postDelayed(k == 0 ? this::begin : this, k == 0 ? 2200 : pause);
            });
        }

        private void begin() {
            if (stopped) return;
            view.take(whole, steps[0].before);
            view.postDelayed(this, 900);
        }
    }
}
