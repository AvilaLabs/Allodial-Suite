package org.avilalabs.allodialmessages;

import android.graphics.Insets;

/** Something that lies over the page and goes away with the back gesture. */
interface Layer {
    void back();

    /** The finger is on its way, from 0 to 1. */
    default void backAt(float p) { }

    /** It turned round. */
    default void backOff() { }

    default void fit(Insets bars, int keys) { }
}
