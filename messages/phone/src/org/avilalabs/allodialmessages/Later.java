package org.avilalabs.allodialmessages;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.function.Consumer;

/**
 * What was sent while some of it was still being got ready, and then somebody went on to something else. It goes out as soon as all of it
 * is there, whatever is open by then. Nothing here knows of Android, so it can be tried on a computer. All of it happens on one thread.
 */
final class Later {
    /** A photo, a video or a file on its way into the program. */
    interface Piece {
        /** What it is called in the program, or null before it is there. */
        String id();

        boolean done();

        /** It can't go along. */
        boolean bad();
    }

    private static final ArrayList<Later> ALL = new ArrayList<>();
    /** What went out. The state of the program can be a moment older than that. */
    private static final HashSet<String> WENT = new HashSet<>();
    private final int n;
    private final String text;
    private final List<? extends Piece> pieces;
    private final Consumer<Later> go;
    private final Consumer<Piece> bad;
    private boolean goes;

    private Later(int n, String text, List<? extends Piece> pieces, Consumer<Later> go, Consumer<Piece> bad) {
        this.n = n;
        this.text = text;
        this.pieces = pieces;
        this.go = go;
        this.bad = bad;
    }

    /** `go` sends it and says when that is over. `bad` is told what can't go along, and then nothing goes out. */
    static void add(int n, String text, List<? extends Piece> pieces, Consumer<Later> go, Consumer<Piece> bad) {
        ALL.add(new Later(n, text, pieces, go, bad));
        look();
    }

    /** More is known about one of them. */
    static void look() {
        for (Later l : new ArrayList<>(ALL)) if (!l.goes) l.ready();
    }

    private void ready() {
        boolean all = true;
        for (Piece p : pieces) {
            if (p.bad()) {
                ALL.remove(this);
                bad.accept(p);
                return;
            }
            all &= p.done();
        }
        if (!all) return;
        goes = true;
        go.accept(this);
    }

    /** It went out, or it is with the draft again. */
    void over(boolean went) {
        ALL.remove(this);
        if (went) for (Piece p : pieces) WENT.add(p.id());
    }

    /** Whether something for this conversation waits. */
    static boolean waits(int n) {
        for (Later l : ALL) if (l.n == n) return true;
        return false;
    }

    /** Whether this text goes along with something that waits, and so isn't a draft any more. */
    static boolean waits(int n, String text) {
        for (Later l : ALL) if (l.n == n && l.text.equals(text.trim())) return true;
        return false;
    }

    /** Whether one of them isn't in the program yet. What is new there can be that one. */
    static boolean comes(int n) {
        for (Later l : ALL) if (l.n == n) for (Piece p : l.pieces) if (p.id() == null) return true;
        return false;
    }

    /** Whether this one is on its way out, and so doesn't belong to what is being written. */
    static boolean holds(String id) {
        if (WENT.contains(id)) return true;
        for (Later l : ALL) for (Piece p : l.pieces) if (id.equals(p.id())) return true;
        return false;
    }
}
