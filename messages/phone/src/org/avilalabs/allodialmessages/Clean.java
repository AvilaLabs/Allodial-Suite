package org.avilalabs.allodialmessages;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Set;

/**
 * Takes out of a picture or a video what one doesn't see: where and when it was taken, with which phone, and what other apps wrote into it.
 * The picture itself isn't touched, so it keeps its quality.
 */
final class Clean {
    /** What of a movie may stay. Anything in it that isn't known is blanked, since every maker of phones has boxes of their own. */
    private static final Set<String> TOP = Set.of("ftyp", "moov", "mdat", "free", "skip", "wide"),
        MOVIE = Set.of("mvhd", "trak", "mvex", "iods"), TRACK = Set.of("tkhd", "edts", "mdia", "tref", "tapt");

    private Clean() { }

    /** What it is by its first bytes: jpg, png, webp, gif, mp4, heic, or nothing that is known here. */
    static String kind(byte[] b) {
        if (b.length < 16) return "";
        if ((b[0] & 255) == 0xff && (b[1] & 255) == 0xd8) return "jpg";
        if ((b[0] & 255) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "png";
        if (at(b, 0, "RIFF") && at(b, 8, "WEBP")) return "webp";
        if (at(b, 0, "GIF8")) return "gif";
        if (!at(b, 4, "ftyp")) return "";
        for (String s : new String[] {"heic", "heix", "hevc", "heim", "heis", "mif1", "msf1", "avif", "avis"}) if (at(b, 8, s)) return "heic";
        return "mp4";
    }

    /** The same without the hidden parts, or null if that can't be done safely. */
    static byte[] of(byte[] b) {
        try {
            return switch (kind(b)) {
                case "jpg" -> jpeg(b);
                case "png" -> png(b);
                case "webp" -> webp(b);
                case "gif" -> gif(b);
                case "mp4" -> movie(b);
                default -> null;
            };
        } catch (IndexOutOfBoundsException | IllegalArgumentException | java.nio.BufferUnderflowException e) {
            return null; // it isn't put together as it should be
        }
    }

    private static boolean at(byte[] b, int i, String s) {
        if (i < 0 || i + s.length() > b.length) return false;
        for (int k = 0; k < s.length(); k++) if (b[i + k] != s.charAt(k)) return false;
        return true;
    }

    private static int two(byte[] b, int i) { return (b[i] & 255) << 8 | b[i + 1] & 255; }

    private static long four(byte[] b, int i) { return (long) two(b, i) << 16 | two(b, i + 2); }

    // -- JPEG: segments up to the first scan, and then the picture

    private static byte[] jpeg(byte[] b) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(b.length);
        o.write(b, 0, 2);
        int i = 2, way = 1;
        ByteArrayOutputStream rest = new ByteArrayOutputStream(b.length);
        while (true) {
            if ((b[i] & 255) != 0xff) return null;
            int m = b[i + 1] & 255;
            if (m == 0xff) {
                i++;
                continue;
            }
            if (m == 0xd9) {
                rest.write(b, i, 2);
                break;
            }
            int size = two(b, i + 2), end = i + 2 + size;
            if (size < 2 || end > b.length) return null;
            boolean keep = m < 0xe0 || m == 0xe0 && at(b, i + 4, "JFIF") || m == 0xe2 && at(b, i + 4, "ICC_PROFILE") || m == 0xee && at(b, i + 4, "Adobe");
            if (m == 0xe1 && at(b, i + 4, "Exif")) way = turned(b, i + 10, end);
            if (keep) rest.write(b, i, end - i);
            i = end;
            if (m != 0xda) continue;
            // The scan ends at the next marker that isn't part of it. After the end of the picture some phones put a second one, or a film.
            while (true) {
                int from = i;
                while (!((b[i] & 255) == 0xff && b[i + 1] != 0 && ((b[i + 1] & 255) < 0xd0 || (b[i + 1] & 255) > 0xd7))) i++;
                rest.write(b, from, i - from);
                break;
            }
        }
        // Which way is up isn't secret, and without it the picture would lie on its side.
        if (way > 1 && way < 9) o.writeBytes(new byte[] {(byte) 0xff, (byte) 0xe1, 0, 34, 'E', 'x', 'i', 'f', 0, 0, 'M', 'M', 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3,
            0, 0, 0, 1, 0, (byte) way, 0, 0, 0, 0, 0, 0});
        o.writeBytes(rest.toByteArray());
        return o.toByteArray();
    }

    /** The orientation in the first directory of an EXIF part. */
    private static int turned(byte[] b, int from, int end) {
        if (from + 8 > end) return 1;
        ByteBuffer t = ByteBuffer.wrap(b, from, end - from).slice();
        t.order(at(b, from, "II") ? java.nio.ByteOrder.LITTLE_ENDIAN : java.nio.ByteOrder.BIG_ENDIAN);
        int d = t.getInt(4);
        if (d < 8 || d + 2 > t.limit()) return 1;
        int n = t.getShort(d) & 0xffff;
        for (int k = 0; k < n && d + 14 + 12 * k <= t.limit(); k++) if ((t.getShort(d + 2 + 12 * k) & 0xffff) == 0x112) return t.getShort(d + 10 + 12 * k);
        return 1;
    }

    // -- PNG and WebP: rows of named parts

    private static byte[] png(byte[] b) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(b.length);
        o.write(b, 0, 8);
        Set<String> keep = Set.of("IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "cICP", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT");
        for (int i = 8; i < b.length;) {
            long size = four(b, i);
            String name = new String(b, i + 4, 4, StandardCharsets.ISO_8859_1);
            if (size > b.length || i + 12 + size > b.length) return null;
            if (keep.contains(name)) o.write(b, i, (int) size + 12);
            i += (int) size + 12;
            if (name.equals("IEND")) return o.toByteArray();
        }
        return null;
    }

    private static byte[] webp(byte[] b) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(b.length);
        o.write(b, 0, 12);
        ByteBuffer l = ByteBuffer.wrap(b).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        Set<String> keep = Set.of("VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP");
        for (int i = 12; i + 8 <= b.length;) {
            int size = l.getInt(i + 4), all = 8 + size + (size & 1);
            String name = new String(b, i, 4, StandardCharsets.ISO_8859_1);
            if (size < 0 || i + 8 + size > b.length) return null;
            byte[] part = Arrays.copyOfRange(b, i, i + all);
            // The flags for EXIF and XMP go with them.
            if (name.equals("VP8X")) part[8] &= ~0x0c;
            if (keep.contains(name)) o.writeBytes(part);
            i += all;
        }
        byte[] out = o.toByteArray();
        ByteBuffer.wrap(out).order(java.nio.ByteOrder.LITTLE_ENDIAN).putInt(4, out.length - 8);
        return out;
    }

    // -- GIF: comments and the notes of programs go, except for how often it repeats

    private static byte[] gif(byte[] b) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(b.length);
        int i = 13 + ((b[10] & 0x80) != 0 ? 3 << (b[10] & 7) + 1 : 0);
        o.write(b, 0, i);
        while (true) {
            int from = i, what = b[i] & 255;
            if (what == 0x3b) {
                o.write(0x3b);
                return o.toByteArray();
            }
            boolean keep = true;
            if (what == 0x21) {
                int label = b[i + 1] & 255;
                keep = label == 0xf9 || label == 0xff && at(b, i + 3, "NETSCAPE2.0");
                i += 2;
            } else if (what == 0x2c) i += 11 + ((b[i + 9] & 0x80) != 0 ? 3 << (b[i + 9] & 7) + 1 : 0);
            else return null;
            while (b[i] != 0) i += (b[i] & 255) + 1;
            i++;
            if (keep) o.write(b, from, i - from);
        }
    }

    // -- MP4 and QuickTime: boxes in boxes. Nothing may move, since the film is found by its place, so what goes is overwritten.

    private static byte[] movie(byte[] b) {
        byte[] o = b.clone();
        return boxes(o, 0, o.length, TOP, 0) ? o : null;
    }

    private static boolean boxes(byte[] b, int from, int end, Set<String> keep, int deep) {
        boolean film = false;
        for (int i = from; i < end;) {
            if (i + 8 > end) return deep > 0;
            long size = four(b, i);
            int head = 8;
            if (size == 1) {
                size = four(b, i + 8) << 32 | four(b, i + 12);
                head = 16;
            } else if (size == 0) size = end - i;
            if (size < head || size > end - i) return false;
            String name = new String(b, i + 4, 4, StandardCharsets.ISO_8859_1);
            int in = i + head, to = i + (int) size;
            if (name.equals("moof")) return false; // in pieces, and its places are counted in another way
            if (!keep.contains(name)) blank(b, i, in, to);
            else switch (name) {
                case "moov" -> {
                    film = true;
                    if (!boxes(b, in, to, MOVIE, 1)) return false;
                }
                case "trak" -> {
                    // A track that is neither picture nor sound can hold the way that was walked while filming.
                    String of = handler(b, in, to);
                    if (!of.equals("vide") && !of.equals("soun")) return false;
                    if (!boxes(b, in, to, TRACK, 2)) return false;
                }
                case "mdia" -> { if (!boxes(b, in, to, Set.of("mdhd", "hdlr", "minf"), 3)) return false; }
                case "mvhd", "tkhd", "mdhd" -> Arrays.fill(b, in + 4, in + (b[in] == 1 ? 20 : 12), (byte) 0); // when it was made
                case "hdlr" -> Arrays.fill(b, in + 24, to, (byte) 0); // who made it
                case "free", "skip", "wide" -> Arrays.fill(b, in, to, (byte) 0);
                default -> { }
            }
            i = to;
        }
        return deep > 0 || film;
    }

    private static void blank(byte[] b, int i, int in, int to) {
        for (int k = 0; k < 4; k++) b[i + 4 + k] = (byte) "free".charAt(k);
        Arrays.fill(b, in, to, (byte) 0);
    }

    private static String handler(byte[] b, int from, int end) {
        for (int i = from; i + 8 <= end;) {
            int size = (int) four(b, i);
            if (size < 8 || size > end - i) return "";
            if (at(b, i + 4, "mdia")) return handler(b, i + 8, i + size);
            if (at(b, i + 4, "hdlr")) return new String(b, i + 16, 4, StandardCharsets.ISO_8859_1);
            i += size;
        }
        return "";
    }
}
