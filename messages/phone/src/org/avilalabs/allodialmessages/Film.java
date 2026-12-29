package org.avilalabs.allodialmessages;

import android.graphics.SurfaceTexture;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.view.Surface;
import android.view.TextureView;

/** Plays a video that is only in memory. */
final class Film extends TextureView implements TextureView.SurfaceTextureListener {
    private final MainActivity on;
    private final boolean round;
    private MediaPlayer player;
    private byte[] what;
    private boolean ready, wants = true, over;
    /** It can be seen now, it ended, or it can't be played. */
    Runnable shown = () -> { }, ended = () -> { }, failed = () -> { };

    /** `round` begins again and again, without a sound. */
    Film(MainActivity on, boolean round) {
        super(on);
        this.on = on;
        this.round = round;
        setOpaque(false);
        setSurfaceTextureListener(this);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    static MediaDataSource source(byte[] b) {
        return new MediaDataSource() {
            @Override public int readAt(long at, byte[] to, int off, int size) {
                if (at >= b.length) return -1;
                int k = (int) Math.min(size, b.length - at);
                System.arraycopy(b, (int) at, to, off, k);
                return k;
            }
            @Override public long getSize() { return b.length; }
            @Override public void close() { }
        };
    }

    void set(byte[] b) {
        what = b;
        if (isAvailable()) begin(getSurfaceTexture());
    }

    private void begin(SurfaceTexture t) {
        if (what == null || player != null || over) return;
        MediaPlayer p = player = new MediaPlayer();
        try {
            p.setDataSource(source(what));
            p.setSurface(new Surface(t));
            p.setLooping(round);
            if (round) p.setVolume(0, 0);
            else on.getSystemService(android.media.AudioManager.class).requestAudioFocus(new android.media.AudioFocusRequest.Builder(
                android.media.AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).build());
            p.setOnPreparedListener(x -> {
                ready = true;
                if (wants) p.start();
                else p.seekTo(0);
            });
            p.setOnInfoListener((x, kind, more) -> {
                if (kind == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) shown.run();
                return false;
            });
            p.setOnCompletionListener(x -> {
                wants = false;
                ended.run();
            });
            p.setOnErrorListener((x, a, b) -> {
                failed.run();
                return true;
            });
            p.prepareAsync();
        } catch (RuntimeException e) {
            failed.run();
        }
    }

    boolean plays() { return ready && player != null && wants; }

    void press() {
        wants = !wants;
        if (!ready || player == null) return;
        if (wants) player.start();
        else player.pause();
    }

    void hold(boolean still) {
        if (!ready || player == null || !wants) return;
        if (still) player.pause();
        else player.start();
    }

    int at() { return ready && player != null ? player.getCurrentPosition() : 0; }

    int length() { return ready && player != null ? Math.max(1, player.getDuration()) : 1; }

    void to(float part) { if (ready && player != null) player.seekTo((long) (part * length()), MediaPlayer.SEEK_CLOSEST); }

    void stop() {
        over = true;
        ready = false;
        if (player != null) player.release();
        player = null;
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { begin(t); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) { }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) {
        stop();
        return true;
    }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture t) { }
}
