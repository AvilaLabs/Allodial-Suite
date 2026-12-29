package org.avilalabs.allodialmessages;

import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ImageDecoder;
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
    private static final int FILE_MOST = 60 << 20;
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

    /** The picture is made anew from its dots, so that nothing else that was in the file goes along. */
    static void send(MainActivity on, int n, Uri from, Object[] how) {
        MainActivity.PICTURES.execute(() -> {
            try {
                Bitmap raw = decode(ImageDecoder.createSource(on.getContentResolver(), from), LARGEST);
                Bitmap b = Bitmap.createBitmap(raw.getWidth(), raw.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(b);
                c.drawColor(-1);
                c.drawBitmap(raw, 0, 0, null);
                byte[] whole = jpeg(b, 86);
                float f = Math.min(1, 200f / Math.max(b.getWidth(), b.getHeight()));
                Bitmap s = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * f)), Math.max(1,
                    Math.round(b.getHeight() * f)), true);
                byte[] small = jpeg(s, 50);
                for (int q = 40; small.length > 12 * 1024 && q > 0; q -= 10) small = jpeg(s, q);
                byte[] little = small;
                on.act(() -> Core.run("file", n, "picture.jpg", whole, b.getWidth(), b.getHeight(), little, how[0], how[1], how[2]), r -> { });
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                on.main.post(() -> on.tell("This picture can't be read."));
            }
        });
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
                    on.main.post(() -> on.tell("Files can have up to 60 MB in this version."));
                    return;
                }
                String as = name;
                on.act(() -> Core.run("file", n, as, b, 0, 0, new byte[0], how[0], how[1], how[2]), r -> { });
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
                on.main.post(() -> on.tell("Saved."));
            } catch (IOException | RuntimeException | Core.Problem e) {
                on.main.post(() -> on.tell("It couldn't be saved. " + (e instanceof Core.Problem ? e.getMessage() : "")));
            }
        });
    }

    /** First the small one that came with the message, and then the whole one if it is here. */
    static void load(MainActivity on, int n, String id, boolean whole, int most, Consumer<Bitmap> to) {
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
                if (got == null) got = decode(ImageDecoder.createSource(ByteBuffer.wrap(Core.run("whole", n, id))), most);
                SEEN.put(key, got);
                Bitmap g = got;
                on.main.post(() -> to.accept(g));
            } catch (IOException | RuntimeException | Core.Problem e) {
                // The other side can send anything as a picture. What can't be read stays as an empty place.
            }
        });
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
                on.main.post(() -> on.tell("This picture can't be read."));
            }
        });
    }
}
