package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.Looper;
import android.text.TextPaint;
import android.view.View;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.function.Consumer;

/** Spoken messages. The sound is only ever in memory: it is encoded there, sealed by the program, and played from there. */
final class Voice {
    static final int WAVES = 48, LONGEST = 600;
    private static final int RATE = 24000;

    private Voice() { }

    static String time(long ms) {
        long s = Math.round(ms / 1000f);
        return s / 60 + ":" + (s % 60 < 10 ? "0" : "") + s % 60;
    }

    static float[] wave(String hex) {
        float[] w = new float[hex.length() / 2];
        for (int i = 0; i < w.length; i++) w[i] = Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16) / 255f;
        return w;
    }

    // -- playing, one at a time

    private static MediaPlayer player;
    private static String now = "";
    private static float speed = 1;
    private static Runnable changed = () -> { };
    /** Hears which one has ended. */
    static Consumer<String> after;
    private static AudioFocusRequest focus;
    private static AudioManager sound;

    static boolean plays(String id) { return now.equals(id) && player != null && player.isPlaying(); }

    static float speed() { return speed; }

    /** From 0 to 1, or -1 if it is another one. */
    static float at(String id) {
        return now.equals(id) && player != null && player.getDuration() > 0 ? player.getCurrentPosition() / (float) player.getDuration() : -1;
    }

    static void quiet() {
        if (player != null) player.release();
        player = null;
        now = "";
        if (focus != null) sound.abandonAudioFocusRequest(focus);
        focus = null;
        Runnable c = changed;
        changed = () -> { };
        c.run();
    }

    /** Plays it, stops for a moment, or goes on. */
    static void press(MainActivity on, int n, String id, float from, Runnable tells) {
        if (now.equals(id) && player != null) {
            if (from >= 0) player.seekTo((int) (from * player.getDuration()));
            else if (player.isPlaying()) player.pause();
            else player.start();
            tells.run();
            return;
        }
        MainActivity.PICTURES.execute(() -> {
            try {
                byte[] b = Core.run("whole", n, id);
                on.main.post(() -> begin(on, id, b, Math.max(0, from), tells));
            } catch (Core.Problem e) {
                on.main.post(() -> on.tell(e.getMessage()));
            }
        });
    }

    static void begin(MainActivity on, String id, byte[] b, float from, Runnable tells) {
        quiet();
        MediaPlayer p = new MediaPlayer();
        try {
            AudioAttributes a = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
            sound = on.getSystemService(AudioManager.class);
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(a)
                .setOnAudioFocusChangeListener(x -> { if (x < 0 && x != AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) quiet(); }).build();
            sound.requestAudioFocus(focus);
            p.setAudioAttributes(a);
            p.setDataSource(Film.source(b));
            p.prepare();
        } catch (IOException | RuntimeException e) {
            p.release();
            on.tell("This can't be played.");
            return;
        }
        player = p;
        now = id;
        changed = tells;
        p.setOnCompletionListener(x -> {
            quiet();
            if (after != null) after.accept(id);
        });
        if (from > 0) p.seekTo((int) (from * p.getDuration()));
        p.start();
        if (speed != 1) p.setPlaybackParams(p.getPlaybackParams().setSpeed(speed));
        tells.run();
    }

    static void faster() {
        speed = speed == 1 ? 1.5f : speed == 1.5f ? 2 : 1;
        if (player != null && player.isPlaying()) player.setPlaybackParams(player.getPlaybackParams().setSpeed(speed));
    }

    // -- recording

    /** From the microphone into memory. */
    static final class Recorder extends Thread {
        final java.util.ArrayList<Float> loud = new java.util.ArrayList<>();
        private final Handler main = new Handler(Looper.getMainLooper());
        private final Consumer<Float> each;
        private final Consumer<byte[]> done;
        private volatile boolean stop;
        volatile long ms;

        /** `each` hears how loud it is, some twenty times a second. `done` gets the sound, or null if there was none. */
        Recorder(Consumer<Float> each, Consumer<byte[]> done) {
            super("voice");
            this.each = each;
            this.done = done;
        }

        void end() { stop = true; }

        byte[] waves() {
            byte[] w = new byte[WAVES];
            float most = .05f;
            for (float f : loud) most = Math.max(most, f);
            for (int i = 0; i < WAVES; i++) {
                float a = 0;
                int from = i * loud.size() / WAVES, to = Math.max(from + 1, (i + 1) * loud.size() / WAVES);
                for (int k = from; k < to && k < loud.size(); k++) a = Math.max(a, loud.get(k));
                w[i] = (byte) Math.round(255 * Math.min(1, a / most));
            }
            return w;
        }

        @SuppressLint("MissingPermission") @Override public void run() {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            AudioRecord from = null;
            MediaCodec codec = null;
            boolean good = false;
            try {
                int least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                from = new AudioRecord(MediaRecorder.AudioSource.MIC, RATE, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, Math.max(least, RATE / 2));
                MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 1);
                f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
                f.setInteger(MediaFormat.KEY_BIT_RATE, 32000);
                f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 8192);
                codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
                codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                codec.start();
                from.startRecording();
                short[] some = new short[1024];
                long samples = 0;
                boolean ended = false;
                MediaCodec.BufferInfo i = new MediaCodec.BufferInfo();
                while (true) {
                    if (!ended) {
                        boolean last = stop || samples > (long) RATE * LONGEST;
                        int k = last ? 0 : from.read(some, 0, some.length);
                        if (k < 0) break;
                        int in = codec.dequeueInputBuffer(100_000);
                        if (in >= 0) {
                            ByteBuffer b = codec.getInputBuffer(in);
                            b.clear();
                            b.order(java.nio.ByteOrder.nativeOrder()).asShortBuffer().put(some, 0, k);
                            codec.queueInputBuffer(in, 0, k * 2, samples * 1_000_000 / RATE, last ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                            ended = last;
                        }
                        double sum = 0;
                        for (int j = 0; j < k; j++) sum += some[j] * (double) some[j];
                        samples += k;
                        ms = samples * 1000 / RATE;
                        if (k > 0) {
                            float l = (float) Math.min(1, Math.pow(Math.sqrt(sum / k) / 9000, .6));
                            main.post(() -> {
                                loud.add(l);
                                each.accept(l);
                            });
                        }
                    }
                    int o;
                    while ((o = codec.dequeueOutputBuffer(i, ended ? 100_000 : 0)) >= 0) {
                        if (i.size > 0 && (i.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                            byte[] b = new byte[i.size];
                            ByteBuffer from2 = codec.getOutputBuffer(o);
                            from2.position(i.offset);
                            from2.get(b);
                            front(out, b.length);
                            out.write(b, 0, b.length);
                        }
                        codec.releaseOutputBuffer(o, false);
                        if ((i.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) good = true;
                    }
                    if (good) break;
                }
            } catch (IOException | RuntimeException e) {
                good = false;
            }
            if (from != null) from.release();
            if (codec != null) codec.release();
            byte[] b = good && out.size() > 0 ? out.toByteArray() : null;
            main.post(() -> done.accept(b));
        }

        /** Each piece of AAC gets the seven bytes of ADTS in front, so that a player can read the row without anything around it. */
        private static void front(ByteArrayOutputStream to, int size) {
            int all = size + 7, rate = 6, channels = 1;
            to.write(0xff);
            to.write(0xf1);
            to.write((1 << 6) | (rate << 2) | (channels >> 2));
            to.write((channels & 3) << 6 | all >> 11);
            to.write(all >> 3 & 0xff);
            to.write((all & 7) << 5 | 0x1f);
            to.write(0xfc);
        }
    }

    // -- in the conversation

    static final class Wave extends View {
        private final MainActivity on;
        private final Ink ink;
        private final int talk;
        private final RectF r = new RectF();
        private final TextPaint words;
        private final Drawable play, pause;
        private Unit u;
        private float[] wave = {};
        private float shown = -1;

        Wave(Line line, Ink ink, int talk) {
            super(line.getContext());
            on = line.on;
            this.ink = ink;
            this.talk = talk;
            words = Ink.pen(on, 12, ink.mid, 500);
            words.setFontFeatureSettings("tnum");
            play = Look.icon(on, R.drawable.i_play, ink.accent);
            pause = Look.icon(on, R.drawable.i_pause, ink.accent);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void set(Unit u) {
            this.u = u;
            wave = Voice.wave(u.n.e.optString("wave"));
            requestLayout();
            invalidate();
        }

        @Override protected void onMeasure(int a, int b) {
            float s = Look.clamp(u.n.e.optInt("long") / 1000f / 30, 0, 1);
            setMeasuredDimension(Math.round(Math.min((190 + 62 * s) * ink.d, MeasureSpec.getSize(a))), Math.round(54 * ink.d));
        }

        private float left() { return 52 * ink.d; }

        private float right() { return getWidth() - 14 * ink.d - words.measureText("00:00"); }

        void tap(float x) {
            if (!u.n.e.optBoolean("whole")) {
                on.tell("It is still on its way.");
                return;
            }
            if (x > right() && Voice.at(u.n.id) >= 0) {
                Voice.faster();
                invalidate();
                return;
            }
            Voice.press(on, talk, u.n.id, -1, this::invalidate);
        }

        boolean drags(float x) { return x > left() - 10 * ink.d && x < right() + 6 * ink.d && Voice.at(u.n.id) >= 0; }

        void drag(float x) {
            Voice.press(on, talk, u.n.id, Look.clamp((x - left()) / (right() - left()), 0, .999f), this::invalidate);
            invalidate();
        }

        @Override protected void onDraw(Canvas c) {
            r.set(0, 0, getWidth(), getHeight());
            boolean mine = u.n.mine;
            ink.fill.setColor(mine ? ink.accent : ink.on);
            ink.bubble(c, r, mine, u.above, u.below, u.below ? 0 : 1, ink.fill);
            int front = mine ? ink.onAccent : ink.ink, back = Look.mix(mine ? ink.accent : ink.on, front, .38f);
            float cy = getHeight() / 2f, cx = 27 * ink.d;
            ink.fill.setColor(front);
            c.drawCircle(cx, cy, 16.5f * ink.d, ink.fill);
            boolean plays = plays(u.n.id);
            Drawable d = plays ? pause : play;
            d.setTint(mine ? ink.accent : ink.main);
            int h = Math.round(10.5f * ink.d);
            d.setBounds(Math.round(cx) - h, Math.round(cy) - h, Math.round(cx) + h, Math.round(cy) + h);
            d.draw(c);
            float at = Voice.at(u.n.id), x0 = left(), x1 = right() - 8 * ink.d, w = (x1 - x0) / Math.max(1, WAVES);
            // Drawn without jumps, although the player tells its place only now and then.
            shown = at < 0 ? -1 : shown < 0 || Math.abs(shown - at) > .1f || !plays ? at : shown + (at - shown) * .25f;
            ink.stroke.setStrokeWidth(Math.min(2.2f * ink.d, w * .62f));
            for (int i = 0; i < WAVES; i++) {
                float v = wave.length == 0 ? 0 : wave[Math.min(wave.length - 1, i * wave.length / WAVES)], x = x0 + (i + .5f) * w;
                float half = (1.2f + 12 * v) * ink.d, done = shown < 0 ? 1 : Look.clamp(shown * WAVES - i, 0, 1);
                ink.stroke.setColor(Look.mix(back, front, done));
                c.drawLine(x, cy - half, x, cy + half, ink.stroke);
            }
            long ms = u.n.e.optLong("long");
            String t = time(shown < 0 ? ms : (long) (ms * (1 - shown)));
            float end = getWidth() - 13 * ink.d, mid = end - words.measureText("0:00") / 2;
            words.setColor(front);
            if (at < 0) c.drawText(t, end - words.measureText(t), cy + words.getTextSize() * .36f, words);
            else {
                // How fast it plays, to tap, and under it how much is left.
                String f = speed == 1 ? "1\u00d7" : speed == 2 ? "2\u00d7" : "1.5\u00d7";
                r.set(mid - 17 * ink.d, cy - 19 * ink.d, mid + 17 * ink.d, cy + 1 * ink.d);
                ink.fill.setColor(Look.mix(mine ? ink.accent : ink.on, front, .18f));
                c.drawRoundRect(r, 10 * ink.d, 10 * ink.d, ink.fill);
                c.drawText(f, mid - words.measureText(f) / 2, r.centerY() + words.getTextSize() * .36f, words);
                c.drawText(t, mid - words.measureText(t) / 2, cy + 16 * ink.d, words);
            }
            if (plays) postInvalidateOnAnimation();
        }
    }
}
