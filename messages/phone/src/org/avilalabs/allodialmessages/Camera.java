package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.ContentValues;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ImageDecoder;
import android.graphics.ImageFormat;
import android.graphics.Insets;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.OutputConfiguration;
import android.hardware.camera2.params.SessionConfiguration;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaMetadataRetriever;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.provider.MediaStore;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.util.Range;
import android.util.Size;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.FileDescriptor;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/** A photo or a video, taken now and sent from here. It is only in memory, unless somebody saves it to the photos of the phone. */
final class Camera extends FrameLayout implements Layer, TextureView.SurfaceTextureListener {
    /** With this many bits a second, two minutes stay under the 60 MB that a file can have. */
    private static final int BITS = 3_700_000, LONGEST = 120_000;
    private static final long FILE = 59L << 20;

    interface Taken { void send(byte[] whole, String words, boolean video); }

    private final MainActivity on;
    private final Taken taken;
    private final Runnable after;
    private final TextureView live;
    private final ImageView still;
    private final LinearLayout top, foot, modes, choice;
    /** What is written to it. */
    private final Field words;
    private final TextView said, photo, video;
    private final ImageView flash, flip, save;
    private final Shutter shutter;
    private final View blink;
    private final android.view.OrientationEventListener turns;
    private final ScaleGestureDetector pinch;
    private final Spring open = new Spring(0, .003f, this::opened);
    private HandlerThread thread;
    private Handler there;
    private CameraDevice camera;
    private CameraCaptureSession session;
    private CaptureRequest.Builder shows;
    private ImageReader pictures;
    private MediaRecorder recorder;
    private FileDescriptor file;
    private String id;
    private Size size;
    private int sensor, held, round;
    private float zoom = 1, zoomMost = 1;
    private boolean two, front, lit, canLight, films, filming, begins, wants, sound, closing, looking, shut;
    private long since;
    private byte[] got;
    private Bitmap look;
    private Film film;

    Camera(MainActivity on, Taken taken, Runnable after) {
        super(on);
        this.on = on;
        this.taken = taken;
        this.after = after;
        setBackgroundColor(0xff000000);
        setClickable(true);
        live = new TextureView(on);
        live.setSurfaceTextureListener(this);
        live.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(live, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        still = new ImageView(on);
        still.setScaleType(ImageView.ScaleType.FIT_CENTER);
        still.setVisibility(GONE);
        addView(still, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        blink = new View(on);
        blink.setBackgroundColor(0xff000000);
        blink.setAlpha(0);
        addView(blink);
        int one = Look.dp(on, 48);
        top = Look.row(on);
        top.addView(Look.button(on, R.drawable.i_close, -1, "Close", this::back), new LinearLayout.LayoutParams(one, one));
        said = Look.weight(Look.text(on, "", 15, R.color.main), 550);
        said.setTextColor(-1);
        said.setFontFeatureSettings("tnum");
        said.setGravity(Gravity.CENTER);
        top.addView(said, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        flash = Look.button(on, R.drawable.i_flash, -1, "Flash is off", this::light);
        save = Look.button(on, R.drawable.i_save, -1, "Save to the photos of this phone", this::keep);
        save.setVisibility(GONE);
        top.addView(flash, new LinearLayout.LayoutParams(one, one));
        top.addView(save, new LinearLayout.LayoutParams(one, one));
        addView(top, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.TOP));
        foot = Look.column(on);
        FrameLayout f = new FrameLayout(on);
        shutter = new Shutter();
        f.addView(shutter, new LayoutParams(Look.dp(on, 84), Look.dp(on, 84), Gravity.CENTER));
        flip = Look.button(on, R.drawable.i_flip, -1, "Switch to the other camera", this::other);
        flip.setBackground(Look.round(0x33ffffff, Look.dp(on, 24)));
        LayoutParams p = new LayoutParams(one, one, Gravity.CENTER);
        p.leftMargin = Look.dp(on, 118);
        f.addView(flip, p);
        foot.addView(f, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        modes = Look.row(on);
        modes.setGravity(Gravity.CENTER);
        photo = mode("Photo", false);
        video = mode("Video", true);
        modes.addView(photo);
        modes.addView(video);
        Look.add(foot, modes, 6);
        words = new Field(on);
        words.learns = () -> on.front() instanceof Talk t && t.timer() == 0;
        words.setHint("Add a message");
        words.setTextSize(16.5f);
        words.setTextColor(-1);
        words.setHintTextColor(0xb3ffffff);
        words.setBackground(Look.round(0x99202020, Look.dp(on, 23)));
        words.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            | android.text.InputType.TYPE_TEXT_FLAG_AUTO_CORRECT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        words.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        words.setMaxLines(4);
        words.setMinHeight(Look.dp(on, 48));
        words.setGravity(Gravity.CENTER_VERTICAL);
        words.setPadding(Look.dp(on, 17), Look.dp(on, 10), Look.dp(on, 17), Look.dp(on, 11));
        words.addTextChangedListener(new Coin(on));
        words.setVisibility(GONE);
        Look.add(foot, words, 0);
        LinearLayout.LayoutParams wide = (LinearLayout.LayoutParams) words.getLayoutParams();
        wide.setMargins(Look.dp(on, 20), 0, Look.dp(on, 20), Look.dp(on, 12));
        choice = Look.row(on);
        choice.setPadding(Look.dp(on, 20), 0, Look.dp(on, 20), 0);
        choice.setVisibility(GONE);
        TextView no = Look.pill(on, Look.PLAIN, "Retake", this::retake), yes = Look.pill(on, Look.FULL, "Send", this::send);
        no.setTextColor(-1);
        no.setBackground(Look.round(0x33ffffff, Look.dp(on, 25)));
        Look.add(choice, no, 0, 0, 1);
        Look.add(choice, yes, 0, 0, 1);
        ((LinearLayout.LayoutParams) yes.getLayoutParams()).leftMargin = Look.dp(on, 12);
        Look.add(foot, choice, 0);
        addView(foot, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        turns = new android.view.OrientationEventListener(on) {
            @Override public void onOrientationChanged(int a) { if (a >= 0) held = (a + 45) / 90 % 4 * 90; }
        };
        pinch = new ScaleGestureDetector(on, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override public boolean onScale(ScaleGestureDetector d) {
                zoom = Look.clamp(zoom * d.getScaleFactor(), 1, zoomMost);
                again();
                return true;
            }
        });
        Voice.quiet();
        setKeepScreenOn(true);
        open.like(.3f, 1);
        setAlpha(0);
        on.open(this, this);
        dark(true);
        open.go(1);
        turns.enable();
        words();
    }

    private TextView mode(String name, boolean films) {
        TextView t = Look.pill(on, Look.PLAIN, name, () -> mode(films));
        t.setTextSize(15);
        t.setTextColor(-1);
        return t;
    }

    private void opened(float v) {
        setAlpha(Look.clamp(v, 0, 1));
        setTranslationY((1 - v) * Look.dp(on, 40));
    }

    private void dark(boolean is) {
        WindowInsetsController c = on.getWindow().getInsetsController();
        int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        if (c != null && Look.light(on)) c.setSystemBarsAppearance(is ? 0 : both, both);
    }

    @Override public void fit(Insets b, int keys) {
        int s = Look.dp(on, 4);
        top.setPadding(b.left + s, b.top + s, b.right + s, 0);
        // Only the foot goes up with the keyboard, so the picture stays where it is.
        foot.setPadding(b.left, 0, b.right, Math.max(b.bottom, keys) + Look.dp(on, 10));
    }

    @Override public void back() {
        if (filming) stopFilm();
        else if (looking) retake();
        else close();
    }

    private void close() {
        if (closing) return;
        closing = true;
        shut();
        turns.disable();
        if (film != null) film.stop();
        on.closed(this);
        dark(false);
        after.run();
        open.like(.24f, 1).go(0, 0, () -> on.over().removeView(this));
    }

    @Override public boolean dispatchTouchEvent(MotionEvent m) { return !closing && super.dispatchTouchEvent(m); }

    @SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        if (looking && m.getActionMasked() == MotionEvent.ACTION_UP && words.hasFocus()) on.hideKeys();
        else if (!looking) pinch.onTouchEvent(m);
        else if (film != null && m.getActionMasked() == MotionEvent.ACTION_UP) {
            if (film.at() >= film.length() - 80) film.to(0);
            film.press();
        }
        return true;
    }

    /** Another app can want the camera while this one is out of sight. */
    @Override protected void onWindowVisibilityChanged(int v) {
        super.onWindowVisibilityChanged(v);
        if (v != VISIBLE) {
            if (filming) stopFilm();
            else shut();
        } else if (!looking && !closing && live != null && live.isAvailable()) start();
    }

    private void words() {
        for (TextView t : new TextView[] {photo, video}) {
            boolean is = t == video == films;
            t.setAlpha(is ? 1 : .6f);
            t.setSelected(is);
            Look.weight(t, is ? 700 : 500);
        }
        modes.setVisibility(looking ? GONE : filming ? INVISIBLE : VISIBLE);
        ((View) shutter.getParent()).setVisibility(looking ? GONE : VISIBLE);
        choice.setVisibility(looking ? VISIBLE : GONE);
        words.setVisibility(looking ? VISIBLE : GONE);
        flip.setVisibility(filming || !two ? INVISIBLE : VISIBLE);
        flash.setVisibility(looking || !canLight ? GONE : VISIBLE);
        save.setVisibility(looking ? VISIBLE : GONE);
        flash.setImageDrawable(Look.icon(on, R.drawable.i_flash, lit ? 0xffffd35c : -1));
        flash.setContentDescription(lit ? "Flash is on" : "Flash is off");
        if (!filming) said.setText(looking ? "" : films ? "Up to 2 minutes" : "");
        shutter.setContentDescription(films ? filming ? "Stop" : "Start filming" : "Take a photo. Hold to film");
        shutter.invalidate();
    }

    // -- the camera

    private boolean lens(CameraManager m, String c, int way) throws CameraAccessException {
        Integer w = m.getCameraCharacteristics(c).get(CameraCharacteristics.LENS_FACING);
        return w != null && w == way;
    }

    @SuppressLint("MissingPermission") private void start() {
        if (closing || thread != null) return;
        shut = false;
        int no = ++round;
        thread = new HandlerThread("camera");
        thread.start();
        there = new Handler(thread.getLooper());
        CameraManager m = on.getSystemService(CameraManager.class);
        try {
            id = null;
            boolean a = false, b = false;
            for (String c : m.getCameraIdList()) {
                a |= lens(m, c, CameraCharacteristics.LENS_FACING_BACK);
                b |= lens(m, c, CameraCharacteristics.LENS_FACING_FRONT);
            }
            two = a && b;
            for (String c : m.getCameraIdList())
                if (lens(m, c, front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK)) {
                    id = c;
                    break;
                }
            if (id == null && m.getCameraIdList().length > 0) id = m.getCameraIdList()[0];
            if (id == null) {
                failed();
                return;
            }
            CameraCharacteristics c = m.getCameraCharacteristics(id);
            Integer s = c.get(CameraCharacteristics.SENSOR_ORIENTATION);
            sensor = s == null ? 90 : s;
            canLight = Boolean.TRUE.equals(c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE));
            Range<Float> z = c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
            zoomMost = z == null ? 1 : Math.min(10, z.getUpper());
            zoom = 1;
            var map = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            float shape = films ? 16 / 9f : 4 / 3f;
            size = best(films ? map.getOutputSizes(MediaRecorder.class) : map.getOutputSizes(SurfaceTexture.class), shape, films ? 1280 : 1600);
            Size large = best(map.getOutputSizes(ImageFormat.JPEG), shape, 4100);
            pictures = ImageReader.newInstance(large.getWidth(), large.getHeight(), ImageFormat.JPEG, 1);
            pictures.setOnImageAvailableListener(this::came, there);
            m.openCamera(id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) {
                    on.main.post(() -> {
                        if (no != round || shut || closing) {
                            d.close();
                            return;
                        }
                        camera = d;
                        begin();
                    });
                }
                @Override public void onDisconnected(CameraDevice d) {
                    d.close();
                    on.main.post(() -> { if (no == round) shut(); });
                }
                @Override public void onError(CameraDevice d, int error) {
                    d.close();
                    failed();
                }
            }, there);
            fill();
            words();
        } catch (CameraAccessException | RuntimeException e) {
            failed();
        }
    }

    /** The one nearest to this shape and no larger than that. */
    private static Size best(Size[] all, float shape, int most) {
        Size b = all[0];
        float worth = -1e9f;
        for (Size s : all) {
            float w = s.getWidth(), v = -Math.abs(w / s.getHeight() - shape) * 1e5f + (w <= most ? w : -w);
            if (v <= worth) continue;
            worth = v;
            b = s;
        }
        return b;
    }

    private void failed() {
        on.main.post(() -> {
            if (closing) return;
            close();
            on.tell("The camera isn't working. Another app may be using it.");
        });
    }

    private void shut() {
        shut = true;
        round++;
        if (session != null) session.close();
        if (camera != null) camera.close();
        if (pictures != null) pictures.close();
        if (recorder != null) recorder.release();
        if (thread != null) thread.quitSafely();
        if (file != null) try {
            Os.close(file);
        } catch (ErrnoException e) {
            // It is closed already.
        }
        file = null;
        session = null;
        camera = null;
        pictures = null;
        recorder = null;
        thread = null;
        shows = null;
    }

    /** The picture of the camera, turned as the phone is held and in its own shape. */
    private void fill() {
        int w = getWidth(), h = getHeight();
        if (size == null || w == 0) return;
        int turn = on.getDisplay().getRotation() * 90;
        boolean lies = turn % 180 != 0;
        float a = lies ? size.getWidth() : size.getHeight(), b = lies ? size.getHeight() : size.getWidth();
        float f = Math.min(w / a, h / b), x = a * f, y = b * f;
        Matrix m = new Matrix();
        if (lies) {
            // Android turns it for a phone that is upright, so here it has to be turned back.
            RectF v = new RectF(0, 0, w, h), c = new RectF(0, 0, size.getHeight(), size.getWidth());
            c.offset(v.centerX() - c.centerX(), v.centerY() - c.centerY());
            m.setRectToRect(v, c, Matrix.ScaleToFit.FILL);
            m.postScale(f, f, v.centerX(), v.centerY());
            m.postRotate(turn == 90 ? -90 : 90, v.centerX(), v.centerY());
        } else m.setScale(x / w, y / h, w / 2f, h / 2f);
        live.setTransform(m);
    }

    private int turned() { return ((front ? sensor - held : sensor + held) + 360) % 360; }

    private void begin() {
        if (camera == null || !live.isAvailable()) return;
        try {
            SurfaceTexture t = live.getSurfaceTexture();
            t.setDefaultBufferSize(size.getWidth(), size.getHeight());
            Surface s = new Surface(t);
            shows = camera.createCaptureRequest(films ? CameraDevice.TEMPLATE_RECORD : CameraDevice.TEMPLATE_PREVIEW);
            shows.addTarget(s);
            ArrayList<OutputConfiguration> to = new ArrayList<>(List.of(new OutputConfiguration(s)));
            if (films) {
                record();
                shows.addTarget(recorder.getSurface());
                to.add(new OutputConfiguration(recorder.getSurface()));
            } else to.add(new OutputConfiguration(pictures.getSurface()));
            int no = round;
            camera.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR, to, on.main::post, new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession c) {
                    if (no != round) return;
                    session = c;
                    again();
                    if (begins) film();
                }
                @Override public void onConfigureFailed(CameraCaptureSession c) { failed(); }
            }));
        } catch (CameraAccessException | IOException | ErrnoException | RuntimeException e) {
            failed();
        }
    }

    private void set(CaptureRequest.Builder r) {
        r.set(CaptureRequest.CONTROL_AF_MODE, films ? CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO : CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
        r.set(CaptureRequest.CONTROL_AE_MODE, lit && !films ? CaptureRequest.CONTROL_AE_MODE_ON_ALWAYS_FLASH : CaptureRequest.CONTROL_AE_MODE_ON);
        r.set(CaptureRequest.FLASH_MODE, lit && films ? CaptureRequest.FLASH_MODE_TORCH : CaptureRequest.FLASH_MODE_OFF);
        r.set(CaptureRequest.CONTROL_ZOOM_RATIO, zoom);
    }

    private void again() {
        if (session == null || shows == null) return;
        try {
            set(shows);
            session.setRepeatingRequest(shows.build(), null, there);
        } catch (CameraAccessException | RuntimeException e) {
            // It is about to close.
        }
    }

    private void light() {
        lit = !lit;
        again();
        words();
    }

    private void other() {
        front = !front;
        lit = false;
        shut();
        start();
    }

    private void mode(boolean to) {
        if (films == to || filming) return;
        if (to && !sound) {
            // Without the microphone it films all the same, but without sound.
            sound = true;
            on.allow(new String[] {android.Manifest.permission.RECORD_AUDIO}, false, () -> mode(true), "Videos have no sound without the microphone.");
            if (on.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            if (films) return;
        }
        films = to;
        shut();
        start();
    }

    // -- a photo

    private void take() {
        if (session == null || camera == null || looking || films) return;
        looking = true;
        // What was seen stands still at once, and the sharp one takes its place a moment later.
        still.setImageBitmap(live.getBitmap());
        still.setVisibility(VISIBLE);
        if (Look.moves()) {
            blink.setAlpha(1);
            blink.animate().alpha(0).setDuration(180);
        }
        try {
            CaptureRequest.Builder r = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
            r.addTarget(pictures.getSurface());
            set(r);
            r.set(CaptureRequest.JPEG_ORIENTATION, turned());
            r.set(CaptureRequest.JPEG_QUALITY, (byte) 95);
            if (lit) {
                // The first flash is for measuring the light.
                shows.set(CaptureRequest.CONTROL_AE_PRECAPTURE_TRIGGER, CaptureRequest.CONTROL_AE_PRECAPTURE_TRIGGER_START);
                session.capture(shows.build(), null, there);
                shows.set(CaptureRequest.CONTROL_AE_PRECAPTURE_TRIGGER, CaptureRequest.CONTROL_AE_PRECAPTURE_TRIGGER_IDLE);
                postDelayed(() -> shoot(r), 700);
            } else shoot(r);
        } catch (CameraAccessException | RuntimeException e) {
            failed();
        }
        words();
    }

    private void shoot(CaptureRequest.Builder r) {
        try {
            if (session != null) session.capture(r.build(), null, there);
        } catch (CameraAccessException | RuntimeException e) {
            failed();
        }
    }

    private void came(ImageReader r) {
        try (Image i = r.acquireNextImage()) {
            if (i == null) return;
            ByteBuffer b = i.getPlanes()[0].getBuffer();
            byte[] all = new byte[b.remaining()];
            b.get(all);
            Bitmap seen = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(all)), (d, info, s) -> {
                d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                float f = Pictures.LARGEST / (float) Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                if (f < 1) d.setTargetSize(Math.round(info.getSize().getWidth() * f), Math.round(info.getSize().getHeight() * f));
            });
            on.main.post(() -> {
                if (closing || !looking) return;
                got = all;
                look = seen;
                still.setImageBitmap(seen);
                shut();
                if (wants) send();
            });
        } catch (IOException | RuntimeException e) {
            failed();
        }
    }

    // -- a video

    @SuppressWarnings("deprecation") private void record() throws IOException, ErrnoException {
        if (file != null) Os.close(file);
        // A file that is only in memory and has no name, so nothing of it stays behind.
        file = Os.memfd_create("video", 0);
        MediaRecorder r = recorder = android.os.Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(on) : new MediaRecorder();
        boolean hears = on.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED;
        if (hears) r.setAudioSource(MediaRecorder.AudioSource.CAMCORDER);
        r.setVideoSource(MediaRecorder.VideoSource.SURFACE);
        r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        r.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
        r.setVideoSize(size.getWidth(), size.getHeight());
        r.setVideoFrameRate(30);
        r.setVideoEncodingBitRate(BITS);
        if (hears) {
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            r.setAudioSamplingRate(44100);
            r.setAudioEncodingBitRate(96000);
        }
        r.setOrientationHint(turned());
        r.setMaxDuration(LONGEST);
        r.setMaxFileSize(FILE);
        r.setOutputFile(file);
        r.setOnInfoListener((x, what, more) -> {
            if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED || what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED) stopFilm();
        });
        r.setOnErrorListener((x, a, b) -> failed());
        r.prepare();
    }

    /** Holding the button films as long as it is held. */
    private void holds() {
        if (looking || filming) return;
        begins = true;
        if (films) film();
        else mode(true);
    }

    private void film() {
        begins = false;
        if (recorder == null || session == null || filming) return;
        try {
            recorder.start();
        } catch (RuntimeException e) {
            failed();
            return;
        }
        filming = true;
        since = android.os.SystemClock.elapsedRealtime();
        Look.tick(this);
        words();
        count();
    }

    private void count() {
        if (!filming) return;
        long ms = android.os.SystemClock.elapsedRealtime() - since;
        said.setText(Voice.time(ms) + " of 2:00");
        shutter.part = ms / (float) LONGEST;
        shutter.invalidate();
        postDelayed(this::count, 100);
    }

    private void stopFilm() {
        if (!filming) return;
        filming = false;
        looking = true;
        boolean good = true;
        try {
            recorder.stop();
        } catch (RuntimeException e) {
            good = false; // nothing was in it yet
        }
        byte[] b = good ? read() : null;
        still.setImageBitmap(live.getBitmap());
        shut();
        if (b == null) {
            on.tell("That was too short.");
            retake();
            return;
        }
        got = b;
        try (MediaMetadataRetriever r = new MediaMetadataRetriever()) {
            r.setDataSource(Film.source(b));
            look = r.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
        } catch (IOException | RuntimeException e) {
            look = null;
        }
        if (look == null) {
            failed();
            return;
        }
        still.setImageBitmap(look);
        still.setVisibility(VISIBLE);
        film = new Film(on, false);
        float f = Math.min(getWidth() / (float) look.getWidth(), getHeight() / (float) look.getHeight());
        addView(film, indexOfChild(blink), new LayoutParams(Math.round(look.getWidth() * f), Math.round(look.getHeight() * f), Gravity.CENTER));
        film.set(b);
        words();
    }

    private byte[] read() {
        try {
            long n = Os.lseek(file, 0, OsConstants.SEEK_END);
            if (n <= 0 || n > Pictures.FILE_MOST) return null;
            byte[] b = new byte[(int) n];
            for (int at = 0; at < b.length;) {
                int k = Os.pread(file, b, at, b.length - at, at);
                if (k <= 0) return null;
                at += k;
            }
            return b;
        } catch (ErrnoException | IOException e) {
            return null;
        }
    }

    // -- what becomes of it

    private void retake() {
        // What was written stays for the next one.
        on.hideKeys();
        looking = wants = begins = false;
        got = null;
        look = null;
        if (film != null) {
            film.stop();
            removeView(film);
            film = null;
        }
        still.setVisibility(GONE);
        still.setImageDrawable(null);
        shutter.part = 0;
        shut();
        start();
        words();
    }

    private void send() {
        if (got == null) {
            wants = true; // it is still being read
            return;
        }
        on.hideKeys();
        taken.send(got, words.getText().toString().trim(), film != null);
        close();
    }

    private void keep() {
        if (got == null) return;
        byte[] raw = got;
        boolean is = film != null;
        MainActivity.PICTURES.execute(() -> {
            byte[] clean = Clean.of(raw);
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, System.currentTimeMillis() + (is ? ".mp4" : ".jpg"));
            v.put(MediaStore.MediaColumns.MIME_TYPE, is ? "video/mp4" : "image/jpeg");
            Uri u = on.getContentResolver().insert(is ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            boolean good = false;
            try (OutputStream o = u == null ? new ByteArrayOutputStream() : on.getContentResolver().openOutputStream(u)) {
                o.write(clean == null ? raw : clean);
                good = u != null;
            } catch (IOException | RuntimeException e) {
                if (u != null) on.getContentResolver().delete(u, null, null);
            }
            String s = good ? "Saved to your photos" : "It couldn't be saved.";
            on.main.post(() -> on.tell(s));
        });
    }

    // -- the screen under it

    @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { if (!looking) start(); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) { fill(); }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) {
        shut();
        return true;
    }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture t) { }

    /** Tap for a photo, hold for a video. It says how much of the time is used. */
    private final class Shutter extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF r = new RectF();
        private final Spring in = new Spring(0, .003f, v -> invalidate());
        private float part;
        private boolean down, long_;
        private final Runnable hold = () -> {
            long_ = true;
            holds();
        };

        Shutter() {
            super(on);
            in.like(.28f, .8f);
            setAccessibilityDelegate(Look.BUTTON);
            setOnClickListener(v -> {
                if (filming) stopFilm();
                else if (films) film();
                else take();
            });
        }

        @SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
            switch (m.getActionMasked()) {
                case MotionEvent.ACTION_DOWN -> {
                    down = true;
                    long_ = false;
                    in.go(1);
                    if (!filming) postDelayed(hold, 380);
                }
                case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    removeCallbacks(hold);
                    down = false;
                    in.go(0);
                    if (long_) {
                        // It may not have begun yet, while the camera gets ready for it.
                        begins = false;
                        stopFilm();
                    } else if (m.getActionMasked() == MotionEvent.ACTION_UP) performClick();
                }
                default -> { }
            }
            return true;
        }

        @Override protected void onDraw(Canvas c) {
            float d = getResources().getDisplayMetrics().density, x = getWidth() / 2f, y = getHeight() / 2f, v = in.now();
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(4 * d);
            p.setColor(filming ? 0x66ffffff : -1);
            c.drawCircle(x, y, 37 * d, p);
            if (filming) {
                p.setColor(0xffff5a4d);
                r.set(x - 37 * d, y - 37 * d, x + 37 * d, y + 37 * d);
                c.drawArc(r, -90, 360 * part, false, p);
            }
            p.setStyle(Paint.Style.FILL);
            p.setColor(films ? 0xffff5a4d : -1);
            float k = (filming && !down ? 14 : 31 - 4 * v) * d;
            r.set(x - k, y - k, x + k, y + k);
            c.drawRoundRect(r, filming && !down ? 5 * d : k, filming && !down ? 5 * d : k, p);
        }
    }
}
