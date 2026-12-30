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
import android.view.View;
import android.widget.TextView;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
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
            if (off && Stay.mode(c) != ALWAYS) readSoon();
        }
    };

    static SharedPreferences kept(Context c) { return c.getSharedPreferences("settings", MODE_PRIVATE); }

    static int mode(Context c) { return kept(c).getInt("stay", NORMAL); }

    static void set(Context c, int mode) {
        // Then a phone that never slept has said by now what it wants of the server.
        kept(c).edit().putInt("stay", mode).putBoolean("wished", true).apply();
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
        if (Made.TO_FAIL) {
            CallFaults.read(this);
            if (CallFaults.now("stopped")) quick.execute(() -> quietly("call-stopped", 1));
        }
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        // By itself Android folds it together with a missed call, and then the buttons of that are gone.
        Notification n = new Notification.Builder(this, QUIET).setSmallIcon(R.drawable.i_chat).setContentTitle("Calls and messages can reach you")
            .setContentIntent(open(0)).setGroup("stay").setOngoing(true).setShowWhen(false).build();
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
        } else {
            // Not on the thread that reads. That can take most of a minute, and until then no call would ring if the connection has died.
            quick.execute(() -> quietly("call-check"));
            if (asleep && SystemClock.elapsedRealtime() - read > READS) readSoon();
        }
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

    /** Keeps the processor on for so long from now, and never for less than was asked before. The main thread comes here, so nothing may hold this
     * lock for longer than a moment. */
    private synchronized void awake(long ms) {
        long to = SystemClock.elapsedRealtime() + ms;
        if (runs != this || to <= until) return;
        until = to;
        moment.acquire(ms);
    }

    private long until;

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

    /** Reads all that came, and sends what waits. This can take most of a minute, so it has a thread of its own, and nothing else may wait for it. */
    private void read() {
        waits.set(false);
        reads = true;
        awake(45_000);
        read = SystemClock.elapsedRealtime();
        quietly("turn");
        quietly("rested", 40_000);
        // Enough to tell about it.
        awake(2_000);
        reads = false;
    }

    /** After the one that is reading now, if there is one. More than one needn't wait. */
    private void readSoon() {
        if (!waits.compareAndSet(false, true)) return;
        try {
            work.execute(this::read);
        } catch (RejectedExecutionException e) {
            // It has just been turned off.
        }
    }

    private final AtomicBoolean waits = new AtomicBoolean();
    private volatile boolean reads;

    /** Looks after the connection that rings. Each time the server has said something, the time for the alarm begins again. */
    private void bell() {
        // It sets the next alarm, so it does nothing here that takes long.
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
            // The question to the server has gone out by now, and what rang has been read. A call or a message asks for more by itself.
            awake(1_000);
            boolean hears = s.optBoolean("hears");
            // Without a network this waits longer each time, and a new network begins at once by itself.
            long next = hears ? s.optLong("due") * 1000 : Math.min(15, 1L << Math.min(4, s.optInt("tries"))) * MINUTE;
            Ask.alarm(this, Ask.exempt(this) ? next : Math.min(next, REST), wake());
            // After a time without the server, there may be a call that was missed.
            if (hears && asleep && (s.optLong("gaps") != gaps || SystemClock.elapsedRealtime() - read > READS)) {
                // One that began without a network pauses longer after each try. The server is there now, so it tries again at once. Without a server
                // this never comes here, and the pauses stay as long as they are.
                if (reads) quietly("turn");
                readSoon();
            }
            if (hears) gaps = s.optLong("gaps");
        }
    }

    private void watch() {
        Map<Integer, Integer> unread = new HashMap<>(), mentions = new HashMap<>();
        Set<Integer> coming = new HashSet<>();
        Set<String> asked = new HashSet<>();
        long version = Long.MAX_VALUE;
        try {
            Core.open(this);
        } catch (Core.Problem e) {
            stopSelf();
            return;
        }
        // Whoever chose this before messages could ring didn't show the server when they write, and goes on like that.
        if (mode(this) == ALWAYS && !kept(this).getBoolean("wished", false)) quietly("quiet", 1);
        kept(this).edit().putBoolean("wished", true).apply();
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
                tell(s, unread, mentions, coming, asked);
            } catch (Core.Problem e) {
                SystemClock.sleep(2000);
            }
        }
    }

    /** `coming` are those of whom the phone only knows that they sent something, which it reads when it looks the next time. */
    private void tell(JSONObject s, Map<Integer, Integer> unread, Map<Integer, Integer> mentions, Set<Integer> coming, Set<String> asked) {
        JSONArray all = s.optJSONArray("contacts");
        boolean first = unread.isEmpty();
        unread.put(0, 0);
        invitations(s, asked, first);
        NotificationManager m = getSystemService(NotificationManager.class);
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject p = all.optJSONObject(i);
            int n = p.optInt("n"), there = p.optInt("unread");
            boolean comes = p.optBoolean("coming"), came = !comes && coming.contains(n);
            if (comes) coming.add(n);
            else coming.remove(n);
            int now = there + (comes ? 1 : 0);
            Integer was = unread.put(n, now), named = mentions.put(n, p.optInt("mentions"));
            if (now == 0) {
                if (was == null || was > 0) m.cancel(NEWS, n);
                continue;
            }
            // After a start, what nobody has looked at yet is told once more, without a sound.
            boolean more = was != null ? now > was : !first;
            // One that was told of already and is here now is shown without a sound.
            if (front || silent(p, named) || p.optBoolean("mine") && !comes || !more && !first && !came) continue;
            // A missed call that rang here has a notification of its own.
            if (!comes && p.optString("missed").equals("rang") && now == (was == null ? 0 : was) + 1) continue;
            m.notify(NEWS, n, says(p, now, !more));
        }
    }

    /** Whether what came in this chat is not to be told of. A muted group still does when somebody names us. */
    static boolean silent(JSONObject p, Integer named) {
        if (!p.optBoolean("group")) return p.optBoolean("muted");
        int level = p.optInt("notify");
        return level == 2 || (level == 1 || p.optBoolean("muted")) && p.optInt("mentions") <= (named == null ? 0 : named);
    }

    /** Who it is from, and for a group also in which one. */
    static String title(JSONObject p) {
        String writer = p.optString("writer");
        return p.optBoolean("group") && !writer.isEmpty() ? writer + " in " + People.name(p) : People.name(p);
    }

    /** An invitation stands by itself and counts in no chat, so it is told of here. */
    private void invitations(JSONObject s, Set<String> asked, boolean first) {
        NotificationManager m = getSystemService(NotificationManager.class);
        JSONArray all = s.optJSONArray("invitations");
        Set<String> now = new HashSet<>();
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject x = all.optJSONObject(i);
            String id = x.optString("id");
            now.add(id);
            if (!asked.add(id) || front) continue;
            int says = kept(this).getBoolean("lock", false) ? THAT : kept(this).getInt("says", WHO);
            String words = x.optString("from") + " invites you to a group";
            Notification bare = build("Messages", "New message", x, first).build();
            m.notify("invite:" + id, 0, says == THAT ? bare : build(x.optString("title"), words, x, first).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(bare).build());
        }
        for (java.util.Iterator<String> i = asked.iterator(); i.hasNext();) {
            String id = i.next();
            if (now.contains(id)) continue;
            m.cancel("invite:" + id, 0);
            i.remove();
        }
    }

    private Notification says(JSONObject p, int unread, boolean quiet) {
        int says = kept(this).getBoolean("lock", false) ? THAT : kept(this).getInt("says", WHO);
        boolean comes = p.optBoolean("coming");
        int calls = Math.min(unread, p.optInt("unread_calls")), words = unread - calls;
        // A single one that came too late says also whether it had a picture.
        boolean late = !comes && words == 0 && p.optString("missed").equals("late");
        String much = words == 0 ? "" : words > 1 ? words + " new messages" : "New message",
            rang = calls == 0 ? "" : calls > 1 ? calls + " missed calls" : late ? p.optString("last") : "Missed call";
        much = much.isEmpty() || rang.isEmpty() ? much + rang : much + ", " + rang.toLowerCase(java.util.Locale.ROOT);
        Notification bare = build("Messages", much, p, quiet).build();
        if (says == THAT) return bare;
        return build(title(p), says == ALL && !comes ? p.optString("last") : much, p, quiet).setVisibility(Notification.VISIBILITY_PRIVATE)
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

    static String name(MainActivity on) { return name(mode(on), on.state().optBoolean("quiet")); }

    private static String name(int mode, boolean quiet) {
        return switch (mode) {
            case NORMAL -> quiet ? "Now and then" : "Right away";
            case ALWAYS -> "Now and then, and this phone stays awake";
            default -> "Only while it is open";
        };
    }

    static void choose(MainActivity on) {
        Sheet s = new Sheet(on, "Receive messages");
        Look.add(s.in, Look.text(on, "This is about the time when a phone lies there asleep. A call rings at once with the first three.", 15, R.color.mid), 8);
        way(on, s, NORMAL, false, "The server sees when you write to somebody, but not to whom or what.");
        way(on, s, NORMAL, true, "The server doesn't see when you write. Messages wait up to a quarter of an hour while a phone sleeps.");
        way(on, s, ALWAYS, true, "The server doesn't see when you write. Messages reach this phone at once, and it takes much more of the battery.");
        way(on, s, OFF, false, "Nothing reaches you while the app is closed, and nobody can call you. The server sees when you write to somebody.");
    }

    /** `quiet` goes for both directions: this phone rings nobody for a message, and asks the others not to ring it. */
    private static void way(MainActivity on, Sheet s, int mode, boolean quiet, String what) {
        boolean is = mode == mode(on) && (mode != NORMAL || quiet == on.state().optBoolean("quiet"));
        View name = s.choice(name(mode, quiet), is, () -> {
            on.command("quiet", quiet ? 1 : 0);
            if (mode != mode(on)) set(on, mode);
            on.fresh(on.state());
            if (mode != OFF && Ask.tells(on) != null) Ask.show(on);
        });
        // It is read out together with the name.
        name.setContentDescription(name(mode, quiet) + ". " + what);
        TextView t = Look.text(on, what, 14, R.color.mid);
        t.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        t.setOnClickListener(v -> name.performClick());
        Look.add(s.in, t, 0);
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
