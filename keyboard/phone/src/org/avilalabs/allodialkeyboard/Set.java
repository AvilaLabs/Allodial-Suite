package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.content.SharedPreferences;

/** What was chosen. It holds nothing about what is written, and is there even before the phone is unlocked. */
final class Set {
    private static SharedPreferences all;

    private Set() { }

    static SharedPreferences all(Context c) {
        if (all == null) all = c.createDeviceProtectedStorageContext().getSharedPreferences("settings", Context.MODE_PRIVATE);
        return all;
    }

    /** 0 never, 1 only what is nearly sure, 2 as it was tuned */
    static int correct(Context c) { return all(c).getInt("correct", Core.NORMAL); }

    static boolean glide(Context c) { return all(c).getBoolean("glide", true); }

    static boolean strip(Context c) { return all(c).getBoolean("strip", true); }

    static boolean caps(Context c) { return all(c).getBoolean("caps", true); }

    static boolean period(Context c) { return all(c).getBoolean("period", true); }

    static boolean learn(Context c) { return all(c).getBoolean("learn", true); }

    static boolean digits(Context c) { return all(c).getBoolean("digits", false); }

    static boolean preview(Context c) { return all(c).getBoolean("preview", true); }

    /** The signs of a long press, small on the letters. */
    static boolean hints(Context c) { return all(c).getBoolean("hints", false); }

    /** Which look the keys have, while there is more than one to choose from. */
    static int look(Context c) { return tries(c) ? all(c).getInt("look", Skin.SHEET) : Skin.PRESENT; }

    /** Whether this was built to try things out. */
    static boolean tries(Context c) { return (c.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0; }

    static int ground(Context c) { return look(c) == Skin.PRESENT ? c.getColor(R.color.keys) : Skin.ground(look(c), Look.light(c)); }

    static boolean sound(Context c) { return all(c).getBoolean("sound", false); }

    /** -1 as the phone does it, 0 not at all, and up to 100 */
    static int buzz(Context c) { return all(c).getInt("buzz", -1); }

    /** The height of the rows, in percent. */
    static int height(Context c) { return all(c).getInt("height", 100); }

    /** 0 the whole width, 1 at the left, 2 at the right */
    static int hand(Context c) { return all(c).getInt("hand", 0); }

    static int hold(Context c) { return all(c).getInt("hold", 300); }

    static void put(Context c, String what, boolean is) { all(c).edit().putBoolean(what, is).apply(); }

    static void put(Context c, String what, int is) { all(c).edit().putInt(what, is).apply(); }
}
