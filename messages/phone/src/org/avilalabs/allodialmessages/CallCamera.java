package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.OutputConfiguration;
import android.hardware.camera2.params.SessionConfiguration;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.Matrix;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Range;
import android.util.Size;
import android.view.OrientationEventListener;
import android.view.Surface;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.List;

/**
 * The camera during a call. The graphics chip draws each picture twice, at the size the network has room for and into the small one of oneself.
 * So the size can change at any moment and the camera goes on.
 */
final class CallCamera {
    private static final float[] ALL = {-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1};
    private static final String POINTS = "uniform mat4 m; attribute vec4 at; varying vec2 v;"
        + "void main() { gl_Position = vec4(at.xy, 0.0, 1.0); v = (m * vec4(at.zw, 0.0, 1.0)).xy; }",
        COLORS = "#extension GL_OES_EGL_image_external : require\nprecision mediump float; varying vec2 v; uniform samplerExternalOES s;"
        + "void main() { gl_FragColor = texture2D(s, v); }";

    private final Context c;
    private final CameraManager all;
    private final HandlerThread thread = new HandlerThread("camera", android.os.Process.THREAD_PRIORITY_VIDEO);
    private final Handler on;
    private final PowerManager.OnThermalStatusChangedListener warm;
    private final OrientationEventListener turns;
    private final Runnable trouble;
    private boolean front = true, over;
    private volatile boolean tall = true, frontNow = true;
    private volatile int heat;
    private int held;
    // Only touched on the thread.
    private CameraDevice camera;
    private CameraCaptureSession session;
    private boolean real;
    private EGLDisplay display;
    private EGLContext context;
    private EGLConfig config;
    private EGLSurface none, own, to;
    private SurfaceTexture picture, ownPlace;
    private int texture, program;
    /** OpenGL only knows where it is. Without this it would be cleared away in the middle of a call, and all pictures would stand still. */
    private FloatBuffer points;
    private final float[] matrix = new float[16], turned = new float[16];
    private CallCodec.Encoder encoder;
    private long last, due, asked;
    private int rate;
    private List<Range<Integer>> paces = List.of();
    /** When the last picture was done, and how long one takes on average. */
    private long rest, cost, again;
    private int at;
    private int tries;

    /** `trouble` runs if there is no camera to be had. */
    CallCamera(Context c, Runnable trouble) {
        this.c = c;
        this.trouble = trouble;
        all = c.getSystemService(CameraManager.class);
        thread.start();
        on = new Handler(thread.getLooper());
        // The way the phone is held, also when the screen doesn't turn with it.
        turns = new OrientationEventListener(c) {
            @Override public void onOrientationChanged(int d) {
                if (d == ORIENTATION_UNKNOWN) return;
                int off = Math.abs(((d - held * 90 + 540) % 360) - 180);
                if (off < 55) return;
                held = (d + 45) / 90 % 4;
                tell();
            }
        };
        turns.enable();
        tell();
        warm = s -> heat = s;
        saves = c.getSystemService(PowerManager.class).isPowerSaveMode();
        c.getSystemService(PowerManager.class).addThermalStatusListener(warm);
        on.post(() -> {
            try {
                draws();
                open();
            } catch (CameraAccessException | RuntimeException e) {
                fails();
            }
        });
    }

    /** Who waits for the next frame as a still picture. */
    private volatile java.util.function.Consumer<Bitmap> still;

    /** The next frame as others see it, upright. The camera goes on as it was. */
    void still(java.util.function.Consumer<Bitmap> then) { still = then; }

    private void stills() {
        java.util.function.Consumer<Bitmap> then = still;
        still = null;
        int w = tall ? 720 : 1280, h = tall ? 1280 : 720;
        EGLSurface s = EGL14.eglCreatePbufferSurface(display, config, new int[] {EGL14.EGL_WIDTH, w, EGL14.EGL_HEIGHT, h, EGL14.EGL_NONE}, 0);
        picture.getTransformMatrix(matrix);
        try {
            if (!draw(s, seen(), 0)) return;
            ByteBuffer all = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder());
            GLES20.glReadPixels(0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, all);
            Bitmap read = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            read.copyPixelsFromBuffer(all);
            // It was read from the bottom up.
            android.graphics.Matrix up = new android.graphics.Matrix();
            up.postScale(1, -1);
            up.postRotate(90 * turned());
            Bitmap done = Bitmap.createBitmap(read, 0, 0, w, h, up, false);
            Calls.MAIN.post(() -> then.accept(done));
        } catch (RuntimeException | OutOfMemoryError e) {
            // Then there is none, and whoever waits gives up.
        } finally {
            EGL14.eglMakeCurrent(display, none, none, context);
            if (s != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, s);
        }
    }

    /** The picture as others see it, with words the right way round. */
    private float[] seen() {
        if (!frontNow) return matrix;
        float[] flips = new float[16];
        Matrix.setIdentityM(flips, 0);
        Matrix.translateM(flips, 0, 1, 0, 0);
        Matrix.scaleM(flips, 0, -1, 1, 1);
        Matrix.multiplyMM(turned, 0, matrix, 0, flips, 0);
        return turned;
    }

    boolean isFront() { return front; }

    /** How many quarters the picture that goes out has to be turned to stand upright. */
    int turned() { return front ? (4 - held) % 4 : held; }

    /** Tells the other side how to turn the picture. Seen from the camera in front, the phone turns the other way. */
    private void tell() { Calls.command("call-picture", 1, turned()); }

    void flip() {
        front = !front;
        tell();
        on.post(() -> {
            close();
            near = 1;
            if (rests) return;
            try {
                open();
            } catch (CameraAccessException | RuntimeException e) {
                fails();
            }
        });
    }

    /** Where to show oneself, or null for nowhere. */
    void own(SurfaceTexture s) {
        on.post(() -> {
            if (ownPlace != null && ownPlace != s) {
                lets();
                ownPlace.release();
            }
            ownPlace = s;
            again = 0;
            shows();
        });
    }

    private void lets() {
        if (own == null) return;
        // The one that was drawn on last would only go with the next one, and until then the view can't have another.
        EGL14.eglMakeCurrent(display, none, none, context);
        EGL14.eglDestroySurface(display, own);
        own = null;
    }

    /** Makes a surface for one's own picture, and a new one if the view has changed its shape. It doesn't always work at once. */
    private void shows() {
        if (ownPlace == null || display == null || System.nanoTime() < again) return;
        lets();
        again = System.nanoTime() + 300_000_000;
        try {
            EGLSurface x = EGL14.eglCreateWindowSurface(display, config, ownPlace, new int[] {EGL14.EGL_NONE}, 0);
            own = x == EGL14.EGL_NO_SURFACE ? null : x;
        } catch (IllegalArgumentException | android.view.Surface.OutOfResourcesException e) {
            // The view is gone already.
        }
    }

    /** The phone has too much to do, so the camera is off until the voice has room again. Nobody else gets to see anything of it meanwhile. */
    void rests(boolean is) {
        if (rests == is) return;
        rests = is;
        on.post(() -> {
            Gauge.filmed.rests();
            Gauge.sent.rests();
            if (over) return;
            close();
            if (is) {
                fresh(null);
                return;
            }
            try {
                open();
            } catch (CameraAccessException | RuntimeException e) {
                fails();
            }
        });
    }

    private volatile boolean rests;

    void end() {
        if (over) return;
        over = true;
        turns.disable();
        c.getSystemService(PowerManager.class).removeThermalStatusListener(warm);
        Gauge.filmed.rests();
        Gauge.sent.rests();
        Calls.command("call-picture", 0, 0);
        on.post(() -> {
            close();
            fresh(null);
            if (display != null) {
                EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                for (EGLSurface s : new EGLSurface[] {own, none}) if (s != null) EGL14.eglDestroySurface(display, s);
                EGL14.eglDestroyContext(display, context);
                EGL14.eglReleaseThread();
            }
            if (picture != null) picture.release();
            if (ownPlace != null) ownPlace.release();
            thread.quit();
        });
    }

    private void fails() {
        close();
        if (over) return;
        // Another app may still be letting go of it.
        if (++tries < 4) on.postDelayed(() -> {
            if (over) return;
            try {
                open();
            } catch (CameraAccessException | RuntimeException e) {
                fails();
            }
        }, 700);
        else Calls.MAIN.post(trouble);
    }

    // -- the camera

    @SuppressLint("MissingPermission") private void open() throws CameraAccessException {
        String best = null;
        for (String id : all.getCameraIdList()) {
            Integer f = all.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
            boolean is = f != null && f == (front ? CameraMetadata.LENS_FACING_FRONT : CameraMetadata.LENS_FACING_BACK);
            if (is) {
                best = id;
                break;
            }
            if (best == null) best = id;
        }
        if (best == null || picture == null) throw new CameraAccessException(CameraAccessException.CAMERA_ERROR);
        CameraCharacteristics k = all.getCameraCharacteristics(best);
        Integer turn = k.get(CameraCharacteristics.SENSOR_ORIENTATION), clock = k.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE),
            facing = k.get(CameraCharacteristics.LENS_FACING);
        tall = turn == null || turn % 180 == 90;
        frontNow = facing != null && facing == CameraMetadata.LENS_FACING_FRONT;
        real = clock != null && clock == CameraMetadata.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME;
        Size size = new Size(1280, 720);
        for (Size s : k.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP).getOutputSizes(SurfaceTexture.class)) {
            if (s.getWidth() == 1920 && s.getHeight() == 1080) size = s;
        }
        picture.setDefaultBufferSize(size.getWidth(), size.getHeight());
        Range<Float> zoom = k.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
        least = zoom == null ? 1 : zoom.getLower();
        // Beyond this there is nothing left to see in a call.
        most = zoom == null ? 1 : Math.min(8, zoom.getUpper());
        Range<Integer>[] can = k.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
        paces = can == null ? List.of() : List.of(can);
        rate = 0;
        Range<Integer> pace = pace(paces);
        all.openCamera(best, new CameraDevice.StateCallback() {
            @Override public void onOpened(CameraDevice d) {
                if (over || rests) {
                    d.close();
                    return;
                }
                camera = d;
                try {
                    films(d, pace);
                } catch (CameraAccessException | RuntimeException e) {
                    fails();
                }
            }

            @Override public void onDisconnected(CameraDevice d) {
                d.close();
                if (camera == d) fails();
            }

            @Override public void onError(CameraDevice d, int e) {
                d.close();
                if (camera == d || camera == null) fails();
            }
        }, on);
    }

    /** Thirty pictures a second, and down to fifteen in the dark, where each one then gets more light. */
    private static Range<Integer> pace(List<Range<Integer>> all) {
        Range<Integer> best = null;
        for (Range<Integer> r : all) {
            if (r.getUpper() != 30) continue;
            if (best == null || Math.abs(r.getLower() - 15) < Math.abs(best.getLower() - 15)) best = r;
        }
        return best;
    }

    private void films(CameraDevice d, Range<Integer> pace) throws CameraAccessException {
        Surface s = new Surface(picture);
        CaptureRequest.Builder b = d.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
        b.addTarget(s);
        if (pace != null) b.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, pace);
        if (near != 1) b.set(CaptureRequest.CONTROL_ZOOM_RATIO, near);
        asks = b;
        // It would hold pictures back to look ahead.
        b.set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE, CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_OFF);
        d.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR, List.of(new OutputConfiguration(s)), on::post,
            new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession x) {
                    if (camera != d) return;
                    session = x;
                    try {
                        x.setRepeatingRequest(b.build(), taken(), on);
                        tries = 0;
                    } catch (CameraAccessException | IllegalStateException e) {
                        fails();
                    }
                }

                @Override public void onConfigureFailed(CameraCaptureSession x) { fails(); }
            }));
    }

    private void close() {
        if (session != null) session.close();
        if (camera != null) camera.close();
        session = null;
        camera = null;
    }

    // -- drawing

    private void draws() {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
        int[] v = new int[2];
        EGLConfig[] got = new EGLConfig[1];
        int recordable = 0x3142;
        if (!EGL14.eglInitialize(display, v, 0, v, 1) || !EGL14.eglChooseConfig(display, new int[] {EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8,
            EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE,
            EGL14.EGL_WINDOW_BIT | EGL14.EGL_PBUFFER_BIT, recordable, 1, EGL14.EGL_NONE}, 0, got, 0, 1, v, 0) || v[0] == 0) throw new IllegalStateException();
        config = got[0];
        context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, new int[] {EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
        none = EGL14.eglCreatePbufferSurface(display, config, new int[] {EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE}, 0);
        EGL14.eglMakeCurrent(display, none, none, context);
        program = GLES20.glCreateProgram();
        for (int k : new int[] {GLES20.GL_VERTEX_SHADER, GLES20.GL_FRAGMENT_SHADER}) {
            int s = GLES20.glCreateShader(k);
            GLES20.glShaderSource(s, k == GLES20.GL_VERTEX_SHADER ? POINTS : COLORS);
            GLES20.glCompileShader(s);
            GLES20.glAttachShader(program, s);
        }
        GLES20.glLinkProgram(program);
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, v, 0);
        if (v[0] == 0) throw new IllegalStateException();
        GLES20.glUseProgram(program);
        points = ByteBuffer.allocateDirect(64).order(ByteOrder.nativeOrder()).asFloatBuffer().put(ALL);
        points.position(0);
        at = GLES20.glGetUniformLocation(program, "m");
        int corner = GLES20.glGetAttribLocation(program, "at");
        GLES20.glEnableVertexAttribArray(corner);
        GLES20.glVertexAttribPointer(corner, 4, GLES20.GL_FLOAT, false, 16, points);
        GLES20.glGenTextures(1, v, 0);
        texture = v[0];
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture);
        for (int k : new int[] {GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_TEXTURE_MAG_FILTER}) {
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, k, GLES20.GL_LINEAR);
        }
        picture = new SurfaceTexture(texture);
        picture.setOnFrameAvailableListener(s -> frame(), on);
        if (ownPlace != null) {
            SurfaceTexture s = ownPlace;
            own(s);
        }
    }

    private void frame() {
        if (over) return;
        EGL14.eglMakeCurrent(display, none, none, context);
        picture.updateTexImage();
        Gauge.filmed.beat();
        CallLog log = CallLog.now;
        if (log != null) log.add('c', picture.getTimestamp() / 1000, CallLog.us());
        if (still != null) stills();
        long now = System.nanoTime();
        // The voice comes first. A phone that is too slow for all pictures leaves some out, so that at least a third of the time is left for the rest.
        if (now - rest < (CallSound.isLate() ? 90_000_000 : cost / 2)) {
            CallLog.out(CallSound.isLate() ? 'v' : 'd');
            return;
        }
        picture.getTransformMatrix(matrix);
        long age = (real ? SystemClock.elapsedRealtimeNanos() : now) - picture.getTimestamp();
        // Some cameras count from somewhere else.
        long taken = Math.max(last + 1000, now - (age < 0 || age > 300_000_000 ? 40_000_000 : age));
        try {
            send(now, taken);
        } catch (Core.Problem e) {
            // The call is over, or hasn't begun.
        }
        last = taken;
        // Like in a mirror.
        // In its corner it is small, and half of the pictures look the same. Each one makes the screen put everything together again.
        odd = little && !odd;
        if (!odd && !unseen && (own == null || !draw(own, matrix, 0))) shows();
        rest = System.nanoTime();
        cost += (Math.min(rest - now, 200_000_000) - cost) / 8;
    }

    private void send(long now, long taken) throws Core.Problem {
        ByteBuffer o = ByteBuffer.wrap(Core.run("call-order"));
        boolean go = o.get() == 1, whole = o.get() == 1;
        int bits = o.getInt(), lines = o.getShort(), each = o.get(), codec = o.get();
        if (!go) {
            CallLog.out('f');
            return;
        }
        // A phone that is too hot becomes slow, and then everything stutters. A little less early on keeps it from getting there.
        if (heat >= PowerManager.THERMAL_STATUS_SEVERE) {
            lines = Math.min(lines, 540);
            each = Math.min(each, 15);
        } else if (heat >= PowerManager.THERMAL_STATUS_MODERATE || saves) {
            lines = Math.min(lines, 720);
            each = Math.min(each, 24);
        }
        slower(each);
        long gap = 1_000_000_000L / each;
        if (taken < due - 5_000_000) {
            CallLog.out('r');
            return;
        }
        due = Math.max(due, taken - gap) + gap;
        if (encoder != null && encoder.broken) {
            if (failed(encoder.codec, encoder.lines)) return;
        } else if (encoder != null && encoder.count >= 30) tried.works();
        if (encoder == null || encoder.lines != lines || encoder.codec != codec || encodesTall != tall) {
            fresh(null);
            if (!tried.may(System.nanoTime())) {
                CallLog.out('n');
                return;
            }
            long begun = System.nanoTime();
            try {
                encodesTall = tall;
                int kind = codec;
                fresh(new CallCodec.Encoder(codec, lines, tall, bits, (b, key, at) -> {
                    try {
                        Core.run("call-paint", kind, key ? 1 : 0, 0, Math.max(0, (System.nanoTime() - at) / 1000), b);
                    } catch (Core.Problem e) {
                        // The call is over.
                    }
                }));
                CallLog.tell("encoder " + codec + " " + lines + " lines, took " + (System.nanoTime() - begun) / 1_000_000 + " ms");
            } catch (java.io.IOException | RuntimeException e) {
                CallLog.out('n');
                failed(codec, lines);
                return;
            }
        } else if (whole && now - asked > 300_000_000) {
            // It takes a few pictures until it comes, and one is enough.
            encoder.whole();
            CallLog.tell("whole asked of the encoder");
            asked = now;
        }
        encoder.set(bits);
        float[] m = seen();
        encoder.begins(taken);
        boolean in = !CallFaults.now("draw") && draw(to, m, taken);
        encoder.went();
        // Its surface is gone, and no other picture would get in either.
        if (!in) encoder.broken = true;
    }

    private final CallRules.Tries tried = new CallRules.Tries();

    /** The encoder doesn't work. True if another codec or size comes in its place, so that the next picture has to ask again. */
    private boolean failed(int codec, int lines) throws Core.Problem {
        fresh(null);
        boolean other = tried.failed(System.nanoTime());
        CallLog.tell("encoder " + codec + " " + lines + " lines failed" + (other ? ", so another one comes" : ""));
        if (other) Core.run("call-cannot", codec, lines);
        return other;
    }

    /** The camera itself takes most of what a call takes, so it makes no more pictures than go out. */
    private void slower(int each) {
        if (each == rate || session == null || asks == null) return;
        rate = each;
        Range<Integer> best = null;
        for (Range<Integer> r : paces) {
            if (r.getUpper() < each || r.getUpper() > 30 || r.getLower() > 15 && r.getLower() > each) continue;
            // As few as are enough, and among those the one that gives each picture the most light in the dark.
            if (best == null || r.getUpper() < best.getUpper() || r.getUpper().equals(best.getUpper()) && Math.abs(r.getLower() - 15) < Math.abs(best.getLower() - 15)) best = r;
        }
        if (best == null || best.equals(asks.get(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE))) return;
        asks.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, best);
        CallLog.tell("camera " + best);
        try {
            session.setRepeatingRequest(asks.build(), taken(), on);
        } catch (CameraAccessException | IllegalStateException e) {
            // It is closing. The next one begins with it.
        }
    }

    /** Writes down how long the light came in, if somebody asked for that. Otherwise the camera has nothing to tell us for each picture. */
    private CameraCaptureSession.CaptureCallback taken() {
        return !CallLog.wanted(c) ? null : new CameraCaptureSession.CaptureCallback() {
            @Override public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest r, android.hardware.camera2.TotalCaptureResult x) {
                CallLog log = CallLog.now;
                Long at = x.get(android.hardware.camera2.CaptureResult.SENSOR_TIMESTAMP), open = x.get(android.hardware.camera2.CaptureResult.SENSOR_EXPOSURE_TIME),
                    each = x.get(android.hardware.camera2.CaptureResult.SENSOR_FRAME_DURATION);
                if (log != null && at != null) log.add('C', at / 1000, open == null ? 0 : open / 1000, each == null ? 0 : each / 1000);
            }
        };
    }

    private boolean encodesTall, odd;
    /** One's own picture is the small one. */
    volatile boolean little;
    /** One's own picture isn't on the screen, as in the small window, so it isn't drawn. */
    volatile boolean unseen;
    /** The person has asked Android to save power. */
    private volatile boolean saves;

    // -- nearer

    private CaptureRequest.Builder asks;
    private float near = 1;
    private volatile float least = 1, most = 1;

    float most() { return most; }

    float least() { return least; }

    /** 1 is as the camera sees it without. */
    void zoom(float to) {
        on.post(() -> {
            near = Math.max(least, Math.min(most, to));
            if (session == null || asks == null) return;
            asks.set(CaptureRequest.CONTROL_ZOOM_RATIO, near);
            try {
                session.setRepeatingRequest(asks.build(), taken(), on);
            } catch (CameraAccessException | IllegalStateException e) {
                // It is closing. The next one begins with it.
            }
        });
    }

    private void fresh(CallCodec.Encoder e) {
        if (to != null) {
            EGL14.eglMakeCurrent(display, none, none, context);
            EGL14.eglDestroySurface(display, to);
        }
        to = null;
        if (encoder != null) encoder.end();
        encoder = e;
        if (e != null) to = EGL14.eglCreateWindowSurface(display, config, e.in, new int[] {EGL14.EGL_NONE}, 0);
    }

    private boolean draw(EGLSurface s, float[] m, long time) {
        if (s == null || !EGL14.eglMakeCurrent(display, s, s, context)) return false;
        int[] w = new int[1], h = new int[1];
        EGL14.eglQuerySurface(display, s, EGL14.EGL_WIDTH, w, 0);
        EGL14.eglQuerySurface(display, s, EGL14.EGL_HEIGHT, h, 0);
        GLES20.glViewport(0, 0, w[0], h[0]);
        GLES20.glUniformMatrix4fv(at, 1, false, m, 0);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        if (time > 0) EGLExt.eglPresentationTimeANDROID(display, s, time);
        return EGL14.eglSwapBuffers(display, s);
    }
}
