package org.avilalabs.allodialmessages;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/** The server that the app uses by itself. Its code comes with the app (build.sh), and nobody who doesn't run a server of their own ever sees one. */
final class Server {
    private static String code, shown;

    private Server() { }

    /** Its code, or nothing in a build without one. */
    static String ours(Context c) {
        if (code != null) return code;
        // A build for testing can be told of another one.
        File other = new File(c.getFilesDir(), "server");
        try {
            if ((c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 && other.exists())
                return code = new String(Files.readAllBytes(other.toPath()), StandardCharsets.UTF_8).trim();
            try (InputStream in = c.getAssets().open("server")) {
                return code = new String(in.readAllBytes(), StandardCharsets.UTF_8).trim();
            }
        } catch (IOException e) {
            return code = "";
        }
    }

    /** Whether this is the address of ours. */
    static boolean is(Context c, String address) {
        if (ours(c).isEmpty()) return false;
        if (shown == null) try {
            shown = Core.json("check-host", ours(c)).optString("host");
        } catch (Core.Problem e) {
            shown = "";
        }
        return !shown.isEmpty() && shown.equals(address);
    }
}
