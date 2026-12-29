package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;

/**
 * What was meant by where the fingers were. It is written in Rust. One word is open in it at a time, and all of it is called from the thread
 * of the screen, since a touch takes it far less than a millisecond.
 */
final class Core {
    private static final int START = 0, RESUME = 1, LOOK = 2, FINISH = 3, PICK = 4, UNWANTED = 5, OWN = 6, FORGET = 7, REPLACE = 8, TYPED = 9,
        LIST = 10, LEAVE = 11, STUDY = 13;
    static final int NEVER = 0, CAREFUL = 1, NORMAL = 2;
    private static final byte[] NONE = {};

    static { System.loadLibrary("keyboard"); }

    /** The language lies in the app as it is and is only mapped, so the phone reads just the pages that are needed. It has to stay reachable. */
    private static ByteBuffer words;
    private static Core one;

    private final long at;
    /** What is offered now, the likeliest first. */
    String[] choices = {};
    /** The first of them is what a space will put there. */
    boolean auto;
    /** What was typed is a word. */
    boolean fine = true;

    private Core(long at) { this.at = at; }

    /** The same one for the keyboard and the pages of the app. It has learned nothing yet: Store does that. */
    static Core get(Context c) {
        if (one != null) return one;
        try (AssetFileDescriptor f = c.getAssets().openFd("en_US.words"); FileInputStream in = f.createInputStream()) {
            words = in.getChannel().map(FileChannel.MapMode.READ_ONLY, f.getStartOffset(), f.getLength());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        long at = open(words, NONE);
        if (at == 0) throw new IllegalStateException("the language can't be read");
        return one = new Core(at);
    }

    private static native long open(ByteBuffer words, byte[] own);
    private static native void keys(long at, float[] keys);
    private static native void mode(long at, int correct, boolean learn);
    private static native int tap(long at, float x, float y, boolean up, boolean again);
    private static native void put(long at, int c, boolean instead);
    private static native boolean back(long at);
    private static native boolean glide(long at, float[] way, int n, int how, float tall);
    private static native void cloud(long at, int letter, float[] out);
    private static native byte[] ask(long at, int what, byte[] arg);

    /** Null if the key isn't one. These two know nothing of the rest and may be called from any thread. */
    static native byte[] seal(byte[] key, byte[] nonce, byte[] plain);

    /** Null if it wasn't sealed with this key, or was changed since. */
    static native byte[] unseal(byte[] key, byte[] file);

    private String ask(int what, String arg) {
        return new String(ask(at, what, arg.isEmpty() ? NONE : arg.getBytes(StandardCharsets.UTF_8)), StandardCharsets.UTF_8);
    }

    /** Across and down for each letter, in keys, then left, right and top of the space bar. */
    void keys(float[] k) { keys(at, k); }

    /** Nothing can be kept, so nothing is learned either, whatever is chosen. */
    private boolean deaf;
    private int correct = NORMAL;

    void mode(int correct, boolean learn) { mode(at, this.correct = correct, learn && !deaf); }

    void deaf(boolean is) {
        deaf = is;
        if (is) {
            mode(correct, false);
            own("");
        }
    }

    /** The letter for a touch, at once. */
    char tap(float x, float y, boolean up) { return (char) tap(at, x, y, up, false); }

    /** The finger slid on, and the last letter becomes the one that is under it now. */
    char slide(float x, float y) { return (char) tap(at, x, y, false, true); }

    void put(int c) { put(at, c, false); }

    void change(int c) { put(at, c, true); }

    boolean back() { return back(at); }

    /** Somebody writes here now, after this. */
    void start(CharSequence before) { ask(START, before.toString()); }

    void resume(String word) { ask(RESUME, word); }

    String typed() { return ask(TYPED, ""); }

    /** `way` has across, down and milliseconds `n` times. `how` is 0, 1 for a large first letter and 2 for all large. */
    boolean glide(float[] way, int n, int how, float tall) { return glide(at, way, n, how, tall); }

    void look() {
        String s = ask(LOOK, "");
        auto = s.charAt(0) == '1';
        fine = s.charAt(1) == '1';
        choices = s.length() > 4 ? s.substring(4).split("\n") : new String[0];
    }

    /** The word is over. What is to stand there now. */
    String finish() { return ask(FINISH, ""); }

    /** One of the choices, or what was typed if it is less than 0. */
    String pick(int i) { return ask(PICK, i < 0 ? "" : String.valueOf(i)); }

    /** What was put there by the last correction, and what had been typed. Null if there was none. */
    String[] unwanted() {
        String s = ask(UNWANTED, "");
        return s.isEmpty() ? null : s.split("\n");
    }

    void leave() { ask(LEAVE, ""); }

    String own() { return ask(OWN, ""); }

    void own(String all) { ask(REPLACE, all); }

    void forget(String word) { ask(FORGET, word); }

    /** The words that only this person has, a line for each: how often, and the word. A plus says that it was kept on purpose. */
    String[] list() {
        String s = ask(LIST, "");
        return s.isEmpty() ? new String[0] : s.split("\n");
    }

    void cloud(int letter, float[] out) { cloud(at, letter, out); }

    /**
     * Learns the thumbs from given sentences. The answer has how many letters there were and how many missed their key, then for the second half how
     * many words there were, and how many of them were wrong as they were hit, with the correction for everybody, and with what the first half taught.
     */
    int[] study(String text) {
        String[] t = ask(STUDY, text).split(" ");
        int[] n = new int[t.length];
        for (int i = 0; i < n.length; i++) n[i] = Integer.parseInt(t[i]);
        return n;
    }
}
