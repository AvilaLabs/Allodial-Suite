package org.avilalabs.allodialhandover;

/** The part that is written in Rust, `run` in core/src/part.rs. Each app has it in a library of its own. */
public interface Rust {
    int QUESTION = 0, ANSWER = 1, READ = 2, KEEP = 3, KEPT = 4, DRIVE = 5, MESSAGES = 6, PAY = 7;

    /** Null if there is no answer. */
    byte[] run(int what, byte[] a, byte[] b);

    /** Which of them makes the part for an app. */
    static int of(String app) { return app.equals(Kin.DRIVE) ? DRIVE : app.equals(Kin.PAY) ? PAY : MESSAGES; }
}
