package org.avilalabs.allodialmessages;

import java.util.List;
import org.avilalabs.allodialmessages.Route.Kind;
import org.avilalabs.allodialmessages.Route.Way;

/** Runs without Android: javac -d DIR Route.java RouteTest.java, java -ea -cp DIR org.avilalabs.allodialmessages.RouteTest */
final class RouteTest {
    private static final Way EAR = new Way(1, Kind.EAR, ""), LOUD = new Way(2, Kind.SPEAKER, ""), WIRE = new Way(3, Kind.WIRE, ""), BUDS = new Way(4, Kind.AIR, "Buds"),
        AID = new Way(5, Kind.AID, ""), WATCH = new Way(6, Route.air("Pixel Watch 4"), "Pixel Watch 4"), CAR = new Way(7, Route.air("Car Kit"), "Car Kit");

    private static void at(Route r, Way w) { assert r.now().equals(w) : r.now() + " instead of " + w; }

    public static void main(String[] args) {
        // A voice call at the ear, and a video call on the loudspeaker.
        Route r = new Route(false);
        assert r.are(List.of(EAR, LOUD));
        at(r, EAR);
        Route v = new Route(true);
        v.are(List.of(EAR, LOUD));
        at(v, LOUD);

        // Headphones are taken when they come, and afterward it is back at the ear.
        assert r.are(List.of(EAR, LOUD, BUDS));
        at(r, BUDS);
        assert !r.are(List.of(EAR, LOUD, BUDS));
        assert r.are(List.of(EAR, LOUD)) && r.lost();
        at(r, EAR);

        // In a video call they don't end on the loudspeaker either, and the person can choose it.
        v.are(List.of(EAR, LOUD, BUDS));
        v.are(List.of(EAR, LOUD));
        at(v, EAR);
        assert v.lost() && v.choose(2) && !v.lost();
        at(v, LOUD);

        // What was chosen stays, until something new is put on.
        r.are(List.of(EAR, LOUD, BUDS));
        r.choose(2);
        assert !r.are(List.of(EAR, LOUD, BUDS));
        at(r, LOUD);
        r.are(List.of(EAR, LOUD));
        at(r, LOUD);
        r.are(List.of(EAR, LOUD, WIRE));
        at(r, WIRE);

        // With two of them, the second one takes over when the first is gone.
        r.are(List.of(EAR, LOUD, WIRE, BUDS));
        at(r, BUDS);
        r.are(List.of(EAR, LOUD, WIRE));
        at(r, WIRE);
        assert !r.lost();

        // The one that isn't used can go without a change.
        r.are(List.of(EAR, LOUD, WIRE, AID));
        r.choose(3);
        assert !r.are(List.of(EAR, LOUD, WIRE));

        // What was connected before the call is used from the start, and a watch only if somebody wants it.
        r = new Route(true);
        r.are(List.of(EAR, LOUD, WATCH, AID));
        at(r, AID);
        r = new Route(false);
        r.are(List.of(EAR, LOUD));
        assert !r.are(List.of(EAR, LOUD, WATCH));
        at(r, EAR);
        assert r.choose(6) && r.now().title().equals("Pixel Watch 4");
        assert CAR.worn() && !WATCH.worn();

        // Pictures begin. At the ear nobody would see them, but what was chosen stays.
        r = new Route(false);
        r.are(List.of(EAR, LOUD));
        assert r.video();
        at(r, LOUD);
        r = new Route(false);
        r.are(List.of(EAR, LOUD, BUDS));
        assert !r.video();
        r = new Route(false);
        r.are(List.of(EAR, LOUD));
        r.choose(1);
        assert !r.video();

        // A tablet has no ear piece, and a number that nobody knows does nothing.
        r = new Route(false);
        r.are(List.of(LOUD));
        at(r, LOUD);
        assert !r.choose(99);
        r.are(List.of());
        assert r.now() == null;
        System.out.println("all is well");
    }
}
