package org.avilalabs.allodialsuite;

import java.io.IOException;
import java.io.InputStream;
import java.util.function.Supplier;

/** An answer that isn't there yet. Whoever reads it waits, and nobody else has to. */
final class Later extends InputStream {
    private Supplier<byte[]> from;
    private byte[] all;
    private int at;

    Later(Supplier<byte[]> from) { this.from = from; }

    private byte[] all() {
        if (from != null) {
            all = from.get();
            from = null;
        }
        return all;
    }

    @Override public int read() { return at < all().length ? all[at++] & 255 : -1; }

    @Override public int read(byte[] to, int start, int n) throws IOException {
        int left = all().length - at;
        if (left <= 0) return -1;
        n = Math.min(n, left);
        System.arraycopy(all, at, to, start, n);
        at += n;
        return n;
    }
}
