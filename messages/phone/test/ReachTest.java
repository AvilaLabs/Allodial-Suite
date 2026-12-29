package org.avilalabs.allodialmessages;

import java.util.List;
import org.avilalabs.allodialmessages.Reach.Need;

/** Runs without Android: javac -d DIR Reach.java ReachTest.java, java -ea -cp DIR org.avilalabs.allodialmessages.ReachTest */
final class ReachTest {
    public static void main(String[] args) {
        Reach.Is is = new Reach.Is();
        assert Reach.missing(is).isEmpty();

        // A new phone, on which nobody has allowed anything.
        is.notices = is.awake = is.screen = false;
        assert Reach.missing(is).equals(List.of(Need.NOTICES, Need.SLEEP)) : Reach.missing(is);
        assert Reach.tells(Reach.missing(is), false, "") == Need.NOTICES;
        is.notices = true;
        assert Reach.missing(is).equals(List.of(Need.SLEEP, Need.SCREEN));

        // The person left it as it was, so the app is quiet about it, but not about something new.
        String left = Reach.names(Reach.missing(is));
        assert Reach.tells(Reach.missing(is), true, left) == null;
        is.notices = false;
        assert Reach.tells(Reach.missing(is), true, left) == Need.NOTICES;

        // Quiet on purpose is no mistake, and only the list in the settings has it.
        is = new Reach.Is();
        is.disturb = is.silent = true;
        assert Reach.missing(is).equals(List.of(Need.DISTURB, Need.SILENT));
        assert Reach.tells(Reach.missing(is), true, "") == null && Reach.tells(Reach.missing(is), false, "") == null;

        // Closed on purpose, so a missing connection says nothing.
        is = new Reach.Is();
        is.receives = is.line = false;
        assert Reach.missing(is).equals(List.of(Need.CLOSED));

        // A name that is part of another one isn't the same.
        assert !Reach.has("SCREENS", Need.SCREEN) && Reach.has("SLEEP SCREEN", Need.SCREEN);
        for (Need n : Need.values()) assert !Reach.title(n).isEmpty() && !Reach.why(n).isEmpty();
        System.out.println("all is well");
    }
}
