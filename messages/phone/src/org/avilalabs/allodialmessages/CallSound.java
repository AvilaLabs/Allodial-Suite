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
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The voices of a call: from the microphone to the program, from there to the ear, and which of the phone's speakers it is. */
final class CallSound {
    private static final int RATE = 48000, FRAME = 960;

    /** Android takes up to seconds for some of what is asked of it here, and the screen doesn't wait for that. One after the other, over all calls. */
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    private final Context on;
    private final AudioManager m;
    private final AudioFocusRequest focus;
    private final AudioDeviceCallback comes;
    private final PowerManager.WakeLock near;
    /** Only since Android 12. */
    private final AudioManager.OnModeChangedListener modes;
    /** Android moves the sound for this one, and holds it while an ordinary call goes on. Null on older phones, and if it doesn't work. */
    private Phone phone;
    private Route route;
    private final boolean video;
    private ToneGenerator tone;
    private volatile boolean over, silent, thrifty;
    private boolean muted, talks, alone, rung, waits;
    Runnable changed = () -> { };

    /** What Android or an ordinary call asks for. */
    private final Phone.Asks asks = new Phone.Asks() {
        @Override public void answer() { Calls.answered(); }

        @Override public void end() { Calls.command("call-end"); }

        @Override public void hold(boolean is) { Calls.command("call-hold", is ? 1 : 0); }

        @Override public void silence() { Calls.hush(); }

        @Override public void mute(boolean is) { Calls.command("call-mute", is ? 1 : 0); }

        @Override public void moved() {
            if (over) return;
            if (phone != null && phone.failed) {
                phone = null;
                if (!rung) alone();
            }
            ear();
            changed.run();
        }
    };

    /** `rings` if it is here that the phone rings. Then only the buttons of a headset are listened to, and the sound stays with the ringtone. */
    CallSound(Context c, boolean rings, String name, boolean video) {
        on = c;
        this.video = video;
        rung = rings;
        route = new Route(video);
        m = c.getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE).setAudioAttributes(voice()).build();
        near = c.getSystemService(PowerManager.class).newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "messages:ear");
        near.setReferenceCounted(false);
        comes = new AudioDeviceCallback() {
            @Override public void onAudioDevicesAdded(AudioDeviceInfo[] d) { look(); }

            @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] d) { look(); }
        };
        modes = Build.VERSION.SDK_INT < 31 ? null : mode -> {
            // An ordinary call has begun or has ended. It goes first, as it does everywhere.
            boolean other = mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_RINGTONE && waits;
            if (over || other == waits) return;
            waits = other;
            Calls.command("call-hold", other ? 1 : 0);
            if (!other) WORK.execute(() -> { if (!over) m.setMode(AudioManager.MODE_IN_COMMUNICATION); });
        };
        if (Phone.able()) phone = new Phone(c, rings, name, video, asks);
        // Android may have said at once that it doesn't work.
        if (phone != null && phone.failed) phone = null;
        if (phone == null && !rings) alone();
    }

    /** Without Android's help: this app says that there is a call, and moves the sound by itself. */
    private void alone() {
        if (alone || over) return;
        alone = true;
        WORK.execute(() -> {
            m.setMode(AudioManager.MODE_IN_COMMUNICATION);
            m.requestAudioFocus(focus);
            m.registerAudioDeviceCallback(comes, Calls.MAIN);
            if (Build.VERSION.SDK_INT >= 31) m.addOnModeChangedListener(Calls.MAIN::post, modes);
        });
        look();
    }

    private static AudioAttributes voice() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    }

    /** `silent` if nothing that is said here goes out, since the microphone is off or the call waits. Then it isn't even listened to. */
    void set(boolean muted, boolean silent, boolean thrifty) {
        if (phone != null && this.muted && !muted) phone.loose();
        this.muted = muted;
        this.silent = silent;
        this.thrifty = thrifty;
    }

    void hold(boolean is) { if (phone != null) phone.hold(is); }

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

    /** Somebody else calls, and only the one who is in the call hears it. */
    void knocks() {
        WORK.execute(() -> {
            if (over || tone != null) return;
            try {
                ToneGenerator t = new ToneGenerator(AudioManager.STREAM_VOICE_CALL, 45);
                t.startTone(ToneGenerator.TONE_SUP_CALL_WAITING, 4000);
                Calls.MAIN.postDelayed(() -> new Thread(t::release, "tone").start(), 4200);
            } catch (RuntimeException e) {
                // Then it is only shown.
            }
        });
    }

    /** It can go on for the next call. */
    boolean stays() { return talks && !over && (phone == null || !phone.isOver()); }

    void talk() {
        rings(false);
        if (talks) return;
        talks = true;
        rung = false;
        if (phone != null) phone.active();
        else alone();
        ear();
        WORK.execute(() -> {
            new Thread(this::speak, "speak").start();
            new Thread(this::hear, "hear").start();
        });
    }

    /** `why` and `caller` as the program says it. */
    void end(String why, boolean caller) {
        over = true;
        rings(false);
        boolean own = alone, spoke = talks;
        Phone p = phone;
        WORK.execute(() -> {
            // One doesn't have to look at the phone to know that the call has ended. It comes out where the voice did.
            if (spoke) try {
                ToneGenerator t = new ToneGenerator(AudioManager.STREAM_VOICE_CALL, 40);
                t.startTone(ToneGenerator.TONE_PROP_PROMPT, 180);
                android.os.SystemClock.sleep(260);
                t.release();
            } catch (RuntimeException e) {
                // Then it ends without a sound.
            }
            Calls.MAIN.post(() -> { if (p != null) p.end(why, caller); });
            if (near.isHeld()) near.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY);
            if (!own) return;
            m.unregisterAudioDeviceCallback(comes);
            if (Build.VERSION.SDK_INT >= 31) {
                m.removeOnModeChangedListener(modes);
                m.clearCommunicationDevice();
            } else {
                m.setSpeakerphoneOn(false);
                m.stopBluetoothSco();
            }
            m.setMode(AudioManager.MODE_NORMAL);
            m.abandonAudioFocusRequest(focus);
        });
    }

    // -- where it comes out

    private static Route.Kind kind(AudioDeviceInfo d) {
        return switch (d.getType()) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> Route.Kind.EAR;
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> Route.Kind.SPEAKER;
            case AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> Route.Kind.WIRE;
            case AudioDeviceInfo.TYPE_HEARING_AID -> Route.Kind.AID;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET -> Route.air(String.valueOf(d.getProductName()));
            default -> null;
        };
    }

    /** What is connected now. */
    private void look() {
        WORK.execute(() -> {
            List<AudioDeviceInfo> all = Build.VERSION.SDK_INT >= 31 ? m.getAvailableCommunicationDevices() : List.of(m.getDevices(AudioManager.GET_DEVICES_OUTPUTS));
            List<Route.Way> ways = new ArrayList<>();
            for (AudioDeviceInfo d : all) {
                Route.Kind k = kind(d);
                if (k == null) continue;
                // Android gives its own name to all that is built in or has a wire.
                boolean named = k != Route.Kind.EAR && k != Route.Kind.SPEAKER && k != Route.Kind.WIRE;
                ways.add(new Route.Way(d.getId(), k, named ? String.valueOf(d.getProductName()) : ""));
            }
            Calls.MAIN.post(() -> {
                if (over || !alone) return;
                route.are(ways);
                go();
            });
        });
    }

    /** Brings the sound to where it should be. */
    private void go() {
        Route.Way w = route.now();
        if (w != null) WORK.execute(() -> {
            if (over) return;
            if (Build.VERSION.SDK_INT >= 31) {
                for (AudioDeviceInfo d : m.getAvailableCommunicationDevices()) if (d.getId() == w.id()) m.setCommunicationDevice(d);
                return;
            }
            boolean air = w.kind() != Route.Kind.EAR && w.kind() != Route.Kind.SPEAKER && w.kind() != Route.Kind.WIRE;
            m.setSpeakerphoneOn(w.kind() == Route.Kind.SPEAKER);
            if (air) m.startBluetoothSco();
            else m.stopBluetoothSco();
            m.setBluetoothScoOn(air);
        });
        ear();
        changed.run();
    }

    /** The screen goes dark at the ear, where a cheek would press something. */
    private void ear() {
        Route.Way w = way();
        boolean is = !rung && !over && w != null && w.kind() == Route.Kind.EAR;
        WORK.execute(() -> {
            if (is && !over && !near.isHeld()) near.acquire(12 * 3600_000);
            else if (!is && near.isHeld()) near.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY);
        });
    }

    private Route route() { return phone != null ? phone.route() : route; }

    /** Where it comes out now. Null until Android has said what there is. */
    Route.Way way() { return route().now(); }

    List<Route.Way> ways() { return route().all(); }

    /** The headphones are gone, and whoever wore them hears nothing unless the phone is at the ear. */
    boolean lost() { return route().lost(); }

    void choose(Route.Way w) {
        if (phone != null) phone.choose(w.id());
        else if (route.choose(w.id())) go();
        ear();
        changed.run();
    }

    /** To the loudspeaker, or back to where it would be without it. */
    void loud() {
        Route.Way now = way(), to = null;
        boolean is = now != null && now.kind() == Route.Kind.SPEAKER;
        for (Route.Way w : ways()) if (is ? w.worn() || to == null && w.kind() == Route.Kind.EAR : w.kind() == Route.Kind.SPEAKER) to = w;
        if (to != null) choose(to);
    }

    /** Once there are pictures, nobody holds the phone to the ear. */
    void video() {
        if (phone != null) phone.video();
        else if (route.video()) go();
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
            boolean listens = true;
            while (!over) {
                if (silent == listens) {
                    listens = !silent;
                    // Android's own sign for the microphone goes out with it.
                    if (listens) from.startRecording();
                    else from.stop();
                    // It counts from the beginning again.
                    read = old = 0;
                }
                if (!listens) {
                    // The program sends silence meanwhile, as much of it as there would be of the voice.
                    android.os.SystemClock.sleep(20);
                    continue;
                }
                int k = from.read(some, 0, FRAME);
                if (k < 0) throw new IllegalStateException();
                if (k < FRAME) continue;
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
