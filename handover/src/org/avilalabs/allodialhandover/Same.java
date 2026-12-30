package org.avilalabs.allodialhandover;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.util.Base64;
import java.util.Arrays;

/**
 * Whether this app and another one show the same people (docs/WELCOME.md section 6). Each app notes it for itself, and only what both have
 * noted counts. So either of them can end it alone, and at once.
 */
public final class Same {
    private Same() { }

    /** There is nothing yet that goes from one app to the other, so only builds for tests show the switch. This line goes when there is. */
    public static boolean shown(Context c) { return (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }

    public static boolean is(Context c, String app) { return Part.notes(c).getBoolean("people." + app, false); }

    /** Nobody is asked for this. What the other app has already stays there. */
    public static void stop(Context c, String app) { set(c, app, false); }

    static void set(Context c, String app, boolean is) { Part.notes(c).edit().putBoolean("people." + app, is).commit(); }

    /** The mark of the key that this app was opened with, by which two apps can tell if they have the same one. Null if it isn't known here. */
    static byte[] mark(Context c) {
        String s = Part.notes(c).getString("mark", null);
        return s == null ? null : Base64.decode(s, Base64.NO_WRAP);
    }

    /** Every part has the mark behind its version, whichever app it is for. */
    static void note(Context c, byte[] part) {
        if (part != null && part.length > 9) Part.notes(c).edit().putString("mark", Base64.encodeToString(Arrays.copyOfRange(part, 1, 9), Base64.NO_WRAP)).commit();
    }
}
