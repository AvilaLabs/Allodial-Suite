package org.avilalabs.allodialmessages;

import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ImageDecoder;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.LruCache;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.util.function.Consumer;

/** Pictures and files, on their way in and out. */
final class Pictures {
    static final int LARGEST = 2048;
    static final int FILE_MOST = 60 << 20;
    private static final LruCache<String, Bitmap> SEEN = new LruCache<>(48 << 20) {
        @Override protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };

    private Pictures() { }

    /** Never larger than asked for, whatever the file says about itself. */
    private static Bitmap decode(ImageDecoder.Source s, int most) throws IOException {
        return ImageDecoder.decodeBitmap(s, (d, info, x) -> {
            int w = info.getSize().getWidth(), h = info.getSize().getHeight();
            float f = Math.min(1, most / (float) Math.max(w, h));
            d.setTargetSize(Math.max(1, Math.round(w * f)), Math.max(1, Math.round(h * f)));
            d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
        });
    }

    /** What goes with the next message. For a photo: how large it is as it was taken and made smaller. */
    static final class Shot implements Later.Piece {
        /** Where it was chosen. What was there before the app began anew has none, and what the camera of the app took has `taken`. */
        final Uri from;
        byte[] taken;
        final boolean video, file;
        /** `out` when somebody took it out again, and `seen` once the program said that it has it. */
        boolean bad, original, out, seen;
        /** What it is called in the program. It is kept there with the draft. */
        String id, name = "", why = "";
        int x, y, jobs;
        long ms, full, small;
        byte[] less, little = new byte[0];
        Bitmap look;
        /** Under this one it was written down last. Only for the thread that does it. */
        private String kept;

        Shot(Uri from, boolean video, boolean file) {
            this.from = from;
            this.video = video;
            this.file = file;
        }

        boolean photo() { return !video && !file; }

        /** Whether it is with the draft as it should be. */
        @Override public boolean done() { return id != null && jobs == 0; }

        @Override public String id() { return id; }

        @Override public boolean bad() { return bad; }
    }

    private static final String LARGE = "Videos and files can have up to 60 MB.";

    /**
     * Gets one ready away from the screen and puts it to the draft, so that nothing is left to go wrong when it is sent. `then` is run
     * whenever more is known about it. What can't go along is said now.
     */
    static void attach(MainActivity on, int n, Shot s, Runnable then) {
        s.jobs++;
        MainActivity.PICTURES.execute(() -> {
            try {
                if (s.file) file(on, n, s, then);
                else if (s.video) video(on, n, s, then);
                else photo(on, n, s, then);
            } catch (IOException | RuntimeException e) {
                bad(on, s, LARGE.equals(e.getMessage()) ? LARGE : s.file ? "This file can't be read." : s.video ? "This video can't be read." : "This photo can't be read.", then);
            } catch (OutOfMemoryError e) {
                bad(on, s, "This is too large for the memory of this phone.", then);
            }
        });
    }

    private static void bad(MainActivity on, Shot s, String why, Runnable then) {
        on.main.post(() -> {
            s.jobs--;
            s.why = why;
            s.bad = true;
            then.run();
        });
    }

    private static void photo(MainActivity on, int n, Shot s, Runnable then) throws IOException {
        boolean original = s.original;
        byte[] whole = null;
        if (s.less == null) {
            byte[] raw = raw(on, s);
            whole = whole(raw);
            // The picture is made anew from its dots, so that nothing else that was in the file goes along.
            Bitmap b = white(decode(ImageDecoder.createSource(ByteBuffer.wrap(raw)), LARGEST));
            byte[] less = jpeg(b, 86), little = small(b);
            Bitmap look = little(b);
            long full = whole.length;
            // Everything that the screen looks at is set there.
            on.main.post(() -> {
                s.x = b.getWidth();
                s.y = b.getHeight();
                s.less = less;
                s.little = little;
                s.look = look;
                s.full = full;
                s.small = less.length;
                then.run();
            });
            put(on, n, s, original ? "photo." + kind(whole) : "photo.jpg", original ? whole : less, b.getWidth(), b.getHeight(), little, then);
            return;
        }
        if (original) whole = whole(raw(on, s));
        put(on, n, s, original ? "photo." + kind(whole) : "photo.jpg", original ? whole : s.less, s.x, s.y, s.little, then);
    }

    private static String kind(byte[] b) {
        String k = Clean.kind(b);
        return k.isEmpty() ? "jpg" : k;
    }

    private static void video(MainActivity on, int n, Shot s, Runnable then) throws IOException {
        byte[] raw = raw(on, s), little;
        int x, y;
        try (MediaMetadataRetriever r = new MediaMetadataRetriever()) {
            r.setDataSource(Film.source(raw));
            Bitmap f = r.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (f == null) throw new IOException("");
            x = f.getWidth();
            y = f.getHeight();
            little = small(f);
            Bitmap look = little(f);
            long ms = time(r);
            on.main.post(() -> {
                s.look = look;
                s.ms = ms;
                s.full = s.small = raw.length;
                then.run();
            });
        }
        byte[] clean = Clean.of(raw);
        // The camera of the app writes no place into it.
        if (clean != null || s.taken != null) put(on, n, s, "video.mp4", clean == null ? raw : clean, x, y, little, then);
        else ask(on, s, "This video may say where it was taken, and the app can't remove that from this kind of file.",
            () -> put(on, n, s, "video.mp4", raw, x, y, little, then), then);
    }

    private static void file(MainActivity on, int n, Shot s, Runnable then) throws IOException {
        String said = "";
        try (Cursor c = on.getContentResolver().query(s.from, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) said = c.getString(0);
        } catch (RuntimeException e) {
            said = ""; // another app gives the name, and may do it wrong
        }
        String name = said.isBlank() ? "file" : said;
        on.main.post(() -> {
            s.name = name;
            then.run();
        });
        byte[] raw = bytes(on, s.from), clean = Clean.of(raw), out = clean == null ? raw : clean;
        on.main.post(() -> {
            s.full = s.small = out.length;
            then.run();
        });
        // What a photo says about its place goes here too. Of the kinds that can't be cleaned, somebody decides.
        boolean photo = !Clean.kind(raw).isEmpty() || name.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(tiff?|dng|cr2|cr3|nef|arw|orf|rw2|raf|heic|heif|mov|m4v)");
        if (clean != null || !photo) put(on, n, s, name, out, 0, 0, new byte[0], then);
        else ask(on, s, "This file may say where and when it was taken, and the app can't remove that from this kind of file. Added as a photo, it goes "
            + "without that.", () -> put(on, n, s, name, out, 0, 0, new byte[0], then), then);
    }

    /** Writes it down with the draft, in the place of what was there of it before. */
    private static void put(MainActivity on, int n, Shot s, String name, byte[] b, int x, int y, byte[] small, Runnable then) {
        try {
            String id = Core.json("attach", n, name, b, x, y, small).optString("id"), old = s.kept;
            s.kept = id;
            if (old != null) Core.run("detach", n, old);
            on.main.post(() -> {
                s.jobs--;
                s.id = id;
                s.name = name;
                s.seen = false;
                if (s.out) on.command("detach", n, id);
                then.run();
            });
        } catch (Core.Problem e) {
            bad(on, s, e.getMessage(), then);
        }
    }

    private static void ask(MainActivity on, Shot s, String words, Runnable put, Runnable then) {
        on.main.post(() -> {
            if (on.isDestroyed()) return;
            boolean[] yes = {false};
            Sheet q = new Sheet(on, "Add it anyway?") {
                @Override void ended() { if (!yes[0]) bad(on, s, "", then); }
            };
            Look.add(q.in, Look.text(on, words, 15, R.color.mid), 8);
            Look.add(q.in, Look.pill(on, Look.FULL, "Add as it is", () -> {
                yes[0] = true;
                q.close();
                MainActivity.PICTURES.execute(put);
            }), 18);
            Look.add(q.in, Look.pill(on, Look.PLAIN, "Leave it out", q::close), 4);
        });
    }

    private static byte[] bytes(MainActivity on, Uri from) throws IOException {
        try (InputStream in = on.getContentResolver().openInputStream(from)) {
            byte[] b = in == null ? new byte[0] : read(in);
            if (b.length > FILE_MOST) throw new IOException(LARGE);
            return b;
        }
    }

    private static byte[] raw(MainActivity on, Shot s) throws IOException { return s.taken != null ? s.taken : bytes(on, s.from); }

    /** As it was taken, and without what doesn't show. A kind that can't be cleaned is made anew at its full size. */
    private static byte[] whole(byte[] raw) throws IOException {
        byte[] b = Clean.of(raw);
        return b != null ? b : jpeg(white(decode(ImageDecoder.createSource(ByteBuffer.wrap(raw)), 12000)), 95);
    }

    private static Bitmap white(Bitmap raw) {
        Bitmap b = Bitmap.createBitmap(raw.getWidth(), raw.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(-1);
        c.drawBitmap(raw, 0, 0, null);
        return b;
    }

    private static Bitmap little(Bitmap b) {
        float f = Math.min(1, 300f / Math.min(b.getWidth(), b.getHeight()));
        return Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * f)), Math.max(1, Math.round(b.getHeight() * f)), true);
    }

    static byte[] small(Bitmap b) {
        float f = Math.min(1, 200f / Math.max(b.getWidth(), b.getHeight()));
        Bitmap s = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * f)), Math.max(1, Math.round(b.getHeight() * f)), true);
        byte[] small = jpeg(s, 50);
        for (int q = 40; small.length > 12 * 1024 && q > 0; q -= 10) small = jpeg(s, q);
        return small;
    }

    private static long time(MediaMetadataRetriever r) {
        String t = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
        return t == null ? 0 : Long.parseLong(t);
    }

    private static byte[] jpeg(Bitmap b, int quality) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, quality, o);
        return o.toByteArray();
    }

    /** All of it, or one byte more than is allowed. */
    private static byte[] read(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] some = new byte[1 << 16];
        for (int n; o.size() <= FILE_MOST && (n = in.read(some)) > 0;) o.write(some, 0, n);
        return o.toByteArray();
    }

    static void save(MainActivity on, int n, String id, Uri to) {
        MainActivity.PICTURES.execute(() -> {
            try (OutputStream o = on.getContentResolver().openOutputStream(to)) {
                if (o == null) throw new IOException();
                o.write(Core.run("whole", n, id));
                on.main.post(() -> on.tell("Saved"));
            } catch (IOException | RuntimeException | Core.Problem e) {
                on.main.post(() -> on.tell("It couldn't be saved. " + (e instanceof Core.Problem ? e.getMessage() : "")));
            }
        });
    }

    /** First the small one that came with the message, and then the whole one if it is here. */
    static void load(MainActivity on, int n, String id, boolean whole, int most, Consumer<Bitmap> to) { load(on, n, id, whole, false, most, to); }

    /** How long the videos are whose first moment was shown. */
    static final java.util.Map<String, Long> LONG = new java.util.concurrent.ConcurrentHashMap<>();

    static void load(MainActivity on, int n, String id, boolean whole, boolean video, int most, Consumer<Bitmap> to) {
        String key = id + (whole ? "w" : "s") + most;
        Bitmap b = SEEN.get(key);
        if (b != null) {
            to.accept(b);
            return;
        }
        Bitmap other = null;
        for (int size : new int[] {900, 600, LARGEST}) if (other == null) other = SEEN.get(id + "w" + size);
        if (other == null) other = SEEN.get(id + "s");
        if (other != null) to.accept(other);
        boolean small = other == null;
        MainActivity.PICTURES.execute(() -> {
            try {
                if (small) {
                    byte[] little = Core.run("small", n, id);
                    if (little.length > 0) {
                        Bitmap got = decode(ImageDecoder.createSource(ByteBuffer.wrap(little)), 240);
                        SEEN.put(id + "s", got);
                        on.main.post(() -> to.accept(got));
                    }
                }
                if (!whole) return;
                Bitmap got = SEEN.get(key);
                if (got == null) got = video ? first(id, Core.run("whole", n, id), most) : decode(ImageDecoder.createSource(ByteBuffer.wrap(Core.run("whole", n, id))), most);
                SEEN.put(key, got);
                Bitmap g = got;
                on.main.post(() -> to.accept(g));
            } catch (IOException | RuntimeException | Core.Problem e) {
                // The other side can send anything as a picture.
                on.main.post(() -> to.accept(null));
            }
        });
    }

    private static Bitmap first(String id, byte[] b, int most) throws IOException {
        try (MediaMetadataRetriever r = new MediaMetadataRetriever()) {
            r.setDataSource(Film.source(b));
            LONG.put(id, time(r));
            Bitmap f = r.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, most, most);
            if (f == null) throw new IOException("There is no picture in it.");
            return f;
        }
    }

    /** The photo of a person. */
    static void face(Context on, String command, int n, String hash, Consumer<Bitmap> to) {
        Bitmap b = SEEN.get("f" + hash);
        if (b != null) {
            to.accept(b);
            return;
        }
        MainActivity.PICTURES.execute(() -> {
            try {
                Bitmap got = decode(ImageDecoder.createSource(ByteBuffer.wrap(Core.run(command, n))), 480);
                SEEN.put("f" + hash, got);
                on.getMainExecutor().execute(() -> to.accept(got));
            } catch (IOException | RuntimeException | Core.Problem e) {
                // Then the letter stays.
            }
        });
    }

    /** Asks for one photo of the phone's. */
    static void choose(MainActivity on, Consumer<Uri> then) {
        android.content.Intent i = android.os.Build.VERSION.SDK_INT >= 33 ? new android.content.Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*")
            : new android.content.Intent(android.content.Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(android.content.Intent.CATEGORY_OPENABLE);
        on.pick(i, then);
    }

    private static Bitmap square(Context on, Uri from, int side) throws IOException {
        Bitmap raw = decode(ImageDecoder.createSource(on.getContentResolver(), from), 1024);
        int s = Math.min(raw.getWidth(), raw.getHeight());
        return Bitmap.createScaledBitmap(Bitmap.createBitmap(raw, (raw.getWidth() - s) / 2, (raw.getHeight() - s) / 2, s, s), side, side, true);
    }

    /** A group's picture goes to everybody in it, so it has to be small. */
    static void small(MainActivity on, Uri from, java.util.function.BiConsumer<Bitmap, byte[]> to) {
        MainActivity.PICTURES.execute(() -> {
            try {
                Bitmap b = square(on, from, 192);
                byte[] j = jpeg(b, 80);
                for (int q = 65; j.length > 6 * 1024 && q > 0; q -= 10) j = jpeg(b, q);
                if (j.length > 6 * 1024) j = jpeg(b = Bitmap.createScaledBitmap(b, 96, 96, true), 60);
                Bitmap shown = b;
                byte[] all = j;
                on.main.post(() -> to.accept(shown, all));
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                on.main.post(() -> on.tell("This photo can't be read."));
            }
        });
    }

    /** Cuts a square out of the middle and keeps it with the notes on this phone. */
    static void setFace(MainActivity on, int n, Uri from) {
        MainActivity.PICTURES.execute(() -> {
            try {
                Bitmap b = square(on, from, 360);
                byte[] j = jpeg(b, 85);
                for (int q = 70; j.length > 60 * 1024 && q > 0; q -= 15) j = jpeg(b, q);
                byte[] all = j;
                on.command("set-face", n, 0, all);
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                on.main.post(() -> on.tell("This photo can't be read."));
            }
        });
    }
}
