package org.avilalabs.allodialmessages;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * The call there is, if there is one. The program in Rust connects it. This makes the phone ring, and keeps the microphone, the camera and the
 * network going as long as it lasts.
 */
final class Calls {
    interface Seer { void call(JSONObject s); }

    static final String RING = "ring";
    private static final String TALK = "call", MISSED = "missed";
    static final int HERE = 2;
    private static final int RINGS = 3;
    static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** Commands for the call, one after the other. They take no time, but the screen doesn't wait for them. */
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    private static Context app;
    private static final ArrayList<Seer> seers = new ArrayList<>();
    /** What the program last said. It has no `state` if there is no call. */
    private static JSONObject now = new JSONObject();
    private static String id = "", state = "";
    private static CallSound sound;
    private static Ringtone tone;
    /** The phone stays awake while it rings, and while the two programs find each other before that. */
    private static PowerManager.WakeLock rings;
    /** Whom the person wants to leave a message, since they didn't answer. */
    private static int speaks;
    /** The page of the call is on the screen. */
    static boolean page;

    private Calls() { }

    /** Once, as soon as the notes are open. */
    static synchronized void begin(Context c) {
        if (app != null) return;
        app = c.getApplicationContext();
        NotificationManager m = app.getSystemService(NotificationManager.class);
        NotificationChannel ring = new NotificationChannel(RING, "Incoming calls", NotificationManager.IMPORTANCE_HIGH),
            talk = new NotificationChannel(TALK, "Calls", NotificationManager.IMPORTANCE_LOW),
            missed = new NotificationChannel(MISSED, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT);
        ring.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), attributes());
        ring.enableVibration(true);
        ring.setVibrationPattern(new long[] {0, 900, 900, 900, 900});
        ring.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        for (NotificationChannel x : new NotificationChannel[] {ring, talk, missed}) m.createNotificationChannel(x);
        rings = app.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "messages:ring");
        rings.setReferenceCounted(false);
        new Thread(Calls::watch, "calls").start();
        network();
    }

    private static AudioAttributes attributes() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    }

    private static void watch() {
        long version = -1;
        run("call-can", CallCodec.can());
        while (true) {
            try {
                JSONObject s = Core.json("call-state", Math.max(0, version), 60_000);
                long v = s.optLong("version");
                if (v == version) continue;
                version = v;
                // The packet that has woken the phone keeps it awake for a moment only.
                String is = s.optString("state");
                if (is.equals("comes") || is.equals("incoming")) rings.acquire(100_000);
                MAIN.post(() -> changed(s));
            } catch (Core.Problem e) {
                SystemClock.sleep(1000);
            }
        }
    }

    /** The call goes on over another network as soon as the phone uses it. */
    private static void network() {
        ConnectivityManager m = app.getSystemService(ConnectivityManager.class);
        m.registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
            private String was;

            @Override public void onLinkPropertiesChanged(Network n, LinkProperties p) {
                String is = n + " " + p.getInterfaceName() + " " + p.getLinkAddresses();
                if (is.equals(was)) return;
                was = is;
                Stay.stir();
                command("call-moved", place(m.getNetworkCapabilities(n), p));
            }

            @Override public void onBlockedStatusChanged(Network n, boolean blocked) {
                if (blocked) return;
                Stay.stir();
                command("call-check");
            }
        });
    }

    /** What tells one network from another, for remembering how long a connection may be quiet in it. It never leaves the phone. */
    private static String place(NetworkCapabilities c, LinkProperties p) {
        StringBuilder s = new StringBuilder();
        for (int k = 0; c != null && k < 9; k++) if (c.hasTransport(k)) s.append(k).append(' ');
        // Each mobile network gives out other addresses each time, and is always the same one otherwise.
        if (c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return s.append(p.getInterfaceName()).toString();
        s.append(p.getDomains()).append(p.getDnsServers());
        for (android.net.RouteInfo r : p.getRoutes()) if (r.isDefaultRoute()) s.append(r.getGateway());
        return s.toString();
    }

    static void command(Object... args) { WORK.execute(() -> run(args)); }

    private static void run(Object... args) {
        try {
            Core.run(args);
        } catch (Core.Problem e) {
            // The call has ended in the meantime.
        }
    }

    // -- what happens in a call

    static JSONObject now() { return now; }

    static boolean is(String what) { return state.equals(what); }

    static boolean any() { return !state.isEmpty() && !state.equals("over"); }

    static void see(Seer s) {
        seers.add(s);
        s.call(now);
    }

    static void leave(Seer s) { seers.remove(s); }

    static CallSound sound() { return sound; }

    private static void changed(JSONObject s) {
        if (s.optLong("version") < now.optLong("version")) return;
        // Somebody calls, and nothing has come from them yet. Perhaps they are gone already.
        if (s.optString("state").equals("comes")) {
            now = new JSONObject();
            id = state = "";
            return;
        }
        String before = state;
        boolean other = !s.optString("id").equals(id);
        now = s;
        id = s.optString("id");
        state = s.optString("state");
        if (other || !state.equals(before)) {
            if (!is("incoming")) quiet();
            switch (state) {
                case "incoming" -> ring(s);
                case "rings" -> sound(s).rings(true);
                case "calling" -> sound(s);
                case "talking" -> {
                    sound(s).talk();
                    CallStay.begin(app);
                }
                default -> over(s, before, other);
            }
        }
        if (sound != null) sound.set(s.optBoolean("muted"), s.optBoolean("thrifty"));
        for (Seer x : new ArrayList<>(seers)) x.call(s);
    }

    private static CallSound sound(JSONObject s) {
        if (sound == null) sound = new CallSound(app, s.optBoolean("video"));
        return sound;
    }

    private static void over(JSONObject s, String before, boolean other) {
        if (sound != null) sound.end();
        sound = null;
        // One that is only starting sees by itself that there is no call. Android ends the app if it is stopped before it has begun.
        if (CallStay.runs != null) CallStay.runs.stopSelf();
        if (!is("over")) {
            rings.release();
            return;
        }
        rings.acquire(3000);
        if (s.optBoolean("trial") && s.optString("why").equals("missed")) command("call-seen");
        if (s.optString("why").equals("missed") && !s.optBoolean("caller")) missed(s);
        // The page says for a moment how it ended, and for longer if there is something to choose.
        String of = id;
        MAIN.postDelayed(() -> { if (id.equals(of) && is("over")) command("call-seen"); }, leaves(s) ? 20_000 : 2200);
    }

    /** Nobody answered, so the caller can leave a message. */
    static boolean leaves(JSONObject s) {
        String why = s.optString("why");
        return s.optBoolean("caller") && (why.equals("missed") || why.equals("failed"));
    }

    static void speak(Activity from, JSONObject s) {
        speaks = s.optInt("n");
        from.startActivity(new Intent(from, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", speaks).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        command("call-seen");
    }

    /** Only once. The number doesn't come with the intent, since any app could start a recording with that. */
    static boolean speaks(int n) {
        boolean is = speaks == n;
        speaks = 0;
        return is;
    }

    // -- ringing

    /** Who it is, as far as a locked phone may tell. */
    static String who(JSONObject s) {
        if (s.optBoolean("trial")) return "Test call";
        boolean says = !Stay.kept(app).getBoolean("lock", false) && Stay.kept(app).getInt("says", Stay.WHO) != Stay.THAT;
        String name = s.optString("name");
        return says && !name.isEmpty() ? name : "Somebody";
    }

    @SuppressLint("NotificationPermission") private static void ring(JSONObject s) {
        String kind = s.optBoolean("video") ? "Video call" : "Voice call", who = who(s);
        PendingIntent open = page(1, ""), no = PendingIntent.getForegroundService(app, 2, new Intent(app, CallStay.class).setAction("no"), FLAGS),
            yes = page(3, "answer");
        // Somebody whose conversation is muted is shown, and that is all. They aren't told, so for them it rings.
        boolean quiet = s.optBoolean("quiet");
        Notification.Builder b = new Notification.Builder(app, quiet ? TALK : RING).setSmallIcon(R.drawable.i_call).setColor(app.getColor(R.color.accent))
            .setContentTitle(who).setContentText(kind).setContentIntent(open).setOngoing(true).setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC);
        if (!quiet) b.setFullScreenIntent(open, true);
        if (Build.VERSION.SDK_INT >= 31 && !quiet) {
            b.setStyle(Notification.CallStyle.forIncomingCall(new Person.Builder().setName(who).setImportant(true).build(), no, yes)
                .setIsVideo(s.optBoolean("video")));
        } else {
            b.addAction(new Notification.Action.Builder((Icon) null, "Decline", no).build());
            b.addAction(new Notification.Action.Builder((Icon) null, "Answer", yes).build());
        }
        Notification n = b.build();
        // It goes on until somebody does something.
        if (!quiet) n.flags |= Notification.FLAG_INSISTENT;
        NotificationManager m = app.getSystemService(NotificationManager.class);
        m.notify(RINGS, n);
        if (Stay.front && !quiet) app.startActivity(intent("").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        // Only now the caller is told that it rings. If nobody here can notice it, they aren't.
        if (Stay.front || Ask.shows(app, quiet ? TALK : RING)) command("call-rings");
        if (!m.areNotificationsEnabled() && Stay.front && !quiet) {
            tone = RingtoneManager.getRingtone(app, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
            if (tone == null) return;
            tone.setAudioAttributes(attributes());
            tone.setLooping(true);
            tone.play();
        }
    }

    private static void quiet() {
        app.getSystemService(NotificationManager.class).cancel(RINGS);
        if (tone != null) tone.stop();
        tone = null;
    }

    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    private static Intent intent(String what) { return new Intent(app, CallPage.class).setAction(what); }

    private static PendingIntent page(int no, String what) {
        return PendingIntent.getActivity(app, no, intent(what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS);
    }

    @SuppressLint("NotificationPermission") private static void missed(JSONObject s) {
        Intent i = new Intent(app, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", s.optInt("n")).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        app.getSystemService(NotificationManager.class).notify(MISSED, s.optInt("n"), new Notification.Builder(app, MISSED)
            .setSmallIcon(R.drawable.i_call).setColor(app.getColor(R.color.accent)).setContentTitle(who(s))
            .setContentText(s.optBoolean("video") ? "Missed video call" : "Missed call").setAutoCancel(true)
            .setCategory(Notification.CATEGORY_MISSED_CALL).setContentIntent(PendingIntent.getActivity(app, 100 + s.optInt("n"), i, FLAGS)).build());
    }

    // -- calling

    static void start(MainActivity on, int n, boolean video) {
        if (any()) {
            on.startActivity(new Intent(on, CallPage.class));
            return;
        }
        Runnable go = () -> on.act(() -> {
            Core.run("call-start", n, video ? 1 : 0);
            return Core.json("call-state", 0, 0);
        }, s -> {
            changed(s);
            on.startActivity(new Intent(on, CallPage.class));
        });
        on.allow(Manifest.permission.RECORD_AUDIO, video ? () -> on.allow(Manifest.permission.CAMERA, go,
            "Without the camera, make a voice call instead.") : go, "Without the microphone nobody would hear you.");
    }

    // -- as long as it lasts

    /** Keeps the call going when the app isn't in front, and shows that there is one. */
    public static final class CallStay extends Service {
        private static CallStay runs;
        private PowerManager.WakeLock awake;
        private WifiManager.WifiLock wifi;

        static void begin(Context c) {
            try {
                c.startForegroundService(new Intent(c, CallStay.class));
            } catch (IllegalStateException e) {
                // Only while the page isn't in front yet, and then the page does it.
            }
        }

        @Override public IBinder onBind(Intent i) { return null; }

        @Override public int onStartCommand(Intent i, int flags, int no) {
            String what = i == null ? null : i.getAction();
            boolean ends = "no".equals(what) || !any();
            show(this, ends);
            runs = this;
            if ("no".equals(what)) command("call-end");
            if (ends) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (awake == null) {
                awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "messages:call");
                awake.acquire(12 * 3600_000);
                // Wi-Fi otherwise sleeps between packets and hands them over in heaps.
                wifi = getSystemService(WifiManager.class).createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "messages:call");
                wifi.acquire();
            }
            return START_NOT_STICKY;
        }

        @Override public void onDestroy() {
            runs = null;
            if (awake != null && awake.isHeld()) awake.release();
            if (wifi != null && wifi.isHeld()) wifi.release();
        }

        private static void show(Service on, boolean ends) {
            PendingIntent open = Calls.page(1, ""), no = PendingIntent.getForegroundService(on, 2, new Intent(on, CallStay.class).setAction("no"), FLAGS);
            String who = who(now);
            Notification.Builder b = new Notification.Builder(on, TALK).setSmallIcon(R.drawable.i_call).setColor(on.getColor(R.color.accent))
                .setContentTitle(who).setContentText(now.optBoolean("video") ? "Video call" : "Voice call").setContentIntent(open).setOngoing(true)
                .setCategory(Notification.CATEGORY_CALL).setUsesChronometer(true)
                .setWhen(System.currentTimeMillis() - now.optLong("seconds") * 1000).setShowWhen(true);
            if (Build.VERSION.SDK_INT >= 31) {
                b.setStyle(Notification.CallStyle.forOngoingCall(new Person.Builder().setName(who).build(), no));
                b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
            } else b.addAction(new Notification.Action.Builder((Icon) null, "Hang up", no).build());
            // Android lets a service use the microphone and the camera only if it says so, and only with the permission.
            int kind = 0;
            if (Build.VERSION.SDK_INT >= 34) kind = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            if (!ends && has(on, Manifest.permission.RECORD_AUDIO)) kind = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            if (!ends && has(on, Manifest.permission.CAMERA) && page) kind |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
            try {
                on.startForeground(HERE, b.build(), kind);
            } catch (IllegalStateException | SecurityException e) {
                on.stopSelf();
            }
        }
    }

    static boolean has(Context c, String what) { return c.checkSelfPermission(what) == PackageManager.PERMISSION_GRANTED; }

    // -- what can be chosen

    static void choose(MainActivity on) {
        on.act(() -> Core.json("call-settings"), s -> {
            Sheet x = new Sheet(on, "Calls");
            if (!s.optBoolean("able")) {
                Look.add(x.in, Look.text(on, "The server you use is an older one or runs without a code, and can't connect calls.", 15, R.color.mid), 8);
                return;
            }
            boolean[] is = {s.optBoolean("relayed"), s.optBoolean("thrifty")};
            Runnable keep = () -> on.command("call-settings", is[0] ? 1 : 0, is[1] ? 1 : 0);
            android.widget.LinearLayout a = Look.card(x.in, 14);
            Toggle.line(a, R.drawable.i_server, "Always through the server", "The people you call then never see the address of your phone in the network. "
                + "Without this, only the ones you have checked can see it, and calls with them have less delay.", is[0], v -> {
                    is[0] = v;
                    keep.run();
                });
            Toggle.line(a, R.drawable.i_storage, "Use less data", "A softer picture, at most about 160 MB an hour in each direction.", is[1], v -> {
                is[1] = v;
                keep.run();
            });
            Look.line(a, R.drawable.i_bell, "Does this phone ring?", "See whether something stands in the way, and try it.",
                Look.small(on, R.drawable.i_next, R.color.dim), () -> {
                    x.close();
                    Ask.test(on);
                });
        });
    }
}
