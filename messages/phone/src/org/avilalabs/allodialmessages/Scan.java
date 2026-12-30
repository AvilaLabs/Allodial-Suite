package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.graphics.ImageFormat;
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
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Size;
import android.view.Gravity;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.function.Consumer;

/** The camera, until it has seen a code that `use` can do something with. What is wrong with another one stands below it. No picture is kept. */
final class Scan<T> extends Page implements SurfaceHolder.Callback {
    private final String title, where;
    private final Use<T> use;
    private final Consumer<T> then;
    private TextView wrong;
    /** The last one that was of no use, so it isn't tried again and again. */
    private String bad = "";
    private boolean busy;
    private SurfaceView screen;
    private FrameLayout frame;
    private HandlerThread thread;
    private CameraDevice camera;
    private ImageReader pictures;
    private boolean ended;

    interface Use<T> { T of(String code) throws Core.Problem; }

    /** `where` says how the other phone gets to the code. */
    Scan(MainActivity on, String title, String where, Use<T> use, Consumer<T> then) {
        super(on);
        this.title = title;
        this.where = where;
        this.use = use;
        this.then = then;
    }

    @Override View make() {
        LinearLayout c = plain(title);
        frame = new FrameLayout(on);
        frame.setBackground(Look.round(on.getColor(R.color.on), Look.dp(on, 24)));
        frame.setClipToOutline(true);
        screen = new SurfaceView(on);
        screen.getHolder().addCallback(this);
        frame.addView(screen, new FrameLayout.LayoutParams(1, 1, Gravity.CENTER));
        c.addView(frame, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Look.dp(on, 380)));
        ((LinearLayout.LayoutParams) frame.getLayoutParams()).topMargin = Look.dp(on, 20);
        frame.addView(new Corners(on));
        TextView t = say(c, where, 18);
        t.setGravity(Gravity.CENTER);
        wrong = Look.add(c, Look.text(on, "", 15, R.color.red), 12);
        wrong.setGravity(Gravity.CENTER);
        wrong.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        c.setKeepScreenOn(true);
        return Look.scroll(c);
    }

    /** Where the code should be. They breathe a little, so it is clear that something is looking. */
    private static final class Corners extends View {
        private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Path path = new android.graphics.Path();

        Corners(MainActivity on) {
            super(on);
            p.setStyle(android.graphics.Paint.Style.STROKE);
            p.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            p.setStrokeJoin(android.graphics.Paint.Join.ROUND);
            p.setColor(-1);
            p.setStrokeWidth(Look.dp(on, 4));
            p.setShadowLayer(Look.dp(on, 4), 0, 0, 0x60000000);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        @Override protected void onDraw(android.graphics.Canvas c) {
            float d = getResources().getDisplayMetrics().density, t = getDrawingTime() / 1000f;
            float s = Math.min(getWidth(), getHeight()) * .33f + (Look.moves() ? 3 * d * (float) Math.sin(t * 2.4f) : 0), k = 26 * d, r = 14 * d;
            for (int i = 0; i < 4; i++) {
                c.save();
                c.translate(getWidth() / 2f, getHeight() / 2f);
                c.rotate(i * 90);
                path.rewind();
                path.moveTo(-s, -s + k);
                path.lineTo(-s, -s + r);
                path.quadTo(-s, -s, -s + r, -s);
                path.lineTo(-s + k, -s);
                c.drawPath(path, p);
                c.restore();
            }
            if (Look.moves()) postInvalidateDelayed(32);
        }
    }

    @Override void gone() {
        ended = true;
        stop();
    }

    private void failed() {
        on.main.post(() -> {
            if (ended) return;
            on.pop();
            on.tell("The camera isn’t working. Send an invitation instead.");
        });
    }

    @SuppressLint("MissingPermission") @Override public void surfaceCreated(SurfaceHolder h) {
        if (ended || thread != null) return;
        thread = new HandlerThread("camera");
        thread.start();
        Handler there = new Handler(thread.getLooper());
        CameraManager m = on.getSystemService(CameraManager.class);
        try {
            String best = null;
            for (String id : m.getCameraIdList()) {
                Integer way = m.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
                boolean back = way != null && way == CameraCharacteristics.LENS_FACING_BACK;
                if (best == null || back) best = id;
                if (back) break;
            }
            if (best == null) {
                failed();
                return;
            }
            var map = m.getCameraCharacteristics(best).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size size = null;
            for (Size s : map.getOutputSizes(ImageFormat.YUV_420_888))
                if (s.getWidth() <= 1280 && s.getHeight() <= 1280 && (size == null || s.getHeight() > size.getHeight()
                    || s.getHeight() == size.getHeight() && s.getWidth() < size.getWidth())) size = s;
            if (size == null) {
                failed();
                return;
            }
            h.setFixedSize(size.getWidth(), size.getHeight());
            // The sensor lies on its side while the phone is upright.
            float high = frame.getHeight(), wide = frame.getWidth(), ratio = size.getWidth() / (float) size.getHeight();
            float w = Math.max(wide, high / ratio);
            screen.setLayoutParams(new FrameLayout.LayoutParams(Math.round(w), Math.round(w * ratio), Gravity.CENTER));
            Surface shown = h.getSurface();
            pictures = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.YUV_420_888, 2);
            pictures.setOnImageAvailableListener(this::look, there);
            m.openCamera(best, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice c) { begin(c, shown, there); }
                @Override public void onDisconnected(CameraDevice c) { c.close(); }
                @Override public void onError(CameraDevice c, int error) {
                    c.close();
                    failed();
                }
            }, there);
        } catch (CameraAccessException | RuntimeException e) {
            failed();
        }
    }

    private void begin(CameraDevice c, Surface shown, Handler there) {
        camera = c;
        try {
            CaptureRequest.Builder r = c.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            r.addTarget(shown);
            r.addTarget(pictures.getSurface());
            r.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
            c.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR,
                List.of(new OutputConfiguration(shown), new OutputConfiguration(pictures.getSurface())), there::post,
                new CameraCaptureSession.StateCallback() {
                    @Override public void onConfigured(CameraCaptureSession s) {
                        try {
                            s.setRepeatingRequest(r.build(), null, there);
                        } catch (CameraAccessException | IllegalStateException e) {
                            failed();
                        }
                    }

                    @Override public void onConfigureFailed(CameraCaptureSession s) { failed(); }
                }));
        } catch (CameraAccessException | RuntimeException e) {
            failed();
        }
    }

    /** Only the brightness of each picture is used. */
    private void look(ImageReader r) {
        try (Image i = r.acquireLatestImage()) {
            if (i == null) return;
            Image.Plane p = i.getPlanes()[0];
            int w = i.getWidth(), h = i.getHeight(), step = p.getRowStride();
            ByteBuffer b = p.getBuffer();
            byte[] gray = new byte[w * h];
            for (int y = 0; y < h; y++) {
                ((java.nio.Buffer) b).position(y * step);
                b.get(gray, y * w, w);
            }
            byte[] got = Core.run("read", gray, w, h);
            if (got.length == 0) return;
            String s = new String(got, StandardCharsets.US_ASCII);
            on.main.post(() -> read(s));
        } catch (Core.Problem | RuntimeException e) {
            // This one couldn't be read, and there is another in a moment.
        }
    }

    /** One code at a time, and the camera goes on until one is right. */
    void read(String s) {
        if (ended || busy || s.equals(bad)) return;
        busy = true;
        on.act(() -> use.of(s), t -> {
            busy = false;
            if (ended) return;
            ended = true;
            view.performHapticFeedback(android.view.HapticFeedbackConstants.CONFIRM);
            on.pop();
            then.accept(t);
        }, why -> {
            busy = false;
            bad = s;
            wrong.setText(why);
        });
    }

    @Override public void surfaceChanged(SurfaceHolder h, int format, int w, int height) { }

    @Override public void surfaceDestroyed(SurfaceHolder h) { stop(); }

    private void stop() {
        if (camera != null) camera.close();
        if (pictures != null) pictures.close();
        if (thread != null) thread.quitSafely();
        camera = null;
        pictures = null;
        thread = null;
    }
}
