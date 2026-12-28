package org.avilalabs.allodialmessages;

import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.LruCache;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;

/** Pictures and files, on their way in and out. */
final class Pictures {
    private static final int LARGEST = 2048, FILE_MOST = 60 << 20;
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
    static void show(MainActivity on, int n, String id, boolean whole, ImageView to, int most) {
        String key = id + (whole ? "w" : "s") + most;
        Bitmap b = SEEN.get(key);
        to.setTag(key);
        if (b != null) {
            to.setImageBitmap(b);
            return;
        }
        if (whole) {
            Bitmap small = SEEN.get(id + "s" + most);
            if (small != null) to.setImageBitmap(small);
        }
        MainActivity.PICTURES.execute(() -> {
            try {
                byte[] raw = Core.run(whole ? "whole" : "small", n, id);
                if (raw.length == 0) return;
                Bitmap got = decode(ImageDecoder.createSource(ByteBuffer.wrap(raw)), most);
                SEEN.put(key, got);
                on.main.post(() -> { if (key.equals(to.getTag())) to.setImageBitmap(got); });
            } catch (IOException | RuntimeException | Core.Problem e) {
                on.main.post(() -> { if (key.equals(to.getTag())) to.setContentDescription("A picture that can't be shown"); });
            }
        });
    }

    /** One picture alone. */
    static final class Large extends Page {
        private final int n;
        private final String id;

        Large(MainActivity on, int n, String id) {
            super(on);
            this.n = n;
            this.id = id;
        }

        @Override View make() {
            LinearLayout c = Look.column(on);
            LinearLayout top = Look.row(on);
            Look.add(top, Look.pill(on, Look.PLAIN, "Back", on::pop), 0, LinearLayout.LayoutParams.WRAP_CONTENT, 0);
            c.addView(top);
            ImageView i = new ImageView(on);
            i.setScaleType(ImageView.ScaleType.FIT_CENTER);
            i.setContentDescription("Picture");
            c.addView(i, new LinearLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, 0, 1));
            show(on, n, id, true, i, LARGEST);
            return c;
        }
    }
}
