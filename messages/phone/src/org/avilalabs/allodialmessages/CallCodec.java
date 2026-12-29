package org.avilalabs.allodialmessages;

import android.graphics.SurfaceTexture;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaCodecInfo.CodecCapabilities;
import android.media.MediaCodecList;
import android.media.MediaFormat;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.view.Surface;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;

/** The parts of the phone that turn pictures into bytes and back. The pictures themselves never pass through the program. */
final class CallCodec {
    /** Numbers as in the program. */
    static final int H264 = 1, HEVC = 2, AV1 = 3;
    private static final int[] SIZES = {1080, 720, 540};

    private CallCodec() { }

    static String mime(int codec) {
        return switch (codec) {
            case HEVC -> MediaFormat.MIMETYPE_VIDEO_HEVC;
            case AV1 -> MediaFormat.MIMETYPE_VIDEO_AV1;
            default -> MediaFormat.MIMETYPE_VIDEO_AVC;
        };
    }

    /** For each codec one byte, and up to how many lines it is encoded and decoded in hardware, two bytes each. */
    static byte[] can() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int c : new int[] {AV1, HEVC, H264}) {
            int to = lines(c, true, true), from = lines(c, false, true);
            // A phone or an emulator without any would have no picture at all, and this one is light enough for the processor.
            if (c == H264 && out.size() == 0) {
                if (to == 0) to = Math.min(540, lines(c, true, false));
                if (from == 0) from = Math.min(720, lines(c, false, false));
            }
            if (to == 0 || from == 0) continue;
            out.write(c);
            out.write(to >> 8);
            out.write(to);
            out.write(from >> 8);
            out.write(from);
        }
        return out.toByteArray();
    }

    private static int lines(int codec, boolean encodes, boolean hard) {
        int most = 0;
        for (MediaCodecInfo i : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            if (i.isEncoder() != encodes || hard && !i.isHardwareAccelerated()) continue;
            for (String t : i.getSupportedTypes()) {
                if (!t.equalsIgnoreCase(mime(codec))) continue;
                MediaCodecInfo.VideoCapabilities v = i.getCapabilitiesForType(t).getVideoCapabilities();
                for (int s : SIZES) if (s > most && v != null && v.areSizeAndRateSupported(s, wide(s), 30)) most = s;
            }
        }
        return most;
    }

    private static MediaCodecInfo find(int codec, boolean encodes) {
        MediaCodecInfo soft = null;
        for (MediaCodecInfo i : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            if (i.isEncoder() != encodes || i.isAlias()) continue;
            for (String t : i.getSupportedTypes()) {
                if (!t.equalsIgnoreCase(mime(codec))) continue;
                if (i.isHardwareAccelerated()) return i;
                if (soft == null) soft = i;
            }
        }
        return soft;
    }

    /** The longer side for so many lines. */
    static int wide(int lines) { return (lines * 16 / 9 + 8) / 16 * 16; }

    // -- to bytes

    /** Takes pictures from a surface. A new size takes a new one. */
    static final class Encoder {
        interface Out { void picture(byte[] b, boolean key, long nanos); }

        final int codec, lines;
        final Surface in;
        private final MediaCodec c;
        private final HandlerThread thread = new HandlerThread("encoder", android.os.Process.THREAD_PRIORITY_VIDEO);
        private int bits;
        private byte[] head = {};
        private volatile boolean over;
        volatile boolean broken;

        /** `tall` if the longer side goes up. */
        Encoder(int codec, int lines, boolean tall, int bits, Out out) throws IOException {
            this.codec = codec;
            this.lines = lines;
            this.bits = bits;
            MediaCodecInfo i = find(codec, true);
            if (i == null) throw new IOException();
            int w = tall ? lines : wide(lines), h = tall ? wide(lines) : lines;
            MediaFormat f = MediaFormat.createVideoFormat(mime(codec), w, h);
            CodecCapabilities can = i.getCapabilitiesForType(mime(codec));
            f.setInteger(MediaFormat.KEY_COLOR_FORMAT, CodecCapabilities.COLOR_FormatSurface);
            f.setInteger(MediaFormat.KEY_BIT_RATE, bits);
            f.setInteger(MediaFormat.KEY_FRAME_RATE, 30);
            // Whole pictures only come when they are asked for, since each one is as large as ten others.
            f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, -1);
            f.setInteger(MediaFormat.KEY_PRIORITY, 0);
            f.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
            f.setInteger(MediaFormat.KEY_LATENCY, 1);
            f.setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709);
            f.setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO);
            f.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED);
            if (Build.VERSION.SDK_INT >= 30 && can.isFeatureSupported(CodecCapabilities.FEATURE_LowLatency)) f.setInteger(MediaFormat.KEY_LOW_LATENCY, 1);
            int cbr = MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR;
            if (can.getEncoderCapabilities().isBitrateModeSupported(cbr)) f.setInteger(MediaFormat.KEY_BITRATE_MODE, cbr);
            c = MediaCodec.createByCodecName(i.getName());
            thread.start();
            try {
                c.setCallback(new MediaCodec.Callback() {
                    @Override public void onInputBufferAvailable(MediaCodec c, int i) { }

                    @Override public void onOutputBufferAvailable(MediaCodec c, int n, MediaCodec.BufferInfo i) {
                        try {
                            if (!over) took(n, i, out);
                        } catch (IllegalStateException e) {
                            broken = true;
                        }
                    }

                    @Override public void onError(MediaCodec c, MediaCodec.CodecException e) { broken = true; }

                    @Override public void onOutputFormatChanged(MediaCodec c, MediaFormat f) { }
                }, new Handler(thread.getLooper()));
                c.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                in = c.createInputSurface();
                c.start();
            } catch (RuntimeException e) {
                c.release();
                thread.quit();
                throw new IOException(e);
            }
        }

        private void took(int n, MediaCodec.BufferInfo i, Out out) {
            ByteBuffer b = c.getOutputBuffer(n);
            boolean key = (i.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0, first = (i.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0;
            b.position(i.offset).limit(i.offset + i.size);
            // What the decoder needs to begin goes in front of each whole picture. AV1 has it in there already.
            int extra = key && !first ? head.length : 0;
            byte[] all = new byte[extra + i.size];
            System.arraycopy(head, 0, all, 0, extra);
            b.get(all, extra, i.size);
            c.releaseOutputBuffer(n, false);
            if (!first) {
                Gauge.sent.incrementAndGet();
                Gauge.sentLines = lines;
                Gauge.sentCodec = codec;
                out.picture(all, key, i.presentationTimeUs * 1000);
            }
            else if (codec != AV1) head = all;
        }

        void set(int to) {
            if (Math.abs(to - bits) < bits / 50) return;
            bits = to;
            put(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, to);
        }

        void whole() { put(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0); }

        private void put(String what, int v) {
            Bundle b = new Bundle();
            b.putInt(what, v);
            try {
                c.setParameters(b);
            } catch (IllegalStateException e) {
                broken = true;
            }
        }

        void end() {
            over = true;
            new Handler(thread.getLooper()).post(() -> {
                try {
                    c.stop();
                } catch (IllegalStateException e) {
                    // It has stopped by itself.
                }
                c.release();
                in.release();
                thread.quit();
            });
        }
    }

    // -- and back

    /** Fetches the pictures of the other one and puts them on a surface, each at its time. */
    static final class Decoder extends Thread {
        interface Size { void is(int w, int h); }

        private final SurfaceTexture place;
        private final Surface to;
        private final Size size;
        private final HandlerThread thread = new HandlerThread("decoder", android.os.Process.THREAD_PRIORITY_DISPLAY);
        private final ArrayDeque<Integer> free = new ArrayDeque<>();
        /** When each picture went in, and when it should be seen. -1 if it shouldn't. */
        private final Map<Long, long[]> due = new HashMap<>();
        private MediaCodec c;
        private int codec;
        private volatile boolean over, broken;
        private boolean asked;
        /** From the bytes to the screen, in microseconds. */
        private volatile long takes = 30_000;

        Decoder(SurfaceTexture to, Size size) {
            super("pictures");
            place = to;
            this.to = new Surface(to);
            this.size = size;
            thread.start();
            start();
        }

        void end() {
            over = true;
            interrupt();
        }

        /** The next pictures are from somebody else. */
        void anew() { broken = true; }

        @Override public void run() {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DISPLAY);
            while (!over) {
                byte[] b;
                try {
                    b = Core.run("call-look", 200, takes);
                } catch (Core.Problem e) {
                    android.os.SystemClock.sleep(100);
                    continue;
                }
                if (b.length < 12) continue;
                boolean show = b[0] == 1, key = b[1] == 1;
                long wait = ByteBuffer.wrap(b, 3, 4).getInt() & 0xffffffffL, at = System.nanoTime();
                try {
                    if (key && (c == null || codec != b[2] || broken)) begin(b[2]);
                    if (c == null || broken) {
                        // Once is enough. Asked again later, it would also throw away the whole picture that has come by then.
                        if (!asked) Core.run("call-broken");
                        asked = true;
                        continue;
                    }
                    asked = false;
                    int in = input();
                    if (in < 0) {
                        broken = true;
                        continue;
                    }
                    ByteBuffer to = c.getInputBuffer(in);
                    int len = b.length - 11;
                    if (to.capacity() < len) throw new IllegalStateException();
                    to.clear();
                    to.put(b, 11, len);
                    // Its time is only its name here, but some decoders work out from it how fast they should be.
                    long no = at / 1000;
                    synchronized (due) {
                        due.put(no, new long[] {at, show ? at + wait * 1000 : -1});
                    }
                    c.queueInputBuffer(in, 0, len, no, key ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0);
                } catch (IOException | IllegalStateException e) {
                    broken = true;
                } catch (Core.Problem e) {
                    // The call is over.
                }
            }
            close();
            thread.quit();
            to.release();
            place.release();
        }

        private int input() {
            synchronized (free) {
                long end = System.nanoTime() + 1_000_000_000;
                while (free.isEmpty() && System.nanoTime() < end && !over) {
                    try {
                        free.wait(50);
                    } catch (InterruptedException e) {
                        return -1;
                    }
                }
                return free.isEmpty() ? -1 : free.poll();
            }
        }

        private void begin(int codec) throws IOException {
            close();
            MediaCodecInfo i = find(codec, false);
            if (i == null) throw new IOException();
            MediaFormat f = MediaFormat.createVideoFormat(mime(codec), 1080, 1920);
            f.setInteger(MediaFormat.KEY_MAX_WIDTH, 1920);
            f.setInteger(MediaFormat.KEY_MAX_HEIGHT, 1920);
            f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 1 << 20);
            f.setInteger(MediaFormat.KEY_PRIORITY, 0);
            if (Build.VERSION.SDK_INT >= 30 && i.getCapabilitiesForType(mime(codec)).isFeatureSupported(CodecCapabilities.FEATURE_LowLatency)) {
                f.setInteger(MediaFormat.KEY_LOW_LATENCY, 1);
            }
            MediaCodec m = MediaCodec.createByCodecName(i.getName());
            try {
                m.setCallback(new MediaCodec.Callback() {
                    @Override public void onInputBufferAvailable(MediaCodec x, int n) {
                        synchronized (free) {
                            if (x != c) return;
                            free.add(n);
                            free.notifyAll();
                        }
                    }

                    @Override public void onOutputBufferAvailable(MediaCodec x, int n, MediaCodec.BufferInfo i) { shown(x, n, i.presentationTimeUs); }

                    @Override public void onError(MediaCodec x, MediaCodec.CodecException e) { if (x == c) broken = true; }

                    @Override public void onOutputFormatChanged(MediaCodec x, MediaFormat f) {
                        int w = f.getInteger(MediaFormat.KEY_WIDTH), h = f.getInteger(MediaFormat.KEY_HEIGHT);
                        if (f.containsKey("crop-right")) w = f.getInteger("crop-right") - f.getInteger("crop-left") + 1;
                        if (f.containsKey("crop-bottom")) h = f.getInteger("crop-bottom") - f.getInteger("crop-top") + 1;
                        int a = w, b = h;
                        Gauge.seenLines = Math.min(a, b);
                        Gauge.seenCodec = codec;
                        Calls.MAIN.post(() -> size.is(a, b));
                    }
                }, new Handler(thread.getLooper()));
                m.configure(f, to, null, 0);
                synchronized (free) {
                    c = m;
                    free.clear();
                }
                m.start();
            } catch (RuntimeException e) {
                m.release();
                c = null;
                throw new IOException(e);
            }
            this.codec = codec;
            broken = false;
        }

        private void shown(MediaCodec x, int n, long name) {
            long[] d;
            synchronized (due) {
                d = due.remove(name);
            }
            long now = System.nanoTime();
            try {
                if (x == c && d != null && d[1] >= 0) Gauge.seen.incrementAndGet();
                if (x != c || d == null || d[1] < 0) x.releaseOutputBuffer(n, false);
                else if (d[1] > now + 4_000_000) x.releaseOutputBuffer(n, d[1]);
                else x.releaseOutputBuffer(n, true);
            } catch (IllegalStateException e) {
                return;
            }
            // Decoding, and about one and a half pictures of the screen until it is seen.
            if (d != null) takes += ((now - d[0]) / 1000 + 14_000 - takes) / 16;
        }

        private void close() {
            MediaCodec old;
            synchronized (free) {
                old = c;
                c = null;
                free.clear();
            }
            synchronized (due) {
                due.clear();
            }
            if (old != null) old.release();
        }
    }
}
