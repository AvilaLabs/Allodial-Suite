package org.avilalabs.allodialsuite;

import org.avilalabs.allodialhandover.Allow;
import org.avilalabs.allodialhandover.Rust;

/** Lets Messages have its part of the key. */
public final class Give extends Allow {
    /** What both apps do the same, from the library of this one. */
    static final Rust RUST = (what, a, b) -> {
        byte[] first = java.util.Arrays.copyOf(new byte[] {(byte) what}, 1 + a.length);
        System.arraycopy(a, 0, first, 1, a.length);
        return Core.good(Core.PART, first, b);
    };

    @Override protected Rust rust() { return RUST; }

    @Override protected String name() { return "Messages"; }

    @Override protected String does() { return "With that it can write and answer as you in Messages. It can't open your files."; }
}
