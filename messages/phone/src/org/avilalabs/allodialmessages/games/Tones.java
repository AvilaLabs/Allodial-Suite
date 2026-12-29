package org.avilalabs.allodialmessages;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Random;

/**
 * Quiet sounds, worked out here from sines and noise. They are mixed into one stream, which only runs while something is to be heard.
 * A phone that is set to silent stays silent.
 */
final class Tones {
    static final int CLICK = 0, THUMP = 1, POCKET = 2, WOOD = 3, DROP = 4, SPLASH = 5, HIT = 6, CUP = 7, IN = 8, PENCIL = 9, STONE = 10,
        WIN = 11, LOSE = 12, SINK = 13, STRIKE = 14, WHOOSH = 15, TABLE = 16,
        NOPE = 17, FOUND = 18, TICK = 19, TIME = 20,
        GLASS = 30, DICE = 31;
    static final int STRING = 21, THUNK = 22, DART = 23, RIM = 24, SWISH = 25, BOUNCE = 26, PUTT = 27, CLACK = 28;
    private static final int RATE = 48000, BLOCK = 480;
    private static final float[][] MADE = new float[48][];

    private static final class Voice {
        final float[] wave;
        final float loud, pitch;
        float at;

        Voice(float[] wave, float loud, float pitch) {
            this.wave = wave;
            this.loud = loud;
            this.pitch = pitch;
        }
    }

    private final Context on;
    private final ArrayList<Voice> voices = new ArrayList<>();
    private Thread thread;
    private boolean over;

    Tones(Context on) { this.on = on; }

    void play(int what, float loud, float pitch) {
        if (!GamePage.sounds(on)) return;
        AudioManager m = on.getSystemService(AudioManager.class);
        if (m == null || m.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
        synchronized (voices) {
            if (over || voices.size() > 14) return;
            voices.add(new Voice(wave(what), loud * .5f, pitch));
            if (thread == null) {
                thread = new Thread(this::run, "tones");
                thread.setPriority(Thread.MAX_PRIORITY);
                thread.start();
            }
            voices.notifyAll();
        }
    }

    void close() {
        synchronized (voices) {
            over = true;
            voices.notifyAll();
        }
    }

    private void run() {
        AudioTrack t;
        try {
            t = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
                .setBufferSizeInBytes(Math.max(BLOCK * 8, AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT))).build();
        } catch (RuntimeException e) {
            return; // a phone without sound plays without it
        }
        float[] sum = new float[BLOCK];
        short[] raw = new short[BLOCK];
        int still = 0;
        t.play();
        while (true) {
            synchronized (voices) {
                while (voices.isEmpty() && still > 60 && !over) {
                    t.pause();
                    try { voices.wait(); } catch (InterruptedException e) { over = true; }
                    if (!over) t.play();
                    still = 0;
                }
                if (over) break;
                still = voices.isEmpty() ? still + 1 : 0;
                mix(voices, sum);
            }
            for (int i = 0; i < BLOCK; i++) raw[i] = (short) (32000 * Math.tanh(sum[i]));
            if (t.write(raw, 0, BLOCK) < 0) break;
        }
        t.release();
    }

    private static void mix(ArrayList<Voice> voices, float[] sum) {
        java.util.Arrays.fill(sum, 0);
        for (Iterator<Voice> it = voices.iterator(); it.hasNext();) {
            Voice v = it.next();
            for (int i = 0; i < sum.length; i++) {
                int k = (int) v.at;
                if (k + 1 >= v.wave.length) break;
                sum[i] += v.loud * (v.wave[k] + (v.wave[k + 1] - v.wave[k]) * (v.at - k));
                v.at += v.pitch;
            }
            if (v.at + 1 >= v.wave.length) it.remove();
        }
    }

    // -- how they are made

    /** Something hard that was struck: tones that die away, each as pitch, loudness and time. */
    private static float[] struck(float seconds, float noise, float... tones) {
        float[] w = new float[(int) (seconds * RATE)];
        Random r = new Random(5);
        float low = 0;
        for (int i = 0; i < w.length; i++) {
            double t = i / (double) RATE, s = 0;
            for (int k = 0; k < tones.length; k += 3) s += tones[k + 1] * Math.sin(2 * Math.PI * tones[k] * t) * Math.exp(-t / tones[k + 2]);
            low += ((r.nextFloat() * 2 - 1) - low) * .45f;
            s += noise * low * Math.exp(-t / .004);
            w[i] = (float) (s * Math.min(1, i / 24.0) * Math.min(1, (w.length - i) / 480.0));
        }
        return w;
    }

    /** Noise whose brightness goes from one value to another. */
    private static float[] rush(float seconds, float from, float to, float rise, float fall) {
        float[] w = new float[(int) (seconds * RATE)];
        Random r = new Random(9);
        float a = 0, b = 0;
        for (int i = 0; i < w.length; i++) {
            float t = i / (float) RATE, k = from + (to - from) * t / seconds;
            a += ((r.nextFloat() * 2 - 1) - a) * k;
            b += (a - b) * k;
            w[i] = (float) (b * Math.min(1, t / rise) * Math.exp(-Math.max(0, t - rise) / fall) * 2.2 / Math.sqrt(k))
                * Math.min(1, (w.length - i) / 480f);
        }
        return w;
    }

    private static float[] add(float[] a, float[] b, float after) {
        int from = (int) (after * RATE);
        float[] w = java.util.Arrays.copyOf(a, Math.max(a.length, b.length + from));
        for (int i = 0; i < b.length; i++) w[i + from] += b[i];
        return w;
    }

    /** Soft bars, one after the other. */
    private static float[] bars(float step, float... pitches) {
        float[] w = new float[0];
        for (int i = 0; i < pitches.length; i++) {
            float f = pitches[i];
            w = add(w, struck(1.3f, .05f, f, .34f, .34f, f * 3.98f, .07f, .07f, f * 2, .05f, .16f), step * i);
        }
        return w;
    }

    static synchronized float[] wave(int what) {
        if (MADE[what] != null) return MADE[what];
        return MADE[what] = switch (what) {
            case CLICK -> struck(.07f, .5f, 2450, .5f, .008f, 3900, .3f, .005f, 6200, .16f, .003f);
            case STRIKE -> struck(.09f, .5f, 720, .5f, .014f, 1500, .25f, .008f, 240, .3f, .02f);
            case THUMP -> struck(.16f, .3f, 105, .8f, .035f, 190, .3f, .02f);
            case POCKET -> add(struck(.2f, .5f, 170, .7f, .04f, 420, .25f, .015f), add(struck(.12f, .3f, 130, .4f, .03f),
                struck(.12f, .3f, 150, .25f, .03f), .11f), .09f);
            case WOOD -> struck(.12f, .7f, 410, .55f, .018f, 930, .3f, .011f, 1720, .12f, .006f);
            case STONE -> struck(.1f, .5f, 880, .45f, .016f, 2100, .3f, .008f, 330, .25f, .02f);
            case DROP -> struck(.14f, .5f, 300, .6f, .026f, 690, .3f, .015f, 1240, .15f, .01f);
            case SPLASH -> add(rush(.6f, .25f, .05f, .02f, .16f), struck(.25f, 0, 340, .16f, .05f, 520, .08f, .03f), .05f);
            case HIT -> add(rush(.7f, .3f, .02f, .004f, .15f), struck(.5f, .5f, 62, .9f, .12f, 95, .5f, .07f), 0);
            case SINK -> add(add(rush(1.1f, .2f, .015f, .01f, .3f), struck(.7f, .5f, 52, .9f, .18f, 78, .5f, .12f), 0),
                bars(.13f, 330, 262), .3f);
            case CUP -> struck(.12f, .25f, 1050, .4f, .02f, 1730, .25f, .014f, 2600, .12f, .008f);
            case TABLE -> struck(.09f, .3f, 620, .5f, .012f, 1290, .3f, .008f);
            case IN -> add(struck(.16f, .3f, 520, .5f, .03f, 830, .25f, .02f), add(struck(.1f, .1f, 610, .3f, .02f),
                struck(.1f, .1f, 700, .2f, .02f), .06f), .07f);
            case PENCIL -> rush(.2f, .5f, .4f, .03f, .07f);
            case WHOOSH -> rush(.32f, .08f, .22f, .12f, .07f);
            case NOPE -> add(struck(.12f, .2f, 175, .6f, .03f, 262, .2f, .02f), struck(.12f, .2f, 156, .6f, .035f, 233, .2f, .02f), .09f);
            case FOUND -> struck(.7f, .04f, 523, .36f, .2f, 1046, .12f, .12f, 2080, .06f, .05f);
            case TICK -> struck(.07f, .3f, 980, .45f, .012f, 1630, .18f, .008f);
            case TIME -> bars(.16f, 523, 392);
            case DICE -> struck(.09f, .5f, 1380, .4f, .010f, 2540, .24f, .007f, 460, .3f, .012f);
            case GLASS -> struck(.16f, .35f, 2310, .34f, .022f, 3780, .22f, .03f, 5950, .1f, .014f, 640, .3f, .009f);
            case STRING -> add(struck(.34f, .5f, 148, .7f, .07f, 297, .35f, .05f, 611, .14f, .025f), rush(.3f, .3f, .1f, .01f, .06f), .012f);
            case THUNK -> add(struck(.22f, .7f, 118, .9f, .04f, 236, .4f, .022f, 505, .16f, .012f), struck(.3f, 0, 74, .14f, .09f), .01f);
            case DART -> struck(.12f, .9f, 196, .6f, .018f, 415, .35f, .010f, 1180, .14f, .005f);
            case RIM -> struck(.5f, .4f, 412, .5f, .09f, 987, .28f, .12f, 1730, .16f, .07f, 2890, .07f, .03f);
            case SWISH -> add(rush(.30f, .55f, .25f, .03f, .07f), rush(.16f, .3f, .12f, .02f, .04f), .09f);
            case BOUNCE -> struck(.18f, .35f, 128, .8f, .03f, 246, .4f, .022f, 640, .12f, .010f);
            case PUTT -> struck(.09f, .5f, 1180, .45f, .012f, 2350, .2f, .006f, 460, .3f, .016f);
            case CLACK -> struck(.11f, .6f, 1240, .42f, .014f, 2180, .26f, .008f, 540, .34f, .020f, 3300, .1f, .004f);
            case WIN -> bars(.105f, 392, 494, 587, 784);
            default -> bars(.19f, 392, 311);
        };
    }
}
