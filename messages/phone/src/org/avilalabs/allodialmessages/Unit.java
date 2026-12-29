package org.avilalabs.allodialmessages;

/** What stands in one row: a message, or several pictures that were sent at once. */
final class Unit {
    final Note[] notes;
    final Note n;
    /** The one with the words: of several pictures it is the last. */
    final Note w;
    final String key;
    /** The one above and the one below are from the same person, right before and after it. */
    boolean above, below;
    /** A day or a time over it. */
    String head = "";
    /** The last one of mine, which says how far it got. */
    boolean last;
    int state;
    /** Which row it is, counted from the oldest. */
    int index;

    Unit(Note[] notes) {
        this.notes = notes;
        n = notes[0];
        w = notes[notes.length - 1];
        key = n.key;
    }

    /** The same, for changing how far it got: what a row shows isn't changed under it. */
    Unit copy() {
        Unit u = new Unit(notes);
        u.above = above;
        u.below = below;
        u.head = head;
        return u;
    }

    /** Whether the row for `o` can stay as it is. */
    boolean same(Unit o) {
        if (o == null || notes.length != o.notes.length || above != o.above || below != o.below || last != o.last || state != o.state
            || !head.equals(o.head)) return false;
        for (int i = 0; i < notes.length; i++) if (notes[i] != o.notes[i]) return false;
        return true;
    }

    boolean plain() { return notes.length == 1 && (n.is("text")); }
}
