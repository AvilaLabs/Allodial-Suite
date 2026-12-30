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
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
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
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.nio.ByteBuffer;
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

    /** How many small things of the call had come when they were fetched the last time. */
    private static String fetched = "";

    static final String RING = "ring";
    private static final String TALK = "call", MISSED = "missed";
    /** For somebody who calls during a call. It is shown at the top of the screen, and the sound is a knock in the ear. */
    private static final String SECOND = "second";
    static final int HERE = 2;
    private static final int RINGS = 3, BESIDE = 4;
    static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** Commands for the call, one after the other. They take no time, but the screen doesn't wait for them. */
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    private static Context app;
    private static final ArrayList<Seer> seers = new ArrayList<>();
    /** What the program last said. It has no `state` if there is no call. */
    private static JSONObject now = new JSONObject();
    private static String id = "", state = "", side = "";
    /** The ringtone was silenced, and the call is still shown. */
    private static boolean hushed;
    private static BroadcastReceiver dark;
    private static CallSound sound;
    private static Gauge gauge;
    private static Ringtone tone;
    /** The phone stays awake while it rings, and while the two programs find each other before that. */
    private static PowerManager.WakeLock rings;
    /** Whom the person wants to leave a message, since they didn't answer. */
    private static int speaks;
    /** The page of the call is on the screen. */
    static boolean page;
    /** The page that shows the call, for the buttons outside of it. */
    static CallPage shows;

    private Calls() { }

    /** Once, as soon as the notes are open. */
    static synchronized void begin(Context c) {
        if (app != null) return;
        app = c.getApplicationContext();
        NotificationManager m = app.getSystemService(NotificationManager.class);
        NotificationChannel ring = new NotificationChannel(RING, "Incoming calls", NotificationManager.IMPORTANCE_HIGH),
            talk = new NotificationChannel(TALK, "Calls", NotificationManager.IMPORTANCE_LOW),
            missed = new NotificationChannel(MISSED, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT),
            second = new NotificationChannel(SECOND, "A second call during a call", NotificationManager.IMPORTANCE_HIGH);
        second.setSound(null, null);
        second.setVibrationPattern(new long[] {0, 200});
        second.enableVibration(true);
        ring.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), attributes());
        ring.enableVibration(true);
        ring.setVibrationPattern(new long[] {0, 900, 900, 900, 900});
        ring.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        for (NotificationChannel x : new NotificationChannel[] {ring, talk, missed, second}) m.createNotificationChannel(x);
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
                CallLog.tell("network");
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

    /** Something small to do together, for the other one. `then` learns whether it went. */
    static void small(int what, byte[] b, java.util.function.Consumer<Boolean> then) {
        WORK.execute(() -> {
            boolean sent = false;
            try {
                sent = Core.json("call-small", what, b).optBoolean("sent");
            } catch (Core.Problem e) {
                // The call has ended in the meantime.
            }
            boolean is = sent;
            MAIN.post(() -> then.accept(is));
        });
    }

    interface Question<T> { T ask() throws Core.Problem; }

    /** Something that the engine knows, asked beside the screen. `not` runs if there is no call anymore. */
    static <T> void ask(Question<T> what, java.util.function.Consumer<T> then, Runnable not) {
        WORK.execute(() -> {
            try {
                T got = what.ask();
                MAIN.post(() -> then.accept(got));
            } catch (Core.Problem e) {
                MAIN.post(not);
            }
        });
    }

    /** Everything small that has come, for whoever shows it. Without the page it is gone. */
    private static void smalls() {
        try {
            ByteBuffer in = ByteBuffer.wrap(Core.run("call-smalls"));
            while (in.remaining() >= 3) {
                int what = in.get(), size = in.getShort() & 0xffff;
                byte[] b = new byte[Math.min(size, in.remaining())];
                in.get(b);
                MAIN.post(() -> { if (shows != null) shows.small(what, b); });
            }
        } catch (Core.Problem e) {
            // The call has ended in the meantime.
        }
    }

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

    /** The page became the small window, or has gone. */
    static void moves() { for (Seer x : new ArrayList<>(seers)) if (x != shows) x.call(now); }

    static CallSound sound() { return sound; }

    private static void changed(JSONObject s) {
        if (s.optLong("version") < now.optLong("version")) return;
        // Somebody calls, and nothing has come from them yet. Perhaps they are gone already.
        if (s.optString("state").equals("comes")) {
            // It takes the place of one that still rang. Nothing of that may stay, and least of all that somebody has silenced it.
            if (is("incoming")) quiet();
            now = new JSONObject();
            id = state = side = "";
            return;
        }
        String before = state;
        boolean other = !s.optString("id").equals(id);
        now = s;
        id = s.optString("id");
        state = s.optString("state");
        if (other || !state.equals(before)) {
            if (other || !is("incoming")) quiet();
            switch (state) {
                case "incoming" -> {
                    // One that waited behind the last call. For Android it begins only now.
                    if (sound != null) sound.end("talked", false);
                    sound = null;
                    ring(s);
                    // So that the button of a headset answers. A muted contact is only shown.
                    if (Phone.able() && !s.optBoolean("trial") && !s.optBoolean("quiet")) sound(s);
                }
                case "rings" -> sound(s).rings(true);
                case "calling" -> sound(s);
                case "talking" -> {
                    sound(s).talk();
                    CallStay.begin(app);
                    if (gauge == null) gauge = new Gauge(app);
                    CallLog.begin(app);
                    // Nobody films for a page that isn't there.
                    if (!page) command("call-sees", 0);
                }
                default -> over(s, before, other);
            }
        }
        if (sound != null && !is("incoming")) {
            boolean held = s.optBoolean("held");
            sound.set(s.optBoolean("muted"), s.optBoolean("muted") || held || s.optBoolean("their_held"), s.optBoolean("thrifty"));
            sound.hold(held);
        }
        beside(s);
        String came = id + " " + s.optInt("small");
        if (s.optInt("small") > 0 && !came.equals(fetched)) {
            fetched = came;
            WORK.execute(Calls::smalls);
        }
        if (CallStay.runs != null && is("talking")) CallStay.runs.shows();
        for (Seer x : new ArrayList<>(seers)) x.call(s);
    }

    private static CallSound sound(JSONObject s) {
        if (sound == null) {
            sound = new CallSound(app, is("incoming"), who(s), s.optBoolean("video"));
            sound.changed = Calls::moved;
        }
        return sound;
    }

    /** The sound comes out somewhere else now. */
    private static void moved() {
        if (shows != null) shows.paint();
        if (CallStay.runs != null && is("talking")) CallStay.runs.shows();
    }

    /** Somebody has pressed the button of a headset, or answers on the watch or in the car. */
    static void answered() {
        if (!is("incoming")) return;
        if (has(app, Manifest.permission.RECORD_AUDIO)) command("call-answer");
        try {
            app.startActivity(intent(has(app, Manifest.permission.RECORD_AUDIO) ? "" : "answer").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            // The call goes on without its page, and the notification leads there.
        }
    }

    /** Somebody calls during this call. */
    private static void beside(JSONObject s) {
        JSONObject x = s.optJSONObject("side");
        String is = x != null && x.optString("state").equals("incoming") && !is("over") ? x.optString("id") : "";
        if (is.equals(side)) return;
        side = is;
        NotificationManager m = app.getSystemService(NotificationManager.class);
        if (is.isEmpty()) {
            m.cancel(BESIDE);
            return;
        }
        boolean quiet = x.optBoolean("quiet");
        String who = who(x);
        PendingIntent yes = page(5, "swap"), no = stay(6, "side-no");
        Notification.Builder b = new Notification.Builder(app, quiet ? TALK : SECOND).setSmallIcon(R.drawable.i_call).setColor(app.getColor(R.color.accent))
            .setContentTitle(who).setContentText(x.optBoolean("video") ? "Video call" : "Voice call").setContentIntent(page(1, "")).setOngoing(true)
            .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PUBLIC);
        b.addAction(new Notification.Action.Builder((Icon) null, "Decline", no).build());
        b.addAction(new Notification.Action.Builder((Icon) null, "Hold and answer", yes).build());
        if (!page || quiet) post(m, BESIDE, b.build());
        if (page || Ask.shows(app, quiet ? TALK : SECOND)) command("call-rings");
        if (sound != null && !quiet) sound.knocks();
    }

    @SuppressLint("NotificationPermission") private static void post(NotificationManager m, int no, Notification n) { m.notify(no, n); }

    private static void over(JSONObject s, String before, boolean other) {
        if (gauge != null) gauge.end(s.optJSONArray("steps"));
        gauge = null;
        CallLog.finish();
        String why = s.optString("why");
        boolean goes = is("over") && s.has("side");
        if (sound != null && !(goes && sound.stays())) {
            sound.end(why, s.optBoolean("caller"));
            sound = null;
        }
        if (goes) {
            // The other call goes on in its place.
            rings.acquire(3000);
            String of = id;
            MAIN.postDelayed(() -> { if (id.equals(of) && is("over")) command("call-seen"); }, 900);
            return;
        }
        // One that is only starting sees by itself that there is no call. Android ends the app if it is stopped before it has begun.
        if (CallStay.runs != null) CallStay.runs.stopSelf();
        if (!is("over")) {
            rings.release();
            return;
        }
        rings.acquire(3000);
        if (s.optBoolean("trial") && why.equals("missed")) command("call-seen");
        if (why.equals("missed") && !s.optBoolean("caller")) missed(s);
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

    /** The first name, for a sentence. */
    static String short_(JSONObject s) {
        String name = s.optString("name").trim();
        int k = name.indexOf(' ');
        return name.isEmpty() ? "The other person" : k > 0 ? name.substring(0, k) : name;
    }

    @SuppressLint("NotificationPermission") private static void ring(JSONObject s) {
        String kind = s.optBoolean("video") ? "Video call" : "Voice call", who = who(s);
        PendingIntent open = page(1, ""), no = stay(2, "no"), yes = page(3, "answer");
        // Somebody whose conversation is muted is shown, and that is all. They aren't told, so for them it rings.
        boolean quiet = s.optBoolean("quiet") || hushed;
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
        if (hushed) return;
        if (dark == null) {
            // The power button silences it, as with any other call.
            dark = new BroadcastReceiver() {
                @Override public void onReceive(Context c, Intent i) { hush(); }
            };
            app.registerReceiver(dark, new IntentFilter(Intent.ACTION_SCREEN_OFF));
        }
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

    /** The ringtone goes silent, and the call can still be answered. The caller isn't told. */
    static void hush() {
        if (!is("incoming") || hushed) return;
        hushed = true;
        if (tone != null) tone.stop();
        tone = null;
        ring(now);
    }

    private static void quiet() {
        hushed = false;
        if (dark != null) app.unregisterReceiver(dark);
        dark = null;
        app.getSystemService(NotificationManager.class).cancel(RINGS);
        if (tone != null) tone.stop();
        tone = null;
    }

    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    private static Intent intent(String what) { return new Intent(app, CallPage.class).setAction(what); }

    /** For the buttons of a notification and of the small window. */
    static PendingIntent stay(int no, String what) {
        return PendingIntent.getForegroundService(app, no, new Intent(app, CallStay.class).setAction(what), FLAGS);
    }

    private static PendingIntent page(int no, String what) {
        return PendingIntent.getActivity(app, no, intent(what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS);
    }

    @SuppressLint("NotificationPermission") private static void missed(JSONObject s) {
        Intent i = new Intent(app, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", s.optInt("n")).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int n = s.optInt("n");
        boolean video = s.optBoolean("video");
        PendingIntent open = PendingIntent.getActivity(app, 100 + n, i, FLAGS), back = PendingIntent.getActivity(app, 100 + n,
            intent("back").setData(Uri.parse("n:" + n)).putExtra("n", n).putExtra("video", video).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS);
        Notification.Action.Builder again = new Notification.Action.Builder((Icon) null, "Call back", back);
        // Nobody else calls from a locked phone.
        if (Build.VERSION.SDK_INT >= 31) again.setAuthenticationRequired(true);
        app.getSystemService(NotificationManager.class).notify(MISSED, n, new Notification.Builder(app, MISSED)
            .setSmallIcon(R.drawable.i_call).setColor(app.getColor(R.color.accent)).setContentTitle(who(s))
            .setContentText(video ? "Missed video call" : "Missed call").setGroup("missed").setAutoCancel(true).setCategory(Notification.CATEGORY_MISSED_CALL)
            .setContentIntent(open).addAction(again.build()).addAction(new Notification.Action.Builder((Icon) null, "Message", open).build()).build());
    }

    // -- calling

    static void start(MainActivity on, int n, boolean video) {
        if (any()) {
            JSONObject p = org.avilalabs.allodialmessages.Person.find(on.state(), n);
            if (now.optInt("n") == n || !is("talking") || now.has("side") || p == null) on.startActivity(new Intent(on, CallPage.class));
            else {
                Sheet s = new Sheet(on, "Call " + People.name(p) + "?");
                Look.add(s.in, Look.text(on, now.optString("name") + " waits in the meantime, and hears nothing.", 15, R.color.mid), 8);
                Look.add(s.in, Look.pill(on, Look.FULL, "Hold and call", () -> {
                    s.close();
                    begin(on, n, video);
                }), 18);
            }
            return;
        }
        begin(on, n, video);
    }

    /** From the notification of a missed call. False if the app has to be opened first. */
    static boolean back(Activity from, int n, boolean video) {
        if (app == null || any() || !has(from, Manifest.permission.RECORD_AUDIO)) return false;
        app.getSystemService(NotificationManager.class).cancel(MISSED, n);
        try {
            Core.run("call-start", n, video && has(from, Manifest.permission.CAMERA) ? 1 : 0);
            changed(Core.json("call-state", 0, 0));
            return true;
        } catch (Core.Problem e) {
            return false;
        }
    }

    private static void begin(MainActivity on, int n, boolean video) {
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
            if ("side-no".equals(what)) command("call-side-end");
            if ("mute".equals(what)) command("call-mute", now.optBoolean("muted") ? 0 : 1);
            if ("speaker".equals(what) && sound != null) sound.loud();
            if ("camera".equals(what) && shows != null) shows.pictures();
            if ("flip".equals(what) && shows != null) shows.flips();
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

        private String said = "";

        /** The notification after something has changed. */
        void shows() {
            String is = who(now) + now.optBoolean("video") + now.optBoolean("muted") + now.optBoolean("held") + now.optBoolean("their_held") + films() + loud();
            if (is.equals(said)) return;
            said = is;
            post(getSystemService(NotificationManager.class), HERE, note(this).build());
        }

        private static boolean films() { return shows != null && page && shows.films(); }

        private static boolean loud() { return sound != null && sound.way() != null && sound.way().kind() == Route.Kind.SPEAKER; }

        private static Notification.Action action(String words, int no, String what) {
            return new Notification.Action.Builder((Icon) null, words, stay(no, what)).build();
        }

        private static Notification.Builder note(Service on) {
            PendingIntent open = Calls.page(1, ""), no = stay(2, "no");
            String who = who(now);
            boolean waits = now.optBoolean("held") || now.optBoolean("their_held");
            Notification.Builder b = new Notification.Builder(on, TALK).setSmallIcon(R.drawable.i_call).setColor(on.getColor(R.color.accent))
                .setContentTitle(who).setContentText(waits ? "On hold" : now.optBoolean("video") ? "Video call" : "Voice call").setContentIntent(open)
                .setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_CALL).setUsesChronometer(true)
                .setWhen(System.currentTimeMillis() - now.optLong("seconds") * 1000).setShowWhen(true);
            if (Build.VERSION.SDK_INT >= 31) {
                b.setStyle(Notification.CallStyle.forOngoingCall(new Person.Builder().setName(who).build(), no));
                b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
            } else b.addAction(new Notification.Action.Builder((Icon) null, "Hang up", no).build());
            // Android has room for two besides hanging up.
            if (!is("talking")) return b;
            b.addAction(action(now.optBoolean("muted") ? "Unmute" : "Mute", 7, "mute"));
            if (films()) b.addAction(action("Camera off", 8, "camera"));
            else b.addAction(action(loud() ? "Speaker off" : "Speaker", 9, "speaker"));
            return b;
        }

        private static void show(Service on, boolean ends) {
            Notification.Builder b = note(on);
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
