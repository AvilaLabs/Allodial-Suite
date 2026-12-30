package org.avilalabs.allodialmessages;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What a call takes from the phone and how good it was: battery, heat, processor time, sizes and delays, every ten seconds. The last twenty calls are
 * kept in a file on this phone, without who it was. Nothing sends it anywhere.
 */
final class Gauge {
    private static final int EACH = 10_000, KEPT = 20, LONGEST = 360;
    /** Written by the camera and by the screen, and read here. */
    static volatile int sentLines, sentCodec, seenLines, seenCodec;
    /** The names of both codecs, with whether a chip does it. */
    static volatile String sentBy = "", seenBy = "";
    /** Pictures from the camera, from the encoder and on the screen. */
    static final Beat filmed = new Beat(), sent = new Beat(), seen = new Beat();

    /** Something that should come at even times: how often it came, the gaps in between, and how long the work for one took. */
    static final class Beat {
        private int count, over100, over250, longest, works;
        private long last, work;

        synchronized void beat() {
            long now = System.nanoTime();
            if (last != 0) {
                int gap = (int) ((now - last) / 1_000_000);
                longest = Math.max(longest, gap);
                if (gap > 100) over100++;
                if (gap > 250) over250++;
            }
            last = now;
            count++;
        }

        synchronized void took(long nanos) {
            work += nanos;
            works++;
        }

        /** Nothing is meant to come now, so what follows is no gap. */
        synchronized void rests() { last = 0; }

        /** Writes what there was since the last time, and begins again. */
        synchronized void row(JSONObject r, String name, long ms) throws JSONException {
            // One that lasts still is one already.
            int open = last == 0 ? 0 : (int) ((System.nanoTime() - last) / 1_000_000);
            r.put(name, Math.round(count * 10_000.0 / ms) / 10.0).put(name + "_gap", Math.max(longest, open)).put(name + "_100", over100).put(name + "_250", over250);
            if (works > 0) r.put(name + "_ms", Math.round(work / 100_000.0 / works) / 10.0);
            count = over100 = over250 = longest = works = 0;
            work = 0;
        }
    }


    private final Context on;
    private final HandlerThread thread = new HandlerThread("gauge", Process.THREAD_PRIORITY_BACKGROUND);
    private final Handler to;
    private final JSONObject call = new JSONObject();
    private final JSONArray rows = new JSONArray();
    private long time, work;
    private JSONObject before = new JSONObject();

    Gauge(Context on) {
        this.on = on;
        sentLines = seenLines = 0;
        sentBy = seenBy = "";
        for (Beat b : new Beat[] {filmed, sent, seen}) {
            b.rests();
            try {
                b.row(new JSONObject(), "", 1);
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
        thread.start();
        to = new Handler(thread.getLooper());
        to.post(() -> {
            time = SystemClock.elapsedRealtime();
            work = Process.getElapsedCpuTime();
            try {
                call.put("at", System.currentTimeMillis() / 1000).put("phone", Build.MODEL + ", Android " + Build.VERSION.RELEASE).put("app", version(on)).put("charge", charge());
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        });
        to.postDelayed(this::row, EACH);
    }

    private BatteryManager battery() { return on.getSystemService(BatteryManager.class); }

    /** What is left, in thousandths of an ampere hour. */
    private int charge() { return battery().getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER) / 1000; }

    private void row() {
        try {
            JSONObject n = Core.json("call-numbers"), r = new JSONObject();
            Intent b = on.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            long now = SystemClock.elapsedRealtime(), w = Process.getElapsedCpuTime(), ms = Math.max(1, now - time);
            filmed.row(r, "film", ms);
            sent.row(r, "out", ms);
            seen.row(r, "in", ms);
            CallSound s = Calls.sound();
            // Some phones count what goes out as less than nothing.
            r.put("ma", Math.abs(battery().getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW)) / 1000);
            if (b != null) r.put("mv", b.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0)).put("c", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0)
                .put("plug", b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
            r.put("heat", on.getSystemService(PowerManager.class).getCurrentThermalStatus()).put("screen", on.getSystemService(PowerManager.class).isInteractive())
                .put("cpu", (w - work) * 100 / ms)
                .put("out_lines", r.optDouble("out") == 0 ? 0 : sentLines).put("in_lines", r.optDouble("in") == 0 ? 0 : seenLines).put("out_codec", sentCodec).put("in_codec", seenCodec).put("out_by", sentBy).put("in_by", seenBy)
                .put("round", n.optLong("round")).put("queue", n.optLong("queue")).put("waits", n.optLong("waits")).put("rate", n.optLong("rate") / 1000).put("loss", n.optLong("loss"))
                .put("direct", n.optBoolean("direct")).put("up", (n.optLong("sent") - before.optLong("sent")) * 1000 / ms).put("down", (n.optLong("heard") - before.optLong("heard")) * 1000 / ms)
                .put("made", (n.optLong("voice_made") - before.optLong("voice_made")) * 1000 / Math.max(1, n.optLong("voice_played") - before.optLong("voice_played")))
                .put("step", n.optInt("strain")).put("step_most", n.optInt("strain_most")).put("steps", n.optInt("strain_changes"))
                .put("sound", s == null || s.way() == null ? "" : s.way().kind().name());
            rows.put(r);
            before = n;
            time = now;
            work = w;
        } catch (Core.Problem | JSONException e) {
            // It has just ended.
        }
        if (rows.length() < LONGEST) to.postDelayed(this::row, EACH);
    }

    /** `steps` are the lines about when the pictures gave way, or null. */
    void end(JSONArray steps) {
        to.removeCallbacksAndMessages(null);
        to.post(() -> {
            try {
                JSONArray all = steps != null ? steps : before.optJSONArray("steps");
                call.put("charge_after", charge()).put("rows", rows).put("steps", all);
                if (rows.length() > 0 || all != null && all.length() > 0) keep(on, call);
            } catch (JSONException | IOException e) {
                // One call less to look at.
            }
            thread.quit();
        });
    }

    private static File file(Context c) { return new File(c.getNoBackupFilesDir(), "gauge.json"); }

    static synchronized JSONArray all(Context c) {
        try {
            return new JSONArray(new String(Files.readAllBytes(file(c).toPath()), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return new JSONArray();
        }
    }

    private static synchronized void keep(Context c, JSONObject one) throws IOException {
        JSONArray old = all(c), now = new JSONArray().put(one);
        for (int i = 0; i < Math.min(old.length(), KEPT - 1); i++) now.put(old.opt(i));
        Files.write(file(c).toPath(), now.toString().getBytes(StandardCharsets.UTF_8));
    }

    static synchronized void clear(Context c) { file(c).delete(); }

    /** The middle one of all, which a single odd value doesn't change. */
    private static double middle(JSONArray rows, String what) {
        double[] v = new double[rows.length()];
        for (int i = 0; i < v.length; i++) v[i] = rows.optJSONObject(i).optDouble(what, 0);
        java.util.Arrays.sort(v);
        return v.length == 0 ? 0 : v[v.length / 2];
    }

    private static String codec(double c) { return c == CallCodec.AV1 ? "AV1" : c == CallCodec.HEVC ? "HEVC" : "H.264"; }

    private static String version(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    private static int most(JSONArray rows, String what) {
        int n = 0;
        for (int i = 0; i < rows.length(); i++) n = Math.max(n, rows.optJSONObject(i).optInt(what));
        return n;
    }

    private static int sum(JSONArray rows, String what) {
        int n = 0;
        for (int i = 0; i < rows.length(); i++) n += rows.optJSONObject(i).optInt(what);
        return n;
    }

    /** One direction of the pictures: how many, how even, and by what. */
    private static String pictures(JSONArray r, String way, String work) {
        JSONObject end = r.optJSONObject(r.length() - 1);
        // A call without pictures at the end had some before.
        double lines = middle(r, way + "_lines");
        return String.format(java.util.Locale.US, "%.1f/s, longest gap %d ms, %d over 100 ms, %d over 250 ms, %.0f lines, %s in %.1f ms by %s", middle(r, way), most(r, way + "_gap"), sum(r, way + "_100"),
            sum(r, way + "_250"), lines, work, middle(r, way + "_ms"), end.optString(way + "_by"));
    }

    /** All that matters of a call in one line, to be copied. */
    static String line(JSONObject x) {
        JSONArray r = x.optJSONArray("rows");
        if (r == null || r.length() == 0) return "";
        JSONObject end = r.optJSONObject(r.length() - 1);
        double hot = 0;
        for (int i = 0; i < r.length(); i++) hot = Math.max(hot, r.optJSONObject(i).optDouble("c", 0));
        return String.format(java.util.Locale.US, "%s, app %s, %d s | camera %.1f/s, longest gap %d ms | sent %s | shown %s | up %.0f kbit/s, down %.0f, room %.0f, round %.0f ms, loss %.1f %%, %s | voice made up %.1f %%, waits %.0f ms"
            + " | step %d, most %d, changed %d | %.1f \u00b0C, heat %.0f, processor %.0f %%", x.optString("phone"), x.optString("app"), r.length() * EACH / 1000, middle(r, "film"), most(r, "film_gap"),
            pictures(r, "out", "encoded"), pictures(r, "in", "decoded"), middle(r, "up") * 8 / 1000, middle(r, "down") * 8 / 1000, middle(r, "rate"), middle(r, "round"), middle(r, "loss") / 10,
            end.optBoolean("direct") ? "direct" : "through the server", middle(r, "made") / 10, middle(r, "waits"), end.optInt("step"), end.optInt("step_most"), end.optInt("steps"), hot, middle(r, "heat"), middle(r, "cpu"))
            + (x.optJSONArray("steps") == null || x.optJSONArray("steps").length() == 0 ? "" : " | " + join(x.optJSONArray("steps")));
    }

    private static String join(JSONArray a) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < a.length(); i++) s.append(i == 0 ? "" : "; ").append(a.optString(i));
        return s.toString();
    }

    /** One call in words, for the page and for copying. */
    static String says(JSONObject x) {
        JSONArray r = x.optJSONArray("rows");
        if (r == null || r.length() == 0) return "";
        double ma = middle(r, "ma"), mv = middle(r, "mv"), minutes = r.length() * EACH / 60_000.0;
        boolean plug = false;
        double hot = 0;
        for (int i = 0; i < r.length(); i++) {
            plug |= r.optJSONObject(i).optBoolean("plug");
            hot = Math.max(hot, r.optJSONObject(i).optDouble("c", 0));
        }
        StringBuilder s = new StringBuilder();
        s.append(String.format(java.util.Locale.US, "%.1f minutes, %s\n", minutes, x.optString("phone")));
        s.append(plug ? "It was plugged in, so the battery says nothing\n" : String.format(java.util.Locale.US, "%.0f mA, %.2f W, %d mAh in all\n", ma, ma * mv / 1e6, x.optInt("charge") - x.optInt("charge_after")));
        s.append(String.format(java.util.Locale.US, "Processor %.0f %% of one core, up to %.1f \u00b0C, heat level %.0f\n", middle(r, "cpu"), hot, middle(r, "heat")));
        if (middle(r, "out") > 0) s.append(String.format(java.util.Locale.US, "Sent %s, %s\n", codec(middle(r, "out_codec")), pictures(r, "out", "encoded")));
        if (middle(r, "in") > 0) s.append(String.format(java.util.Locale.US, "Seen %s, %s\n", codec(middle(r, "in_codec")), pictures(r, "in", "decoded")));
        JSONObject end = r.optJSONObject(r.length() - 1);
        int steps = end.optInt("steps");
        s.append(steps == 0 ? "The picture never gave way to the voice\n" : "The picture gave way to the voice, up to step " + end.optInt("step_most") + " of 5. The step changed "
            + (steps == 1 ? "once" : steps + " times") + " and was " + end.optInt("step") + " at the end\n");
        s.append(String.format(java.util.Locale.US, "Round trip %.0f ms, voice waits %.0f ms, queue %.0f ms, %.1f %% lost, %.1f %% of the voice made up, room for %.0f kbit/s, %s, %s", middle(r, "round"),
            middle(r, "waits"), middle(r, "queue"), middle(r, "loss") / 10, middle(r, "made") / 10, middle(r, "rate"), r.optJSONObject(r.length() - 1).optBoolean("direct") ? "direct" : "through the server",
            r.optJSONObject(r.length() - 1).optString("sound").toLowerCase(java.util.Locale.ROOT)));
        JSONArray all = x.optJSONArray("steps");
        for (int i = 0; all != null && i < all.length(); i++) s.append('\n').append(all.optString(i));
        return s.toString();
    }

    /** What the cameras of this phone could do by themselves. */
    private static String cameras(Context c) {
        StringBuilder s = new StringBuilder();
        CameraManager m = c.getSystemService(CameraManager.class);
        try {
            for (String id : m.getCameraIdList()) {
                CameraCharacteristics x = m.getCameraCharacteristics(id);
                Integer side = x.get(CameraCharacteristics.LENS_FACING);
                boolean soft = false;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.hardware.camera2.params.Capability[] can = x.get(CameraCharacteristics.CONTROL_AVAILABLE_EXTENDED_SCENE_MODE_CAPABILITIES);
                    if (can != null) for (var k : can) soft |= k.getMode() == CameraCharacteristics.CONTROL_EXTENDED_SCENE_MODE_BOKEH_CONTINUOUS;
                }
                int[] f = x.get(CameraCharacteristics.STATISTICS_INFO_AVAILABLE_FACE_DETECT_MODES);
                int most = 0;
                if (f != null) for (int k : f) most = Math.max(most, k);
                s.append(s.length() == 0 ? "" : "\n").append(side != null && side == CameraCharacteristics.LENS_FACING_FRONT ? "Front camera" : "Back camera").append(": ")
                    .append(soft ? "soft background, " : "no soft background, ").append(most == 2 ? "finds faces with eyes and mouth" : most == 1 ? "finds faces" : "doesn't find faces");
            }
        } catch (CameraAccessException | IllegalArgumentException e) {
            return "The cameras don't say what they can do.";
        }
        return s.toString();
    }

    /** Behind five taps on the line about the version. */
    static final class Show extends Page {
        Show(MainActivity on) { super(on); }

        @Override android.view.View make() {
            android.widget.LinearLayout c = plain("What calls take");
            say(c, "The last twenty calls, without who it was. This stays on this phone.", 8);
            JSONArray all = all(on);
            if (all.length() == 0) say(c, "There are none yet. A call has to last at least ten seconds.", 14);
            else {
                android.widget.LinearLayout r = Look.row(on);
                r.addView(Look.pill(on, Look.SOFT, "Copy", () -> {
                    on.getSystemService(android.content.ClipboardManager.class).setPrimaryClip(android.content.ClipData.newPlainText("calls", all.toString()));
                    on.tell("Copied, with every ten seconds of each call.");
                }));
                r.addView(Look.pill(on, Look.PLAIN, "Delete", () -> {
                    clear(on);
                    on.back();
                }));
                Look.add(c, r, 14);
            }
            boolean logs = CallLog.wanted(on);
            say(c, logs ? "The next calls write down what happens to each picture, without who it is or what is seen. The last ten files are kept. A cable reaches them, and so does every app that may "
                + "read all files. Press volume down during a call when the picture stands still." : "For a test, a call can write down what happens to each picture.", 14);
            android.widget.LinearLayout w = Look.row(on);
            w.addView(Look.pill(on, logs ? Look.SOFT : Look.PLAIN, logs ? "Stop writing it down" : "Write it down", () -> {
                CallLog.want(on, !logs);
                on.back();
            }));
            Look.add(c, w, 8);
            say(c, cameras(on), 14);
            for (int i = 0; i < all.length(); i++) {
                JSONObject x = all.optJSONObject(i);
                Look.heading(c, Talk.when(on, x.optLong("at")), 20);
                android.widget.TextView t = Look.text(on, says(x), 15, R.color.ink);
                int p = Look.dp(on, 16);
                t.setPadding(p, p, p, p);
                t.setTextIsSelectable(true);
                Look.card(c, 0).addView(t);
                android.widget.LinearLayout r = Look.row(on);
                r.addView(Look.pill(on, Look.SOFT, "Copy as one line", () -> {
                    on.getSystemService(android.content.ClipboardManager.class).setPrimaryClip(android.content.ClipData.newPlainText("call", line(x)));
                    on.tell("Copied.");
                }));
                Look.add(c, r, 8);
            }
            return Look.scroll(c);
        }
    }
}
