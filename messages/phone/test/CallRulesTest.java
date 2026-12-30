package org.avilalabs.allodialmessages;

/** Runs without Android: javac -d DIR CallRules.java CallRulesTest.java, java -ea -cp DIR org.avilalabs.allodialmessages.CallRulesTest */
final class CallRulesTest {
    private static final long MS = 1_000_000;

    /** Pictures come every 33 ms, and the decoder can only begin with a whole one. `fails` of them don't work. How many are asked for, and when it works. */
    private static long[] decoder(int fails) {
        CallRules.Asks asks = new CallRules.Asks();
        long asked = 0, comes = -1;
        for (long at = 0; at < 60_000 * MS; at += 33 * MS) {
            boolean whole = comes >= 0 && at >= comes;
            if (whole) comes = -1;
            if (whole && fails-- <= 0) return new long[] {asked, at / MS};
            if (asks.now(at)) {
                asked++;
                comes = at + 200 * MS;
            }
        }
        return new long[] {asked, -1};
    }

    public static void main(String[] args) {
        // The first whole one that doesn't work was the end of all pictures before.
        assert decoder(0)[0] == 1 && decoder(0)[1] < 300;
        assert decoder(1)[0] == 2 && decoder(1)[1] < 900 : decoder(1)[1];
        assert decoder(3)[1] > 0 && decoder(3)[1] < 4000 : decoder(3)[1];
        // A decoder that never works doesn't fill the line with whole pictures.
        assert decoder(1000)[1] == -1 && decoder(1000)[0] < 20 : decoder(1000)[0];
        CallRules.Asks asks = new CallRules.Asks();
        assert asks.now(0) && !asks.now(499 * MS) && asks.now(500 * MS) && !asks.now(1499 * MS);
        asks.works();
        assert !asks.now(1499 * MS) && asks.now(1500 * MS) && asks.now(2000 * MS);

        // A decoder that needs two seconds to begin isn't stuck, and one that never has room is.
        CallRules.Patience patience = new CallRules.Patience();
        patience.begins(10_000 * MS);
        assert !patience.ends(10_100 * MS, 12_900 * MS) && patience.ends(10_100 * MS, 13_100 * MS);
        patience.sign(12_000 * MS);
        assert !patience.ends(11_900 * MS, 12_900 * MS) && patience.ends(11_900 * MS, 13_100 * MS);
        // After a time without pictures it has as long as always.
        assert !patience.ends(60_000 * MS, 60_900 * MS) && patience.ends(60_000 * MS, 61_100 * MS);
        // One that is slow and goes on is never stuck.
        for (long at = 70_000; at < 90_000; at += 900) {
            patience.sign(at * MS);
            assert !patience.ends(70_000 * MS, (at + 890) * MS);
        }

        CallRules.Tries tries = new CallRules.Tries();
        assert tries.may(0) && !tries.failed(0) && tries.may(0);
        assert !tries.failed(1) && !tries.may(499 * MS) && tries.may(501 * MS);
        assert tries.failed(501 * MS) && !tries.may(1500 * MS) && tries.may(1502 * MS);
        // The next kind gets three as well.
        assert !tries.failed(1502 * MS) && !tries.failed(1503 * MS) && tries.failed(4000 * MS);
        // What failed once and then worked for a while doesn't count any more.
        tries = new CallRules.Tries();
        for (int i = 0; i < 20; i++) {
            assert !tries.failed(i * 10_000 * MS) && !tries.failed(i * 10_000 * MS + 1);
            tries.works();
        }

        // Pictures go in at 30 a second and come out 15 ms later.
        CallRules.Flow flow = new CallRules.Flow();
        assert flow.isEmpty();
        long at = 0;
        for (int i = 0; i < 300; i++, at += 33 * MS) {
            flow.puts(at);
            flow.put();
            assert !flow.stands(at);
            flow.out();
        }
        assert flow.isEmpty() && !flow.stands(at + 60_000 * MS);
        // From here on nothing comes out.
        long from = at;
        while (!flow.stands(at)) {
            flow.puts(at);
            flow.put();
            at += 33 * MS;
            assert at < from + 1100 * MS;
        }
        assert at >= from + 1000 * MS;
        // A few that wait are none, as when no more are wanted.
        flow = new CallRules.Flow();
        for (int i = 0; i < 9; i++) {
            flow.puts(i);
            flow.put();
        }
        assert !flow.stands(5000 * MS);
        // The queue is full after a few already, and the next one doesn't get in.
        flow.puts(5000 * MS);
        flow.out();
        assert !flow.stands(5999 * MS) && flow.stands(6000 * MS) && !flow.isEmpty();
        flow.put();
        assert !flow.stands(6000 * MS) && flow.isEmpty();
        System.out.println("The rules of a call are fine.");
    }
}
