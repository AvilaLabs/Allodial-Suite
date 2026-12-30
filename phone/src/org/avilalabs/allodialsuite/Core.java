package org.avilalabs.allodialsuite;

import java.nio.charset.StandardCharsets;

/** The program itself, which is written in Rust and has the page and the sealed files. */
final class Core {
    static final int OPEN = 0, FILE = 1, ASK = 2, MAIL = 3, WRAP = 4, UNWRAP = 5, PART = 6, SERVER = 7, REST = 8, DIAL = 9;
    static final byte[] NONE = {};

    static { System.loadLibrary("suite"); }

    private Core() { }

    /** The first byte of the answer says how it went, and the rest is the answer or why there is none. */
    private static native byte[] call(int what, byte[] a, byte[] b);

    /** Called from Rust, on any of its threads. */
    private static byte[] dial(byte[] address) { return Line.dial(address); }

    static byte[] run(int what, byte[] a, byte[] b) {
        try {
            byte[] r = call(what, a, b);
            if (r != null) return r;
        } catch (OutOfMemoryError e) {
            // said below
        }
        return said(4, "There isn't enough memory for this.");
    }

    static byte[] said(int how, String why) {
        byte[] b = bytes(" " + why);
        b[0] = (byte) how;
        return b;
    }

    /** Without the first byte, or null if it didn't work. */
    static byte[] good(int what, byte[] a, byte[] b) {
        byte[] r = run(what, a, b);
        return r[0] == 0 ? java.util.Arrays.copyOfRange(r, 1, r.length) : null;
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    static byte[] unhex(String s) {
        byte[] b = new byte[s.length() / 2];
        for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
        return b;
    }

    static byte[] bytes(String s) { return s.getBytes(StandardCharsets.UTF_8); }

    static String rest(byte[] r) { return new String(r, 1, r.length - 1, StandardCharsets.UTF_8); }
}
