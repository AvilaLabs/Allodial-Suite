package org.avilalabs.allodialhandover;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Bundle;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Asks the other app for this one's part of the key. Nobody sees this page itself, only that of the other app. What was asked is only in
 * memory. If Android ends the app in between, nothing has happened, and somebody can ask again.
 */
public final class Ask extends Activity {
    /** Why there is no part: somebody said no, there is none, they want another key for this app, or the answer was wrong. */
    public static final int NO = 0, NONE = 1, ANOTHER = 2, WRONG = 3;

    public interface Then {
        /** The 16 bytes that the drawing of the key is made from, and the part. */
        void got(byte[] drawing, byte[] part);

        void not(int why);
    }

    static final int VERSION = 1;
    private static Rust rust;
    private static Then then;
    private static String who;
    private static byte[] question;

    /** Whether the other app is on this phone and from the same maker. */
    public static boolean can(Activity from, String who) { return Kin.is(from, who); }

    public static void start(Activity from, Rust rust, String who, Then then) {
        Ask.rust = rust;
        Ask.who = who;
        Ask.then = then;
        question = null;
        from.startActivity(new Intent(from, Ask.class).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b != null || then == null) {
            if (question == null) finish();
            return;
        }
        question = rust.run(Rust.QUESTION, new byte[0], new byte[0]);
        if (question == null || !Kin.is(this, who)) {
            end(WRONG);
            return;
        }
        try {
            startActivityForResult(new Intent().setComponent(new ComponentName(who, who + ".Give")).putExtra("version", VERSION)
                .putExtra("question", Arrays.copyOfRange(question, 32, question.length)), 1);
        } catch (android.content.ActivityNotFoundException | SecurityException e) {
            end(NONE); // an earlier version, which has nothing for this app
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (then == null || question == null) {
            finish();
            return;
        }
        if (result != RESULT_OK) {
            end(result == Allow.NONE ? NONE : result == Allow.ANOTHER ? ANOTHER : NO);
            return;
        }
        byte[] answer = null;
        try {
            if (data != null) answer = data.getByteArrayExtra("answer");
        } catch (RuntimeException e) {
            // Something in it that this app doesn't know.
        }
        // It is looked at again who that was, as the other app can have been replaced meanwhile.
        byte[] got = answer == null || answer.length > 1000 || !Kin.is(this, who) ? null
            : rust.run(Rust.READ, Part.both(Arrays.copyOf(question, 32), getPackageName().getBytes(StandardCharsets.UTF_8)), answer);
        if (got == null) {
            end(WRONG);
            return;
        }
        Then t = clear();
        finish();
        t.got(Arrays.copyOf(got, 16), Arrays.copyOfRange(got, 16, got.length));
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
        then = null;
        return t;
    }

    @Override public void finish() {
        super.finish();
        overridePendingTransition(0, 0);
    }
}
