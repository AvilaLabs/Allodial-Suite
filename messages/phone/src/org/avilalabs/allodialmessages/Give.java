package org.avilalabs.allodialmessages;

import org.avilalabs.allodialhandover.Allow;
import org.avilalabs.allodialhandover.Rust;

/** Lets another app of ours have its part of the key. */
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
}
