package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;
import android.os.PowerManager;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayDeque;
import java.util.List;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The voices of a call: from the microphone to the program, from there to the ear, and which of the phone's speakers it is. */
final class CallSound {
    private static final int RATE = 48000, FRAME = 960;

    /** Android takes up to seconds for some of what is asked of it here, and the screen doesn't wait for that. One after the other, over all calls. */
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    private final AudioManager m;
    private final AudioFocusRequest focus;
    private final AudioDeviceCallback comes;
    private final PowerManager.WakeLock near;
    private ToneGenerator tone;
    private volatile boolean over, muted, thrifty, video;
    private boolean talks;
    private volatile int chosen = -1, kind;
    private volatile List<Integer> kinds = List.of();
    Runnable changed = () -> { };

    CallSound(Context c, boolean video) {
        this.video = video;
        kind = video ? SPEAKER : EAR;
        m = c.getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE).setAudioAttributes(voice()).build();
        near = c.getSystemService(PowerManager.class).newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "messages:ear");
        comes = new AudioDeviceCallback() {
            @Override public void onAudioDevicesAdded(AudioDeviceInfo[] d) {
                // What was just put on is what somebody wants to use.
                chosen = -1;
                route();
            }

            @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] d) { route(); }
        };
        WORK.execute(() -> {
            m.setMode(AudioManager.MODE_IN_COMMUNICATION);
            m.requestAudioFocus(focus);
            m.registerAudioDeviceCallback(comes, Calls.MAIN);
        });
        route();
    }

    private static AudioAttributes voice() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    }

    void set(boolean muted, boolean thrifty) {
        this.muted = muted;
        this.thrifty = thrifty;
    }

    /** The sound of a phone that rings at the other end. */
    void rings(boolean on) {
        WORK.execute(() -> {
            ToneGenerator old = tone;
            tone = null;
            // It can take seconds until this one has let go, and the voices don't wait for it either.
            if (old != null) new Thread(old::release, "tone").start();
            if (!on || over) return;
            try {
                tone = new ToneGenerator(AudioManager.STREAM_VOICE_CALL, 60);
                tone.startTone(ToneGenerator.TONE_SUP_RINGTONE);
            } catch (RuntimeException e) {
                tone = null;
            }
        });
    }

    void talk() {
        rings(false);
        if (talks) return;
        talks = true;
        WORK.execute(() -> {
            new Thread(this::speak, "speak").start();
            new Thread(this::hear, "hear").start();
        });
    }

    void end() {
        over = true;
        rings(false);
        WORK.execute(() -> {
            m.unregisterAudioDeviceCallback(comes);
            if (near.isHeld()) near.release();
            if (Build.VERSION.SDK_INT >= 31) m.clearCommunicationDevice();
            else {
                m.setSpeakerphoneOn(false);
                m.stopBluetoothSco();
            }
            m.setMode(AudioManager.MODE_NORMAL);
            m.abandonAudioFocusRequest(focus);
        });
    }

    // -- where it comes out

    static final int EAR = 0, SPEAKER = 1, WIRE = 2, AIR = 3;

    private static int kind(int type) {
        return switch (type) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> EAR;
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> SPEAKER;
            case AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> WIRE;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID -> AIR;
            default -> -1;
        };
    }

    private TreeMap<Integer, AudioDeviceInfo> all() {
        TreeMap<Integer, AudioDeviceInfo> out = new TreeMap<>();
        List<AudioDeviceInfo> all = Build.VERSION.SDK_INT >= 31 ? m.getAvailableCommunicationDevices() : List.of(m.getDevices(AudioManager.GET_DEVICES_OUTPUTS));
        for (AudioDeviceInfo d : all) if (kind(d.getType()) >= 0) out.putIfAbsent(kind(d.getType()), d);
        return out;
    }

    List<Integer> kinds() { return kinds; }

    static String name(int kind) {
        return switch (kind) {
            case SPEAKER -> "Speaker";
            case WIRE -> "Headphones";
            case AIR -> "Bluetooth";
            default -> "Phone";
        };
    }

    int kind() { return kind; }

    void choose(int kind) {
        chosen = this.kind = kind;
        changed.run();
        route();
    }

    /** Once there are pictures, nobody holds the phone to the ear. */
    void video() {
        if (video) return;
        video = true;
        route();
    }

    private void route() {
        WORK.execute(() -> {
            if (over) return;
            TreeMap<Integer, AudioDeviceInfo> all = all();
            int k = SPEAKER;
            for (int x : new int[] {SPEAKER, video ? SPEAKER : EAR, WIRE, AIR, chosen}) if (all.containsKey(x)) k = x;
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo d = all.get(k);
                if (d != null) m.setCommunicationDevice(d);
            } else {
                m.setSpeakerphoneOn(k == SPEAKER);
                if (k == AIR) m.startBluetoothSco();
                else m.stopBluetoothSco();
                m.setBluetoothScoOn(k == AIR);
            }
            // The screen goes dark at the ear, where a cheek would press something.
            if (k == EAR && !near.isHeld()) near.acquire();
            else if (k != EAR && near.isHeld()) near.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY);
            kind = k;
            kinds = List.copyOf(all.keySet());
            Calls.MAIN.post(() -> { if (!over) changed.run(); });
        });
    }

    // -- the microphone

    private static final int LARGE = 30_000, SMALL = 14_800;

    @SuppressLint("MissingPermission") private void speak() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);
        AudioRecord from = null;
        MediaCodec codec = null;
        AcousticEchoCanceler echo = null;
        NoiseSuppressor noise = null;
        try {
            int least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            from = new AudioRecord.Builder().setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build()).setBufferSizeInBytes(Math.max(least, FRAME * 4)).build();
            int id = from.getAudioSessionId();
            if (AcousticEchoCanceler.isAvailable() && (echo = AcousticEchoCanceler.create(id)) != null) echo.setEnabled(true);
            if (NoiseSuppressor.isAvailable() && (noise = NoiseSuppressor.create(id)) != null) noise.setEnabled(true);
            boolean small = thrifty;
            int rate = small ? SMALL : LARGE;
            codec = encoder(rate);
            from.startRecording();
            short[] some = new short[FRAME];
            AudioTimestamp stamp = new AudioTimestamp();
            MediaCodec.BufferInfo i = new MediaCodec.BufferInfo();
            // When the frames in the encoder were recorded. It counts its own time from the first one, which is wrong once some sound was lost.
            ArrayDeque<Long> inside = new ArrayDeque<>();
            long read = 0, last = 0;
            int old = 0;
            while (!over) {
                int k = from.read(some, 0, FRAME);
                if (k < 0) throw new IllegalStateException();
                if (k < FRAME) continue;
                if (muted) java.util.Arrays.fill(some, (short) 0);
                read += FRAME;
                long now = System.nanoTime() / 1000, at = now - 20_000;
                if (from.getTimestamp(stamp, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS) {
                    long t = stamp.nanoTime / 1000 + (read - FRAME - stamp.framePosition) * 1_000_000 / RATE;
                    if (t < now && t > now - 400_000) at = t;
                    // If the phone couldn't keep up, sound was lost before it could be read. Then all that follows seems to be old.
                    old = now - t > 60_000 ? old + 1 : 0;
                    if (old > 25) {
                        read += (now - 20_000 - t) * RATE / 1_000_000;
                        old = 0;
                    }
                }
                last = at = Math.max(at, last + 1);
                if (small != thrifty) {
                    small = thrifty;
                    rate = small ? SMALL : LARGE;
                    codec.release();
                    codec = encoder(rate);
                    inside.clear();
                }
                int in = codec.dequeueInputBuffer(20_000);
                if (in < 0) continue;
                ByteBuffer b = codec.getInputBuffer(in);
                b.clear();
                b.order(ByteOrder.nativeOrder()).asShortBuffer().put(some);
                codec.queueInputBuffer(in, 0, FRAME * 2, at, 0);
                inside.add(at);
                int o;
                // It comes out within a few milliseconds, and one round later it would be 20 ms old.
                long wait = 8000;
                while ((o = codec.dequeueOutputBuffer(i, wait)) != MediaCodec.INFO_TRY_AGAIN_LATER) {
                    if (o < 0) continue;
                    if (i.size > 0 && (i.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        byte[] f = new byte[i.size];
                        codec.getOutputBuffer(o).position(i.offset).get(f);
                        if (f.length > (small ? 40 : 80)) {
                            // Each packet has the same length, so a frame that is too large can't go. The next ones are smaller.
                            rate = rate * 19 / 20;
                            android.os.Bundle to = new android.os.Bundle();
                            to.putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, rate);
                            codec.setParameters(to);
                        }
                        Long then = inside.poll();
                        long ago = then == null ? 20_000 : Math.max(0, System.nanoTime() / 1000 - then);
                        if (ago > 120_000) late = System.nanoTime();
                        Core.run("call-say", f, ago);
                        wait = 0;
                    }
                    codec.releaseOutputBuffer(o, false);
                }
            }
        } catch (Core.Problem e) {
            // The call is over.
        } catch (IOException | RuntimeException e) {
            failed = true;
            Calls.MAIN.post(changed);
        }
        if (echo != null) echo.release();
        if (noise != null) noise.release();
        if (from != null) from.release();
        if (codec != null) codec.release();
    }

    /** When a frame of the voice last took too long, because the phone has too much to do. */
    private static volatile long late;

    static boolean isLate() { return late != 0 && System.nanoTime() - late < 2_000_000_000; }

    /** The microphone or the speaker can't be used. */
    volatile boolean failed;

    private static MediaCodec encoder(int rate) throws IOException {
        MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_OPUS, RATE, 1);
        f.setInteger(MediaFormat.KEY_BIT_RATE, rate);
        f.setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR);
        f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, FRAME * 2);
        f.setInteger(MediaFormat.KEY_PRIORITY, 0);
        MediaCodec c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_OPUS);
        c.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        c.start();
        return c;
    }

    // -- the speaker

    private void hear() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);
        AudioTrack to = null;
        MediaCodec codec = null;
        try {
            AudioFormat f = new AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build();
            int least = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            to = new AudioTrack.Builder().setAudioAttributes(voice()).setAudioFormat(f).setBufferSizeInBytes(Math.max(least, FRAME * 4))
                .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY).build();
            // As little as goes, and more only if it runs dry.
            to.setBufferSizeInFrames(FRAME);
            codec = decoder();
            to.play();
            AudioTimestamp stamp = new AudioTimestamp();
            MediaCodec.BufferInfo i = new MediaCodec.BufferInfo();
            short[] some = new short[FRAME / 2];
            long written = 0, late = 40_000, name = 0;
            int dry = 0;
            String kind = "";
            byte[] sound = {};
            while (!over) {
                byte[] r = Core.run("call-hear", kind, sound, late);
                kind = "";
                sound = new byte[0];
                if (r[0] == 1) {
                    kind = "bad";
                    int in = codec.dequeueInputBuffer(10_000);
                    if (in < 0) continue;
                    ByteBuffer b = codec.getInputBuffer(in);
                    b.clear();
                    b.put(r, 1, r.length - 1);
                    codec.queueInputBuffer(in, 0, r.length - 1, name += 20_000, 0);
                    int o;
                    while ((o = codec.dequeueOutputBuffer(i, 12_000)) != MediaCodec.INFO_TRY_AGAIN_LATER) {
                        if (o < 0) continue;
                        if (i.size > 0) {
                            sound = new byte[i.size];
                            codec.getOutputBuffer(o).position(i.offset).get(sound);
                            kind = "sound";
                        }
                        codec.releaseOutputBuffer(o, false);
                        if (kind.equals("sound")) break;
                    }
                    continue;
                }
                ByteBuffer.wrap(r, 1, r.length - 1).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(some);
                int k = to.write(some, 0, some.length);
                if (k < 0) throw new IllegalStateException();
                written += k;
                if (to.getTimestamp(stamp)) {
                    long l = (written - stamp.framePosition) * 1_000_000 / RATE - (System.nanoTime() - stamp.nanoTime) / 1000;
                    if (l > 0 && l < 500_000) late += (l - late) / 32;
                }
                if (to.getUnderrunCount() > dry) {
                    dry = to.getUnderrunCount();
                    to.setBufferSizeInFrames(Math.min(to.getBufferSizeInFrames() + FRAME / 4, FRAME * 2));
                }
            }
        } catch (Core.Problem e) {
            // The call is over.
        } catch (IOException | RuntimeException e) {
            failed = true;
            Calls.MAIN.post(changed);
        }
        if (to != null) to.release();
        if (codec != null) codec.release();
    }

    private static MediaCodec decoder() throws IOException {
        MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_OPUS, RATE, 1);
        // The head of an Opus file with one channel, nothing to skip and 48 kHz.
        ByteBuffer h = ByteBuffer.allocate(19).order(ByteOrder.LITTLE_ENDIAN);
        h.put("OpusHead".getBytes(java.nio.charset.StandardCharsets.US_ASCII)).put((byte) 1).put((byte) 1).putShort((short) 0).putInt(RATE).putShort((short) 0)
            .put((byte) 0).flip();
        f.setByteBuffer("csd-0", h);
        for (String s : new String[] {"csd-1", "csd-2"}) f.setByteBuffer(s, ByteBuffer.allocate(8));
        f.setInteger(MediaFormat.KEY_PRIORITY, 0);
        MediaCodec c = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_AUDIO_OPUS);
        c.configure(f, null, null, 0);
        c.start();
        return c;
    }
}
