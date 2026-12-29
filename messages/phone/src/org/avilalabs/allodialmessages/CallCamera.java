package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.Context;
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
    private long last, sent, asked;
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

    boolean isFront() { return front; }

    /** Tells the other side how to turn the picture. Seen from the camera in front, the phone turns the other way. */
    private void tell() { Calls.command("call-picture", 1, front ? (4 - held) % 4 : held); }

    void flip() {
        front = !front;
        tell();
        on.post(() -> {
            close();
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

    void end() {
        if (over) return;
        over = true;
        turns.disable();
        c.getSystemService(PowerManager.class).removeThermalStatusListener(warm);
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
        Range<Integer> pace = pace(k.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES));
        all.openCamera(best, new CameraDevice.StateCallback() {
            @Override public void onOpened(CameraDevice d) {
                if (over) {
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
    private static Range<Integer> pace(Range<Integer>[] all) {
        Range<Integer> best = null;
        for (Range<Integer> r : all == null ? List.<Range<Integer>>of() : List.of(all)) {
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
        // It would hold pictures back to look ahead.
        b.set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE, CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_OFF);
        d.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR, List.of(new OutputConfiguration(s)), on::post,
            new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession x) {
                    if (camera != d) return;
                    session = x;
                    try {
                        x.setRepeatingRequest(b.build(), null, on);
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
        long now = System.nanoTime();
        // The voice comes first. A phone that is too slow for all pictures leaves some out, so that at least a third of the time is left for the rest.
        if (now - rest < (CallSound.isLate() ? 90_000_000 : cost / 2)) return;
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
        if (own == null || !draw(own, matrix, 0)) shows();
        rest = System.nanoTime();
        cost += (Math.min(rest - now, 200_000_000) - cost) / 8;
    }

    private void send(long now, long taken) throws Core.Problem {
        ByteBuffer o = ByteBuffer.wrap(Core.run("call-order"));
        boolean go = o.get() == 1, whole = o.get() == 1;
        int bits = o.getInt(), lines = o.getShort(), each = o.get(), codec = o.get();
        if (!go) return;
        // A phone that is too hot becomes slow, and then everything stutters.
        if (heat >= PowerManager.THERMAL_STATUS_SEVERE) {
            lines = Math.min(lines, 540);
            each = Math.min(each, 20);
        }
        if (taken - sent < 1_000_000_000L / each - 12_000_000) return;
        if (encoder == null || encoder.broken || encoder.lines != lines || encoder.codec != codec || encodesTall != tall) {
            fresh(null);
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
            } catch (java.io.IOException e) {
                sent = taken + 500_000_000;
                return;
            }
        } else if (whole && now - asked > 300_000_000) {
            // It takes a few pictures until it comes, and one is enough.
            encoder.whole();
            asked = now;
        }
        encoder.set(bits);
        float[] m = matrix;
        if (frontNow) {
            // The others see it as it is, with words the right way round.
            float[] flips = new float[16];
            Matrix.setIdentityM(flips, 0);
            Matrix.translateM(flips, 0, 1, 0, 0);
            Matrix.scaleM(flips, 0, -1, 1, 1);
            Matrix.multiplyMM(turned, 0, matrix, 0, flips, 0);
            m = turned;
        }
        draw(to, m, taken);
        sent = taken;
    }

    private boolean encodesTall;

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
