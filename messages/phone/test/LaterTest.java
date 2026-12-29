package org.avilalabs.allodialmessages;

import java.util.ArrayList;
import java.util.List;

/** Runs without Android: javac -d DIR Later.java LaterTest.java, java -ea -cp DIR org.avilalabs.allodialmessages.LaterTest */
final class LaterTest {
    private static final class Video implements Later.Piece {
        String id;
        boolean bad;

        @Override public String id() { return id; }

        @Override public boolean done() { return id != null; }

        @Override public boolean bad() { return bad; }
    }

    public static void main(String[] args) {
        List<Later> out = new ArrayList<>();
        List<Later.Piece> wrong = new ArrayList<>();

        // Two videos, one of them ready. Send was tapped, and somebody went back to the list.
        Video a = new Video(), b = new Video();
        a.id = "a";
        Later.add(1, "look", List.of(a, b), out::add, wrong::add);
        assert out.isEmpty() && Later.waits(1) && !Later.waits(2);
        assert Later.comes(1) && Later.holds("a") && !Later.holds("b");
        assert Later.waits(1, "look ") && !Later.waits(1, "something new");
        Later.look();
        assert out.isEmpty();

        // The other one gets ready, and all of it goes out, once.
        b.id = "b";
        Later.look();
        Later.look();
        assert out.size() == 1 && Later.waits(1) && !Later.comes(1);
        out.get(0).over(true);
        assert !Later.waits(1) && Later.holds("a") && Later.holds("b");
        Later.look();
        assert out.size() == 1 && wrong.isEmpty();

        // One of them can't be read. Nothing goes out, and the other one is a draft again.
        Video c = new Video(), d = new Video();
        c.id = "c";
        Later.add(1, "", List.of(c, d), out::add, wrong::add);
        d.bad = true;
        Later.look();
        assert out.size() == 1 && wrong.equals(List.of(d)) && !Later.waits(1) && !Later.holds("c");

        // It was ready in the same moment.
        Later.add(2, "", List.of(c), out::add, wrong::add);
        assert out.size() == 2;

        // The program said no, so it is a draft again.
        out.get(1).over(false);
        assert !Later.waits(2) && !Later.holds("c");

        // One that waits doesn't hold up another.
        Video e = new Video(), f = new Video();
        Later.add(1, "", List.of(e), out::add, wrong::add);
        Later.add(3, "", List.of(f), out::add, wrong::add);
        f.id = "f";
        Later.look();
        assert out.size() == 3 && Later.waits(1);
        System.out.println("all is well");
    }
}
