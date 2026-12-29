package org.avilalabs.allodialmessages;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Keeps the app receiving when nobody looks at it, and says when something came. Nobody else is asked to wake the phone, since they would learn
 * when somebody gets a message or a call.
 *
 * The phone may sleep. A quiet connection to the server stays open, and what comes in on it wakes the phone, so a call rings right away. The server
 * also sends a few bytes now and then, before the networks in between forget the connection, and the app uses that moment to read the messages. If
 * those bytes don't come, an alarm wakes the app and it connects again.
 */
public final class Stay extends Service {
    /** What `stay` in the settings can be. */
    static final int OFF = 0, NORMAL = 1, ALWAYS = 2;
    /** What `says` can be: that something came, from whom, and what it is. */
    static final int THAT = 0, WHO = 1, ALL = 2;
    private static final int HERE = 1;
    /** Messages are read this often at most while the phone sleeps, and an app that Android hasn't exempted wakes by itself this often. */
    private static final long READS = 9 * 60_000, REST = 10 * 60_000, MINUTE = 60_000;
    private static final String NEWS = "news", QUIET = "stay";

    /** The app is in front, and tells by itself what is new. */
    static volatile boolean front;
    private static Stay runs;
    private volatile Thread watch, bell;
    /** For those who want everything right away, and for the moments in which there is something to do. */
    private PowerManager.WakeLock always, moment;
    private volatile boolean asleep;
    private volatile long read;
    private final ExecutorService work = Executors.newSingleThreadExecutor(), quick = Executors.newSingleThreadExecutor();
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            boolean off = !getSystemService(PowerManager.class).isInteractive();
            awake(off ? 45_000 : 5_000);
            quick.execute(() -> {
                sleeps(off);
                if (!off) quietly("call-check");
            });
            // What was just written still goes out before the phone sleeps.
            if (off && Stay.mode(c) != ALWAYS) work.execute(Stay.this::read);
        }
    };

    static SharedPreferences kept(Context c) { return c.getSharedPreferences("settings", MODE_PRIVATE); }

    static int mode(Context c) { return kept(c).getInt("stay", NORMAL); }

    static void set(Context c, int mode) {
        kept(c).edit().putInt("stay", mode).apply();
        c.stopService(new Intent(c, Stay.class));
        begin(c);
    }

    /** Does nothing if it runs already. */
    static void begin(Context c) {
        if (mode(c) == OFF || !kept(c).getBoolean("ready", false)) return;
        try {
            c.startForegroundService(new Intent(c, Stay.class));
        } catch (IllegalStateException e) {
            // Android doesn't allow it at this moment. It begins when the app is opened the next time.
        }
    }

    /** The network has changed, so there is something to do. */
    static void stir() {
        Stay s = runs;
        if (s != null) s.awake(15_000);
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        NotificationManager m = getSystemService(NotificationManager.class);
        NotificationChannel news = new NotificationChannel(NEWS, "Messages", NotificationManager.IMPORTANCE_HIGH),
            quiet = new NotificationChannel(QUIET, "Receiving", NotificationManager.IMPORTANCE_MIN);
        news.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        quiet.setShowBadge(false);
        quiet.setDescription("Android shows this as long as the app receives in the background. You can hide it here.");
        m.createNotificationChannel(news);
        m.createNotificationChannel(quiet);
        PowerManager p = getSystemService(PowerManager.class);
        always = p.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "messages:always");
        moment = p.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "messages:moment");
        moment.setReferenceCounted(false);
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_SCREEN_OFF);
        // The end of the time in which Android has cut the network of an app that isn't exempt.
        f.addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED);
        registerReceiver(screen, f);
        runs = this;
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        Notification n = new Notification.Builder(this, QUIET).setSmallIcon(R.drawable.i_chat).setContentTitle("Calls and messages can reach you")
            .setContentIntent(open(0)).setOngoing(true).setShowWhen(false).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(HERE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(HERE, n);
        int mode = mode(this);
        if (mode == OFF) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (mode == ALWAYS && !always.isHeld()) always.acquire();
        // This may be the alarm. The next one is set first, so whatever happens now, the app comes back.
        awake(20_000);
        Ask.alarm(this, REST, wake());
        if (watch == null) {
            watch = new Thread(this::watch, "stay");
            bell = new Thread(this::bell, "bell");
            watch.start();
        } else work.execute(() -> {
            quietly("call-check");
            if (asleep && SystemClock.elapsedRealtime() - read > READS) read();
        });
        return START_STICKY;
    }

    @Override public void onDestroy() {
        runs = null;
        unregisterReceiver(screen);
        watch = bell = null;
        quick.execute(() -> quietly("asleep", 0));
        quick.shutdown();
        work.shutdown();
        if (always.isHeld()) always.release();
        if (moment.isHeld()) moment.release();
        getSystemService(AlarmManager.class).cancel(wake());
    }

    private PendingIntent wake() {
        return PendingIntent.getForegroundService(this, 1, new Intent(this, Stay.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Keeps the processor on from now for so long, and no longer than that. */
    private void awake(long ms) { if (runs == this) moment.acquire(ms); }

    private static void quietly(Object... args) {
        try {
            Core.run(args);
        } catch (Core.Problem e) {
            // It isn't set up yet, or the server is an old one.
        }
    }

    private void sleeps(boolean is) {
        asleep = is && mode(this) != ALWAYS;
        quietly("asleep", asleep ? 1 : 0);
    }

    /** Reads all that came, and sends what waits. */
    private synchronized void read() {
        awake(45_000);
        read = SystemClock.elapsedRealtime();
        quietly("turn");
        quietly("rested", 40_000);
        // Enough to tell about it.
        awake(2_000);
    }

    /** Looks after the connection that rings. Each time the server has said something, the time for the alarm begins again. */
    private void bell() {
        long version = -1, gaps = 0;
        while (bell == Thread.currentThread()) {
            JSONObject s;
            try {
                s = Core.json("call-bell", Math.max(0, version), 600_000);
            } catch (Core.Problem e) {
                // A server without calls. The alarm goes on every few minutes, for the messages.
                SystemClock.sleep(MINUTE);
                continue;
            }
            if (s.optLong("version") == version) continue;
            version = s.optLong("version");
            awake(3_000);
            boolean hears = s.optBoolean("hears");
            // Without a network this waits longer each time, and a new network begins at once by itself.
            long next = hears ? s.optLong("due") * 1000 : Math.min(15, 1L << Math.min(4, s.optInt("tries"))) * MINUTE;
            Ask.alarm(this, Ask.exempt(this) ? next : Math.min(next, REST), wake());
            // After a time without the server, there may be a call that was missed.
            if (hears && asleep && (s.optLong("gaps") != gaps || SystemClock.elapsedRealtime() - read > READS)) read();
            if (hears) gaps = s.optLong("gaps");
        }
    }

    private void watch() {
        Map<Integer, Integer> unread = new HashMap<>();
        long version = Long.MAX_VALUE;
        try {
            Core.open(this);
        } catch (Core.Problem e) {
            stopSelf();
            return;
        }
        Thread b = bell;
        if (b != null) b.start();
        sleeps(!getSystemService(PowerManager.class).isInteractive());
        while (watch == Thread.currentThread()) {
            try {
                JSONObject s = Core.json("wait", version, 60_000);
                if (!s.optBoolean("ready")) {
                    stopSelf();
                    return;
                }
                if (s.optLong("version") == version) continue;
                version = s.optLong("version");
                tell(s, unread);
            } catch (Core.Problem e) {
                SystemClock.sleep(2000);
            }
        }
    }

    private void tell(JSONObject s, Map<Integer, Integer> unread) {
        JSONArray all = s.optJSONArray("contacts");
        boolean first = unread.isEmpty();
        unread.put(0, 0);
        NotificationManager m = getSystemService(NotificationManager.class);
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject p = all.optJSONObject(i);
            int n = p.optInt("n"), now = p.optInt("unread");
            Integer was = unread.put(n, now);
            if (now == 0) {
                if (was == null || was > 0) m.cancel(NEWS, n);
                continue;
            }
            // After a start, what nobody has looked at yet is told once more, without a sound.
            boolean more = was != null ? now > was : !first;
            if (front || p.optBoolean("muted") || p.optBoolean("mine") || !more && !first) continue;
            // A missed call that rang here has a notification of its own.
            if (p.optString("missed").equals("rang") && now == (was == null ? 0 : was) + 1) continue;
            m.notify(NEWS, n, says(p, now, !more));
        }
    }

    private Notification says(JSONObject p, int unread, boolean quiet) {
        int says = kept(this).getBoolean("lock", false) ? THAT : kept(this).getInt("says", WHO);
        int calls = Math.min(unread, p.optInt("unread_calls")), words = unread - calls;
        String much = words == 0 ? "" : words > 1 ? words + " new messages" : p.optString("missed").equals("late") ? p.optString("last") : "New message",
            rang = calls == 0 ? "" : calls == 1 ? "Missed call" : calls + " missed calls";
        much = much.isEmpty() || rang.isEmpty() ? much + rang : much + ", " + rang.toLowerCase(java.util.Locale.ROOT);
        Notification bare = build("Messages", much, p, quiet).build();
        if (says == THAT) return bare;
        return build(People.name(p), says == ALL ? p.optString("last") : much, p, quiet).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(bare).build();
    }

    private Notification.Builder build(String title, String text, JSONObject p, boolean quiet) {
        return new Notification.Builder(this, NEWS).setSmallIcon(R.drawable.i_chat).setColor(getColor(R.color.accent)).setContentTitle(title)
            .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open(p.optInt("n"))).setAutoCancel(true)
            .setCategory(Notification.CATEGORY_MESSAGE).setWhen(p.optLong("at") * 1000).setShowWhen(true).setOnlyAlertOnce(quiet);
    }

    private PendingIntent open(int n) {
        Intent i = new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).putExtra("n", n).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(this, 10 + n, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** After the phone was switched on, and after a new version of the app. */
    public static final class Begin extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            String a = i.getAction();
            if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) begin(c);
        }
    }

    // -- what can be chosen

    static String name(int mode) {
        return switch (mode) {
            case NORMAL -> "Calls right away, messages every few minutes";
            case ALWAYS -> "Everything right away";
            default -> "Only while it is open";
        };
    }

    static void choose(MainActivity on) {
        Sheet s = new Sheet(on, "Receive messages");
        Look.add(s.in, Look.text(on, "While you use the phone, everything comes right away. This is about the time when it lies there asleep. A call always "
            + "rings at once then. Messages wait for up to a quarter of an hour, and \"Everything right away\" keeps the phone from sleeping, which takes "
            + "much more of the battery.", 15, R.color.mid), 8);
        int now = mode(on);
        for (int k : new int[] {NORMAL, ALWAYS, OFF}) s.choice(name(k), k == now, () -> {
            set(on, k);
            on.fresh(on.state());
            if (k != OFF && Ask.tells(on) != null) Ask.show(on);
        });
    }

    static String says(Context c) {
        return kept(c).getBoolean("lock", false) ? "Only that something came, because of the app lock" : switch (kept(c).getInt("says", WHO)) {
            case THAT -> "Only that something came";
            case ALL -> "Who wrote, and what";
            default -> "Who wrote";
        };
    }

    static void show(MainActivity on) {
        Sheet s = new Sheet(on, "Notifications show");
        Look.add(s.in, Look.text(on, "Android keeps what a notification says for a while, and other apps can be allowed to read it.", 15, R.color.mid), 8);
        String[] all = {"Only that something came", "Who wrote", "Who wrote, and what"};
        int now = kept(on).getInt("says", WHO);
        for (int k = 0; k < 3; k++) {
            int to = k;
            s.choice(all[k], k == now, () -> {
                kept(on).edit().putInt("says", to).apply();
                on.fresh(on.state());
            });
        }
    }
}
