package org.avilalabs.allodialmessages;

import java.util.ArrayList;
import java.util.List;

/**
 * Whether a call gets through to somebody who isn't looking at the phone, and what stands in the way. Android isn't asked anything here, so it can be
 * tried on a computer. `Ask` does that part.
 */
final class Reach {
    enum Need {
        /** The app is to receive only while it is open. */
        CLOSED,
        /** Android shows nothing that comes from this app. */
        NOTICES,
        /** Somebody has turned off the kind of notification that rings. */
        RINGING,
        /** Android ends the app when nobody uses it. */
        STRICT,
        /** Android cuts the connection while the phone sleeps. */
        SLEEP,
        /** A call is only a line at the top, also on a locked phone. */
        SCREEN,
        /** There is no connection to the server at this moment. */
        LINE,
        /** The person wants to have quiet now. That isn't a mistake, and they are only told when they ask. */
        DISTURB, SILENT
    }

    /** How the phone is now. Everything is as it should be at first. */
    static final class Is {
        boolean receives = true, notices = true, ringing = true, free = true, awake = true, screen = true, line = true, disturb, silent;
    }

    private Reach() { }

    /** All that stands in the way, the most important first. */
    static List<Need> missing(Is is) {
        List<Need> all = new ArrayList<>();
        if (!is.receives) all.add(Need.CLOSED);
        if (!is.notices) all.add(Need.NOTICES);
        // Without notifications at all, this one says nothing new.
        else if (!is.ringing) all.add(Need.RINGING);
        if (!is.free) all.add(Need.STRICT);
        if (!is.awake) all.add(Need.SLEEP);
        if (is.notices && !is.screen) all.add(Need.SCREEN);
        if (is.receives && !is.line) all.add(Need.LINE);
        if (is.disturb) all.add(Need.DISTURB);
        if (is.silent) all.add(Need.SILENT);
        return all;
    }

    /** Calls are missed because of it, and Android can be told otherwise. */
    static boolean harms(Need n) {
        return switch (n) {
            case NOTICES, RINGING, STRICT, SLEEP -> true;
            default -> false;
        };
    }

    /** Android asks the person for it. */
    static boolean asks(Need n) { return harms(n) || n == Need.SCREEN; }

    /** What the list of conversations should say, or null. `asked` is whether the app has asked before, and `left` what the person left as it is then. */
    static Need tells(List<Need> missing, boolean asked, String left) {
        for (Need n : missing) if (asked ? harms(n) && !has(left, n) : asks(n)) return n;
        return null;
    }

    static boolean has(String left, Need n) { return (" " + left + " ").contains(" " + n + " "); }

    static String names(List<Need> all) {
        StringBuilder s = new StringBuilder();
        for (Need n : all) s.append(s.length() == 0 ? "" : " ").append(n);
        return s.toString();
    }

    static String title(Need n) {
        return switch (n) {
            case CLOSED -> "Receive while the app is closed";
            case NOTICES -> "Show notifications";
            case RINGING -> "Let calls make a sound";
            case STRICT -> "Run while you do something else";
            case SLEEP -> "Stay connected while the phone sleeps";
            case SCREEN -> "Show calls on the locked screen";
            case LINE -> "No connection to your server";
            case DISTURB -> "Do Not Disturb is on";
            case SILENT -> "The phone is on silent";
        };
    }

    static String why(Need n) {
        return switch (n) {
            case CLOSED -> "Now nothing arrives once you close it.";
            case NOTICES -> "Without them you don't see or hear that somebody calls.";
            case RINGING -> "Incoming calls are turned down in Android's settings for this app.";
            case STRICT -> "The battery use of this app is restricted in Android's settings, so it can't stay connected.";
            case SLEEP -> "Otherwise Android cuts the connection after a while, and you only see later that somebody called.";
            case SCREEN -> "Otherwise a call is only a small line on it.";
            case LINE -> "Nobody can call you until it is back. The app keeps trying.";
            case DISTURB -> "Calls are shown and make no sound, unless you let them through in Android's settings.";
            case SILENT -> "Calls are shown and make no sound.";
        };
    }
}
