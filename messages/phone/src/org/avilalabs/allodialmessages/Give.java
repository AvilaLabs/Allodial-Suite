package org.avilalabs.allodialmessages;

import org.avilalabs.allodialhandover.Allow;
import org.avilalabs.allodialhandover.Rust;

/** Lets Drive have its part of the key. */
public final class Give extends Allow {
    /** What both apps do the same, from the library of this one. */
    static final Rust RUST = (what, a, b) -> {
        try {
            return Core.run("part", what, a, b);
        } catch (Core.Problem e) {
            return null;
        }
    };

    @Override protected Rust rust() { return RUST; }

    @Override protected String name() { return "Drive"; }

    @Override protected String does() { return "With that it can open and change your files in Drive, and share as you. It can't read your messages."; }
}
