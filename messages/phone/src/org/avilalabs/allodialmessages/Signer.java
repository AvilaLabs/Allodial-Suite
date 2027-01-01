package org.avilalabs.allodialmessages;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import org.avilalabs.allodialhandover.Kin;
import org.json.JSONObject;

/**
 * Asks the signing device through the Allodial Key app on this phone, which has the cable (PROTOCOL.md section 14 there). The program says what
 * is asked and checks what comes back. One request follows the other until nothing is waiting.
 */
final class Signer {
    /** What MainActivity hears from the other app with. */
    static final int ASK = 8;

    /** How setting up ended, as Start goes on with it. */
    interface Done {
        /** `n` is -1 if the key has an earlier phone, -2 if somebody new has no name yet, else whom the invitation is from, or 0. */
        void done(int n, String wrong, JSONObject state);
    }

    private static boolean busy;
    private static Done then;
    /** The invitation that is answered once the phone is set up, or null. */
    private static Draft draft;
    private static MainActivity from;

    private Signer() { }

    /** Sets the phone up with a key that is on a signing device. `days` since the old phone was lost, or null if none is being replaced. */
    static void start(MainActivity on, Draft d, String days, Done done) {
        if (busy) return;
        busy = true;
        from = on;
        then = done;
        draft = d;
        on.act(() -> days == null ? Core.json("begin-signer", d.code, Start.pace(), d.name)
            : Core.json("back-signer", d.code, Start.pace(), d.name, days), s -> {
            busy = false;
            on.fresh(s);
            // Nothing is asked if the device has given all of it already.
            if (s.has("device")) go(on);
            else end(on, s, null);
        }, wrong -> {
            busy = false;
            end(on, new JSONObject(), wrong);
        });
    }

    /** Asks the key app for what is waiting. */
    static void go(MainActivity on) {
        if (busy) return;
        try {
            on.getPackageManager().getPackageInfo(Kin.KEY, 0);
        } catch (PackageManager.NameNotFoundException e) {
            on.tell("Install Allodial Key to use your signing device.");
            return;
        }
        if (!Kin.same(on, Kin.KEY)) {
            on.tell("The Allodial Key app on this phone isn’t from us. Install ours to use your signing device.");
            return;
        }
        busy = true;
        on.act(() -> Core.run("device-ask"), request -> {
            Intent i = new Intent(Kin.KEY + ".ASK").setPackage(Kin.KEY).putExtra("version", 1).putExtra("action", "device")
                .putExtra("request", request);
            try {
                on.startActivityForResult(i, ASK);
            } catch (ActivityNotFoundException | SecurityException e) {
                busy = false;
                on.tell("Update Allodial Key to use your signing device.");
            }
        }, wrong -> {
            busy = false;
            on.tell(wrong);
        });
    }

    /** The key app is done. A no, or anything that went wrong there, was said there, and the page here stays. */
    static void back(MainActivity on, int result, Intent data) {
        // Android may have built the window anew meanwhile, and then the page that waited is gone.
        if (on != from) then = null;
        byte[] answer = null;
        try {
            if (result == MainActivity.RESULT_OK && data != null) answer = data.getByteArrayExtra("answer");
        } catch (RuntimeException e) {
            // Something in it that can't be unpacked is no answer.
        }
        if (answer == null || !Kin.same(on, Kin.KEY)) {
            busy = false;
            return;
        }
        byte[] got = answer;
        on.act(() -> Core.json("device-answer", (Object) got), s -> {
            busy = false;
            on.fresh(s);
            if (s.has("device")) go(on);
            else end(on, s, null);
        }, wrong -> on.act(() -> Core.json("state"), s -> {
            busy = false;
            on.fresh(s);
            // It is still waiting, or the whole thing is over.
            if (s.has("device") || then == null) on.tell(wrong);
            else end(on, s, wrong);
        }));
    }

    /** Somebody said "Not now". A phone that is set up already goes on without the rest, and telling the contacts can be done later. */
    static void stop(MainActivity on) {
        on.act(() -> Core.json("refuse"), s -> {
            on.fresh(s);
            if (s.optBoolean("ready")) end(on, s, null);
            else then = null;
        });
    }

    private static void end(MainActivity on, JSONObject s, String wrong) {
        Done done = then;
        Draft d = draft;
        then = null;
        if (done == null) {
            if (wrong != null) on.tell(wrong);
        } else if (s.has("before")) done.done(-1, null, s);
        else if (s.has("nameless")) done.done(-2, null, s);
        else if (!s.optBoolean("ready") || !d.invitation) done.done(0, wrong, s);
        else on.act(() -> Core.json("accept", d.code, d.them, d.scanned && d.met ? 1 : 0).optInt("n"), n -> done.done(n, wrong, s),
            no -> done.done(0, no, s));
    }
}
