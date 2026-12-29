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
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Keeps the app receiving when nobody looks at it, and says when something came. Nobody else is asked to wake the phone, since they would learn
 * when somebody gets a message. While the phone sleeps it looks every few minutes, or all the time for those who want that.
 */
public final class Stay extends Service {
    /** What `stay` in the settings can be. */
    static final int OFF = 0, NOW_AND_THEN = 1, ALWAYS = 2;
    /** What `says` can be: that something came, from whom, and what it is. */
    static final int THAT = 0, WHO = 1, ALL = 2;
    private static final int HERE = 1;
    private static final long REST = 10 * 60_000;
    private static final String NEWS = "news", QUIET = "stay";

    /** The app is in front, and tells by itself what is new. */
    static volatile boolean front;
    private volatile Thread watch;
    private PowerManager.WakeLock always, moment;

    static SharedPreferences kept(Context c) { return c.getSharedPreferences("settings", MODE_PRIVATE); }

    static int mode(Context c) { return kept(c).getInt("stay", OFF); }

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
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        Notification n = new Notification.Builder(this, QUIET).setSmallIcon(R.drawable.i_chat).setContentTitle("Receiving messages")
            .setContentIntent(open(0)).setOngoing(true).setShowWhen(false).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(HERE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(HERE, n);
        int mode = mode(this);
        if (mode == OFF) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (mode == ALWAYS && !always.isHeld()) always.acquire();
        if (mode == NOW_AND_THEN) {
            // Long enough to read what came in the meantime. It is let go as soon as that is done.
            moment.acquire(45_000);
            again();
        }
        if (watch == null) {
            Thread t = new Thread(this::watch, "stay");
            watch = t;
            t.start();
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        Thread t = watch;
        watch = null;
        if (t != null) t.interrupt();
        if (always.isHeld()) always.release();
        if (moment.isHeld()) moment.release();
        getSystemService(AlarmManager.class).cancel(wake());
    }

    private PendingIntent wake() {
        return PendingIntent.getForegroundService(this, 1, new Intent(this, Stay.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void again() {
        getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + REST, wake());
    }

    private void watch() {
        Map<Integer, Integer> unread = new HashMap<>();
        long version = Long.MAX_VALUE, turns = 0;
        try {
            Core.open(this);
        } catch (Core.Problem e) {
            stopSelf();
            return;
        }
        while (watch == Thread.currentThread()) {
            try {
                JSONObject s = Core.json("wait", version, 20_000);
                if (!s.optBoolean("ready")) {
                    stopSelf();
                    return;
                }
                version = s.optLong("version");
                // A few turns after waking, and nothing is left to read.
                if (!moment.isHeld()) turns = s.optLong("turns");
                else if (s.optBoolean("online") && s.optBoolean("caught") && s.optLong("turns") > turns + 2) moment.release();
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
        String much = unread == 1 ? p.optString("missed").equals("late") ? p.optString("last") : "New message" : unread + " new messages";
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
            case NOW_AND_THEN -> "Every few minutes";
            case ALWAYS -> "Right away";
            default -> "Only while it is open";
        };
    }

    static void choose(MainActivity on) {
        Sheet s = new Sheet(on, "Receive messages");
        Look.add(s.in, Look.text(on, "The app fetches messages by itself, so no company learns when you get one. While you use the phone they come right "
            + "away. \"Every few minutes\" is about the time when the phone lies there asleep. \"Right away\" keeps it from sleeping, which takes more "
            + "of the battery.", 15, R.color.mid), 8);
        int now = mode(on);
        for (int k : new int[] {ALWAYS, NOW_AND_THEN, OFF}) s.choice(name(k), k == now, () -> {
            Runnable set = () -> {
                set(on, k);
                on.fresh(on.state());
            };
            if (k == OFF || Build.VERSION.SDK_INT < 33) set.run();
            else on.allow(android.Manifest.permission.POST_NOTIFICATIONS, set, "Android doesn't let the app tell you about messages. You can allow it in "
                + "Android's settings.");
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
