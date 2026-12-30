package org.avilalabs.allodialmessages;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/**
 * What happens to each picture of a call, one line each, for finding out why one stood still. It is off until somebody turns it on in the page with
 * what calls take, and then writes a file for each call into the app's folder on the shared storage, where a cable reaches it. There are times,
 * sizes and numbers in it, and nothing about who it is or what is seen. Times are in microseconds of the phone's clock.
 *
 * <ul>
 * <li>K the present time, right before what the core has written since the last time. That begins with `k` and its own clock
 * <li>C taken, exposure, frame duration, as the camera says it, on the clock that runs in sleep too. O and both clocks, for laying them side by side
 * <li>c taken by the camera's clock, reached us
 * <li>o when, and why a picture was left out: r too early for the rate, d drawing took long, v the voice is late, f none is wanted or the line is full, n no encoder
 * <li>e taken, into the encoder, out, bytes, whole, lines, how coarse it is on average or -1 if the encoder doesn't say it
 * <li>d number, into the decoder, out, when it should be seen or 0 if it shouldn't
 * <li>v number, when the view had it, which is a little before it is seen
 * <li>T once a second: refresh rate, longest wait of the screen's thread in ms, heat, forecast of the heat, mA, mV, temperature, processor time in ms, strength of the network's signal in dBm or 0, what Android takes its room to be
 *     in kbit/s up and down, and the core's numbers
 * <li>! when, and what happened. `froze` is a press on volume down
 * </ul>
 */
final class CallLog {
    private static final int KEPT = 10, MOST = 40 << 20;
    static volatile CallLog now;

    private final Context c;
    private final HandlerThread thread = new HandlerThread("call log", Process.THREAD_PRIORITY_BACKGROUND);
    private final Handler on;
    private final PowerManager power;
    private final OutputStream out;
    private StringBuilder text = new StringBuilder();
    private final Map<Long, Long> numbers = new HashMap<>();
    private final ArrayDeque<Long> seen = new ArrayDeque<>();
    private int over100, over250, written, turns, even, meant;
    private org.json.JSONObject core = new org.json.JSONObject();
    private float forecast = Float.NaN;
    private long slowest;
    private volatile boolean over;

    static boolean wanted(Context c) { return c.getSharedPreferences("calls", 0).getBoolean("log", false); }

    static void want(Context c, boolean is) { c.getSharedPreferences("calls", 0).edit().putBoolean("log", is).apply(); }

    static File folder(Context c) { return c.getExternalFilesDir(null); }

    static void begin(Context c) {
        if (now != null || !wanted(c)) return;
        try {
            now = new CallLog(c);
        } catch (IOException e) {
            // There is no room for it. The call matters more.
        }
    }

    static void finish() {
        CallLog l = now;
        now = null;
        if (l != null) l.end();
    }

    private CallLog(Context c) throws IOException {
        this.c = c;
        File to = folder(c);
        if (to == null) throw new IOException();
        File[] old = to.listFiles((d, n) -> n.startsWith("call-"));
        if (old != null && old.length >= KEPT) {
            Arrays.sort(old);
            for (int i = 0; i <= old.length - KEPT; i++) old[i].delete();
        }
        out = new FileOutputStream(new File(to, "call-" + System.currentTimeMillis() / 1000 + ".txt"));
        power = c.getSystemService(PowerManager.class);
        event(Build.MODEL + ", Android " + Build.VERSION.RELEASE);
        thread.start();
        on = new Handler(thread.getLooper());
        on.post(this::turn);
        Calls.MAIN.post(this::asks);
    }

    static long us() { return System.nanoTime() / 1000; }

    synchronized void add(char what, long... all) {
        text.append(what);
        for (long n : all) text.append(' ').append(n);
        text.append('\n');
    }

    synchronized void event(String what) { text.append("! ").append(us()).append(' ').append(what).append('\n'); }

    static void tell(String what) {
        CallLog l = now;
        if (l != null) l.event(what);
    }

    /** A picture from the camera was left out. */
    static void out(char why) {
        CallLog l = now;
        if (l == null) return;
        synchronized (l) {
            l.text.append("o ").append(us()).append(' ').append(why).append('\n');
        }
    }

    /** The decoder is done with one, and it goes to the screen under this name. */
    synchronized void decoded(long number, long in, long out, long due, long name) {
        add('d', number, in / 1000, out / 1000, due / 1000);
        if (numbers.size() > 200) numbers.clear();
        if (due > 0) numbers.put(name, number);
    }

    synchronized void seen(long name) {
        long at = us();
        Long n = numbers.remove(name);
        add('v', n == null ? -1 : n, at);
        if (n != null) {
            meant++;
            if (Math.abs(at - name / 1000) <= 5000) even++;
        }
        Long last = seen.peekLast();
        if (last != null) {
            if (at - last > 100_000) over100++;
            if (at - last > 250_000) over250++;
        }
        seen.add(at);
        while (seen.peek() < at - 10_000_000) seen.poll();
    }

    /** Nothing is meant to come. */
    synchronized void rests() { seen.clear(); }

    /** For somebody who holds the phone at arm's length. */
    synchronized String large() {
        long at = us(), gap = 0, last = 0;
        int n = 0;
        for (long t : seen) {
            if (last != 0) gap = Math.max(gap, t - last);
            last = t;
            if (t > at - 1_000_000) n++;
        }
        if (last != 0) gap = Math.max(gap, at - last);
        return n + " a second\nlongest gap " + gap / 1000 + " ms\nover 100: " + over100 + "\nover 250: " + over250
            + "\nwithin 5 ms: " + (meant == 0 ? 0 : 100 * even / meant) + " %\nnetwork: " + core.optLong("round") + " ms, " + core.optLong("loss") / 10.0 + " % lost" + (Float.isNaN(forecast) ? "" : String.format(java.util.Locale.US, "\nheat %.2f", forecast));
    }

    /** How long the screen's thread needs until it comes to something. */
    private void asks() {
        if (over) return;
        long at = SystemClock.uptimeMillis();
        Calls.MAIN.postAtTime(() -> {
            long late = SystemClock.uptimeMillis() - at - 100;
            synchronized (this) {
                slowest = Math.max(slowest, late);
            }
            asks();
        }, at + 100);
    }

    private void turn() {
        if (over) return;
        line();
        on.postDelayed(this::turn, 1000);
    }

    private void line() {
        String said = "", all = "{}";
        org.json.JSONObject numbers = null;
        long k = us();
        try {
            said = new String(Core.run("call-log", 1), StandardCharsets.UTF_8);
            numbers = Core.json("call-numbers");
            all = numbers.toString();
        } catch (Core.Problem e) {
            // It has just ended.
        }
        if (turns++ % 10 == 0) forecast = power.getThermalHeadroom(10);
        BatteryManager b = c.getSystemService(BatteryManager.class);
        Intent i = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        float hertz = c.getSystemService(android.hardware.display.DisplayManager.class).getDisplay(android.view.Display.DEFAULT_DISPLAY).getRefreshRate();
        android.net.ConnectivityManager m = c.getSystemService(android.net.ConnectivityManager.class);
        android.net.NetworkCapabilities net = m.getNetworkCapabilities(m.getActiveNetwork());
        int strong = net == null ? 0 : net.getSignalStrength();
        if (strong == android.net.NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED) strong = 0;
        String s;
        synchronized (this) {
            if (numbers != null) core = numbers;
            text.append("K ").append(k).append('\n').append(said).append("O ").append(us()).append(' ').append(SystemClock.elapsedRealtimeNanos() / 1000).append('\n');
            text.append("T ").append(hertz).append(' ').append(slowest).append(' ').append(power.getCurrentThermalStatus()).append(' ').append(forecast).append(' ')
                .append(b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW) / 1000).append(' ').append(i == null ? 0 : i.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0)).append(' ')
                .append(i == null ? 0 : i.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0).append(' ').append(Process.getElapsedCpuTime()).append(' ').append(strong).append(' ')
                .append(net == null ? 0 : net.getLinkUpstreamBandwidthKbps()).append(' ').append(net == null ? 0 : net.getLinkDownstreamBandwidthKbps()).append(' ').append(all).append('\n');
            slowest = 0;
            s = text.toString();
            text = new StringBuilder();
        }
        byte[] w = s.getBytes(StandardCharsets.UTF_8);
        if (written + w.length > MOST) return;
        try {
            out.write(w);
            written += w.length;
        } catch (IOException e) {
            written = MOST;
        }
    }

    private void end() {
        on.post(() -> {
            over = true;
            line();
            try {
                out.close();
            } catch (IOException e) {
                // What was written stays.
            }
            thread.quit();
        });
    }
}
