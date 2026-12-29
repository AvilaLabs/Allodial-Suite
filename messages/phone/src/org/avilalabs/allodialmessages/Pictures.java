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

    /** What is about to be sent: how large it is as it was taken and made smaller, and what is seen of it before all of it has arrived. */
    static final class Shot {
        final Uri from;
        boolean video, bad, original;
        String why = "";
        int x, y;
        long ms, full;
        byte[] less, small = new byte[0];
        Bitmap look;

        Shot(Uri from, boolean video) {
            this.from = from;
            this.video = video;
        }

        boolean done() { return bad || full > 0; }
    }

    /** Gets one ready away from the screen, so that the sizes are known and sending is quick. */
    static void ready(MainActivity on, Shot s, Runnable then) {
        MainActivity.PICTURES.execute(() -> {
            try {
                if (s.video) film(on, s, bytes(on, s.from));
                else picture(s, whole(on, s.from).length, decode(ImageDecoder.createSource(on.getContentResolver(), s.from), LARGEST));
            } catch (IOException | RuntimeException e) {
                bad(s, e.getMessage() != null && e.getMessage().startsWith("Videos") ? e.getMessage() : s.video ? "This video can't be read." : "This photo can't be read.");
            } catch (OutOfMemoryError e) {
                bad(s, "This is too large for the memory of this phone.");
            }
            on.main.post(then);
        });
    }

    private static void bad(Shot s, String why) {
        s.why = why;
        s.bad = true;
    }

    private static byte[] bytes(MainActivity on, Uri from) throws IOException {
        try (InputStream in = on.getContentResolver().openInputStream(from)) {
            byte[] b = in == null ? new byte[0] : read(in);
            if (b.length > FILE_MOST) throw new IOException("Videos and files can have up to 60 MB.");
            return b;
        }
    }

    /** As it was taken, and without what doesn't show. A kind that can't be cleaned is made anew at its full size. */
    private static byte[] whole(MainActivity on, Uri from) throws IOException {
        byte[] b = Clean.of(bytes(on, from));
        if (b != null) return b;
        return jpeg(white(decode(ImageDecoder.createSource(on.getContentResolver(), from), 12000)), 95);
    }

    private static Bitmap white(Bitmap raw) {
        Bitmap b = Bitmap.createBitmap(raw.getWidth(), raw.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(-1);
        c.drawBitmap(raw, 0, 0, null);
        return b;
    }

    /** The picture is made anew from its dots, so that nothing else that was in the file goes along. */
    private static void picture(Shot s, long full, Bitmap raw) {
        Bitmap b = white(raw);
        s.x = b.getWidth();
        s.y = b.getHeight();
        s.less = jpeg(b, 86);
        s.small = small(b);
        s.look = little(b);
        s.full = full;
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

    private static void film(MainActivity on, Shot s, byte[] b) throws IOException {
        try (MediaMetadataRetriever r = new MediaMetadataRetriever()) {
            r.setDataSource(Film.source(b));
            Bitmap f = r.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (f == null) throw new IOException("");
            s.x = f.getWidth();
            s.y = f.getHeight();
            s.small = small(f);
            s.look = little(f);
            s.ms = time(r);
        }
        s.full = b.length;
    }

    private static long time(MediaMetadataRetriever r) {
        String t = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
        return t == null ? 0 : Long.parseLong(t);
    }

    /** Sends one. It got ready on the same thread, so by the time this runs, it is. */
    static void send(MainActivity on, int n, Shot s, Object[] how) {
        MainActivity.PICTURES.execute(() -> {
            if (s.bad) {
                on.main.post(() -> on.tell(s.why));
                return;
            }
            try {
                byte[] b = s.less;
                String name = "photo.jpg";
                if (s.video) {
                    byte[] raw = bytes(on, s.from);
                    b = Clean.of(raw);
                    name = "video.mp4";
                    if (b == null) {
                        on.main.post(() -> ask(on, "This video may say where it was taken, and the app can't remove that from this kind of file.",
                            () -> put(on, n, "video.mp4", raw, s, how)));
                        return;
                    }
                } else if (s.original) {
                    b = whole(on, s.from);
                    String k = Clean.kind(b);
                    name = "photo." + (k.isEmpty() ? "jpg" : k);
                }
                put(on, n, name, b, s, how);
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                on.main.post(() -> on.tell("This couldn't be read again. Choose it once more."));
            }
        });
    }

    private static void put(MainActivity on, int n, String name, byte[] b, Shot s, Object[] how) {
        on.act(() -> Core.run("file", n, name, b, s.x, s.y, s.small, how[0], how[1], how[2]), r -> { });
    }

    /** Pictures that were just taken with the camera of the app. */
    static void send(MainActivity on, int n, byte[] b, Bitmap look, boolean video, Object[] how) {
        MainActivity.PICTURES.execute(() -> {
            Shot s = new Shot(null, video);
            if (video) {
                s.x = look.getWidth();
                s.y = look.getHeight();
                s.small = small(look);
                byte[] c = Clean.of(b);
                put(on, n, "video.mp4", c == null ? b : c, s, how);
            } else {
                picture(s, b.length, look);
                put(on, n, "photo.jpg", s.less, s, how);
            }
        });
    }

    private static void ask(MainActivity on, String words, Runnable send) {
        Sheet q = new Sheet(on, "Send it anyway?");
        Look.add(q.in, Look.text(on, words, 15, R.color.mid), 8);
        Look.add(q.in, Look.pill(on, Look.FULL, "Send as it is", () -> {
            q.close();
            send.run();
        }), 18);
        Look.add(q.in, Look.pill(on, Look.PLAIN, "Cancel", q::close), 4);
    }

    private static byte[] jpeg(Bitmap b, int quality) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, quality, o);
        return o.toByteArray();
    }

    static void sendFile(MainActivity on, int n, Uri from, Object[] how) {
        MainActivity.PICTURES.execute(() -> {
            String name = "file";
            try (Cursor c = on.getContentResolver().query(from, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
            } catch (RuntimeException e) {
                name = "file"; // another app gives the name, and may do it wrong
            }
            try (InputStream in = on.getContentResolver().openInputStream(from)) {
                byte[] b = in == null ? new byte[0] : read(in);
                if (b.length > FILE_MOST) {
                    on.main.post(() -> on.tell("Files can have up to 60 MB."));
                    return;
                }
                String as = name, kind = Clean.kind(b);
                byte[] clean = Clean.of(b);
                byte[] out = clean == null ? b : clean;
                Runnable go = () -> on.act(() -> Core.run("file", n, as, out, 0, 0, new byte[0], how[0], how[1], how[2]), r -> { });
                // What a photo says about its place goes here too. Of the kinds that can't be cleaned, somebody decides.
                boolean photo = !kind.isEmpty() || as.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(tiff?|dng|cr2|cr3|nef|arw|orf|rw2|raf|heic|heif|mov|m4v)");
                if (clean != null || !photo) go.run();
                else on.main.post(() -> ask(on, "This file may say where and when it was taken, and the app can't remove that from this kind of file. Sent as a photo, it "
                    + "goes without that.", go));
            } catch (IOException | RuntimeException e) {
                on.main.post(() -> on.tell("This file can't be read."));
            } catch (OutOfMemoryError e) {
                on.main.post(() -> on.tell("This file is too large for the memory of this phone."));
            }
        });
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
    static void face(Context on, int n, String hash, Consumer<Bitmap> to) {
        Bitmap b = SEEN.get("f" + hash);
        if (b != null) {
            to.accept(b);
            return;
        }
        MainActivity.PICTURES.execute(() -> {
            try {
                Bitmap got = decode(ImageDecoder.createSource(ByteBuffer.wrap(Core.run("face", n))), 480);
                SEEN.put("f" + hash, got);
                on.getMainExecutor().execute(() -> to.accept(got));
            } catch (IOException | RuntimeException | Core.Problem e) {
                // Then the letter stays.
            }
        });
    }

    /** Cuts a square out of the middle and keeps it with the notes on this phone. */
    static void setFace(MainActivity on, int n, Uri from) {
        MainActivity.PICTURES.execute(() -> {
            try {
                Bitmap raw = decode(ImageDecoder.createSource(on.getContentResolver(), from), 1024);
                int s = Math.min(raw.getWidth(), raw.getHeight());
                Bitmap b = Bitmap.createScaledBitmap(Bitmap.createBitmap(raw, (raw.getWidth() - s) / 2, (raw.getHeight() - s) / 2, s, s), 360, 360, true);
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
