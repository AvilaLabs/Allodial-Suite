package org.avilalabs.allodialhandover;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Bundle;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.IntConsumer;

/**
 * Asks another app for this one's part of the key, or whether both show the same people. Nobody sees this page itself, only that of the other
 * app. What was asked is only in memory. If Android ends the app in between, nothing has happened, and somebody can ask again.
 */
public final class Ask extends Activity {
    /** Why there is no part: somebody said no, there is none, they want another key for this app, the answer was wrong, or one of the two apps is too old
     *  for the other. YES is only for the same people. */
    public static final int NO = 0, NONE = 1, ANOTHER = 2, WRONG = 3, UPDATE = 4, YES = 5;

    public interface Then {
        /** The 16 bytes that the drawing of the key is made from, and the part. */
        void got(byte[] drawing, byte[] part);

        void not(int why);
    }

    static final int VERSION = 2;
    /** The part for Pay with eight wallets makes an answer of 1,001 bytes. */
    private static final int LONGEST = 2000;
    private static Rust rust;
    private static Then then;
    private static String who;
    /** What goes to the other app, until it's there. */
    private static Intent more;
    /** The secret of this one question and its point, if it's about a part. */
    private static byte[] question;
    /** Whether it only says that this app has a key. */
    private static boolean had;

    /** Whether the other app is on this phone and from the same maker. */
    public static boolean can(Activity from, String who) { return Kin.is(from, who); }

    public static void start(Activity from, Rust rust, String who, Then then) {
        byte[] q = rust.run(Rust.QUESTION, new byte[0], new byte[0]);
        if (q == null) {
            then.not(WRONG);
            return;
        }
        Intent i = new Intent().putExtra("question", Arrays.copyOfRange(q, 32, q.length));
        if (Same.shown(from)) i.putExtra("people", new byte[0]); // the key will be the same, so there is nothing to compare
        begin(from, who, i, then);
        Ask.rust = rust;
        question = q;
    }

    /** Asks whether both show the same people. After a YES it is noted here too. */
    public static void people(Activity from, String who, IntConsumer then) {
        byte[] mark = Same.mark(from);
        if (mark == null) then.accept(NONE);
        else begin(from, who, new Intent().putExtra("people", mark), only(then));
    }

    /** This app has a key, so the other one can delete what it keeps for it. If that one has a key too, this app does the same. */
    public static void have(Activity from, String who) {
        if (!Kin.is(from, who)) return;
        begin(from, who, new Intent().putExtra("have", true), only(why -> { if (why == YES) Part.drop(from, who); }));
    }

    private static Then only(IntConsumer then) {
        return new Then() {
            @Override public void got(byte[] drawing, byte[] part) { }

            @Override public void not(int why) { then.accept(why); }
        };
    }

    private static void begin(Activity from, String who, Intent more, Then then) {
        clear();
        Ask.who = who;
        Ask.more = more;
        Ask.then = then;
        had = more.hasExtra("have");
        from.startActivity(new Intent(from, Ask.class).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b != null || more == null) {
            if (then == null) finish();
            return;
        }
        Intent i = more;
        more = null;
        if (!Kin.is(this, who)) {
            end(WRONG);
            return;
        }
        try {
            startActivityForResult(i.setComponent(new ComponentName(who, who + ".Give")).putExtra("version", VERSION), 1);
        } catch (android.content.ActivityNotFoundException | SecurityException e) {
            end(NONE); // an earlier version, which has nothing for this app
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (then == null) {
            finish();
            return;
        }
        if (result != RESULT_OK) {
            end(switch (result) {
                case Allow.NONE -> NONE;
                case Allow.ANOTHER -> ANOTHER;
                case Allow.UPDATE -> UPDATE;
                default -> NO;
            });
            return;
        }
        // It is looked at again who that was, as the other app can have been replaced meanwhile.
        boolean ours = Kin.is(this, who), same = false;
        if (question == null) {
            if (ours && !had) Same.set(this, who, true);
            end(ours ? YES : WRONG);
            return;
        }
        byte[] answer = null;
        try {
            if (data != null) {
                answer = data.getByteArrayExtra("answer");
                same = data.getBooleanExtra("people", false);
            }
        } catch (RuntimeException e) {
            // Something in it that this app doesn't know.
        }
        byte[] got = answer == null || answer.length > LONGEST || !ours ? null
            : rust.run(Rust.READ, Part.both(Arrays.copyOf(question, 32), getPackageName().getBytes(StandardCharsets.UTF_8)), answer);
        if (got == null) {
            end(WRONG);
            return;
        }
        byte[] part = Arrays.copyOfRange(got, 16, got.length);
        Same.note(this, part);
        Same.set(this, who, same);
        Then t = clear();
        finish();
        t.got(Arrays.copyOf(got, 16), part);
    }

    private void end(int why) {
        Then t = clear();
        finish();
        if (t != null) t.not(why);
    }

    private static Then clear() {
        Then t = then;
        if (question != null) Arrays.fill(question, (byte) 0);
        question = null;
        more = null;
        then = null;
        return t;
    }

    @Override public void finish() {
        super.finish();
        overridePendingTransition(0, 0);
    }
}
