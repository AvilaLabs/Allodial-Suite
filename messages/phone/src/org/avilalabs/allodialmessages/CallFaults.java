package org.avilalabs.allodialmessages;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;

/**
 * Makes parts of a call fail on purpose, to see that it goes on (try_faults.mjs). Only a build that can be debugged does this, and that one is for the
 * emulator. There it reads words like `make 2` from a file that only the app itself and root can write:
 *
 * <ul>
 * <li>make: the encoder can't be made
 * <li>mute: the encoder takes pictures and gives none, so its queue fills up
 * <li>draw: a drawing for the encoder doesn't get in
 * <li>begin: the decoder can't begin with a whole picture
 * <li>late: the decoder has no room for a picture until a second after it began
 * <li>steady: the pictures aren't given up for the voice, which an emulator would always do
 * <li>stopped: a connection that died isn't noticed by itself, only by the alarm, as on a phone whose processor stands still. It is read when the
 * service begins, and isn't in a build for phones at all (Made.TO_FAIL, from build.sh)
 * </ul>
 *
 * The number says how many times.
 */
final class CallFaults {
    private static final Map<String, Integer> LEFT = new HashMap<>();

    private CallFaults() { }

    static void read(Context c) {
        if ((c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
        synchronized (LEFT) {
            LEFT.clear();
            try {
                String[] all = new String(Files.readAllBytes(new File(c.getNoBackupFilesDir(), "faults").toPath()), StandardCharsets.UTF_8).trim().split("\\s+");
                for (int i = 0; i + 1 < all.length; i += 2) LEFT.put(all[i], Integer.parseInt(all[i + 1]));
            } catch (IOException | NumberFormatException e) {
                // Nothing shall fail.
            }
        }
    }

    /** True if this shall fail now. */
    static boolean now(String what) {
        synchronized (LEFT) {
            int n = LEFT.getOrDefault(what, 0);
            if (n > 0) LEFT.put(what, n - 1);
            if (n > 0) CallLog.tell("made to fail: " + what);
            return n > 0;
        }
    }
}
