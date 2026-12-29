package org.avilalabs.allodialmessages;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.List;
import java.util.Locale;

/** Looks whether this phone would ring, and asks for what is missing, one thing after the other. */
final class Ask {
    /** The person goes from one question to the next, and this was the last one. */
    private static Reach.Need walks;
    private static Reach.Need told;
    private static long looked;

    private Ask() { }

    // -- how it is

    static boolean exempt(Context c) { return c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()); }

    /** Whether a call can be seen or heard at all. */
    static boolean shows(Context c, String channel) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        NotificationChannel x = m.getNotificationChannel(channel);
        return m.areNotificationsEnabled() && (x == null || x.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static Reach.Is is(Context c) {
        Reach.Is is = new Reach.Is();
        NotificationManager m = c.getSystemService(NotificationManager.class);
        NotificationChannel ring = m.getNotificationChannel(Calls.RING);
        is.receives = Stay.mode(c) != Stay.OFF;
        is.notices = m.areNotificationsEnabled();
        is.ringing = ring == null || ring.getImportance() >= NotificationManager.IMPORTANCE_HIGH && ring.getSound() != null;
        is.free = !c.getSystemService(ActivityManager.class).isBackgroundRestricted();
        is.awake = exempt(c);
        is.screen = Build.VERSION.SDK_INT < 34 || m.canUseFullScreenIntent();
        is.disturb = m.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL && (ring == null || !ring.canBypassDnd());
        AudioManager a = c.getSystemService(AudioManager.class);
        is.silent = a.getRingerMode() != AudioManager.RINGER_MODE_NORMAL || a.getStreamVolume(AudioManager.STREAM_RING) == 0;
        return is;
    }

    /** The word at the top of the list of conversations. */
    static Reach.Need tells(Context c) {
        // The list is drawn anew each second while things come in, and Android need not be asked each time.
        long now = android.os.SystemClock.uptimeMillis();
        if (now > looked + 2000) {
            told = look(c);
            looked = now;
        }
        return told;
    }

    private static Reach.Need look(Context c) {
        return Reach.tells(Reach.missing(is(c)), Stay.kept(c).getBoolean("reach", false), Stay.kept(c).getString("left", ""));
    }

    static boolean asked(Context c) { return Stay.kept(c).getBoolean("reach", false); }

    // -- asking

    @SuppressLint("BatteryLife") private static Intent way(Context c, Reach.Need n) {
        Uri us = Uri.parse("package:" + c.getPackageName());
        return switch (n) {
            case NOTICES -> new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
            case RINGING, DISTURB -> new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, Calls.RING);
            case SLEEP -> new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, us);
            case SCREEN -> new Intent(Build.VERSION.SDK_INT >= 34 ? Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT : Settings.ACTION_APP_NOTIFICATION_SETTINGS, us)
                .putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
            case SILENT -> new Intent(Settings.ACTION_SOUND_SETTINGS);
            default -> new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, us);
        };
    }

    static void fix(MainActivity on, Reach.Need n) {
        if (n == Reach.Need.CLOSED) {
            Stay.set(on, Stay.NORMAL);
            on.fresh(on.state());
            return;
        }
        if (n == Reach.Need.LINE) {
            Calls.command("call-check");
            return;
        }
        // Android asks for this one in the app, twice at most. After that only its settings help.
        if (n == Reach.Need.NOTICES && Build.VERSION.SDK_INT >= 33 && on.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            != android.content.pm.PackageManager.PERMISSION_GRANTED && (!on.kept("notices", false)
            || on.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            on.keep("notices", true);
            on.allow(Manifest.permission.POST_NOTIFICATIONS, () -> { }, "Then you only see calls and messages when you open the app.");
            return;
        }
        try {
            on.startActivity(way(on, n));
        } catch (ActivityNotFoundException | SecurityException e) {
            try {
                on.startActivity(way(on, Reach.Need.STRICT));
            } catch (ActivityNotFoundException x) {
                on.tell("This phone has no page for it in its settings.");
            }
        }
    }

    /** Asks for the next thing that is missing. */
    private static void walk(MainActivity on) {
        for (Reach.Need n : Reach.missing(is(on))) if (Reach.asks(n)) {
            // The person didn't want this one, so that is enough for now.
            if (n == walks) break;
            walks = n;
            fix(on, n);
            return;
        }
        walks = null;
        List<Reach.Need> left = Reach.missing(is(on));
        leave(on, left);
        for (Reach.Need n : left) if (Reach.asks(n)) return;
        on.tell("Calls and messages can reach you now.");
    }

    /** It isn't asked for again, until something else is missing. */
    private static void leave(MainActivity on, List<Reach.Need> all) {
        Stay.kept(on).edit().putBoolean("reach", true).putString("left", Reach.names(all)).apply();
        looked = 0;
        on.fresh(on.state());
    }

    /** The app is in front again, perhaps after one of Android's own pages. */
    static void back(MainActivity on) {
        looked = 0;
        if (walks != null) on.main.postDelayed(() -> { if (walks != null && Stay.front) walk(on); }, 350);
        // What was put right in the meantime is told again if it breaks once more.
        String left = Stay.kept(on).getString("left", "");
        if (left.isEmpty()) return;
        List<Reach.Need> now = Reach.missing(is(on));
        now.removeIf(n -> !Reach.has(left, n));
        Stay.kept(on).edit().putString("left", Reach.names(now)).apply();
    }

    // -- the pages for it

    /** What Android has to allow, and what is allowed already. */
    static void show(MainActivity on) {
        Sheet s = new Sheet(on, "Calls and messages");
        Look.add(s.in, Look.text(on, "Most apps let a company like Google wake your phone, and it learns when somebody writes to you or calls. This one keeps a "
            + "quiet connection to your own server instead. Android wants you to agree to that.", 15, R.color.mid), 8);
        LinearLayout c = Look.card(s.in, 14);
        List<Reach.Need> missing = Reach.missing(is(on));
        boolean any = false;
        for (Reach.Need n : new Reach.Need[] {Reach.Need.NOTICES, Reach.Need.RINGING, Reach.Need.STRICT, Reach.Need.SLEEP, Reach.Need.SCREEN}) {
            boolean lacks = missing.contains(n);
            // These two are only worth a line if somebody has changed them.
            if (!lacks && (n == Reach.Need.RINGING || n == Reach.Need.STRICT)) continue;
            any |= lacks;
            View end = lacks ? null : Look.small(on, R.drawable.i_check, R.color.accent);
            Look.line(c, icon(n), Reach.title(n), Reach.why(n), end, null).setContentDescription(Reach.title(n) + (lacks ? "" : ", allowed"));
        }
        TextView go = Look.pill(on, Look.FULL, any ? "Allow" : "Done", () -> {
            s.close();
            walks = null;
            walk(on);
        });
        Look.add(s.in, go, 16);
        if (!any) return;
        s.line("Leave it as it is", () -> leave(on, missing)).setGravity(android.view.Gravity.CENTER);
    }

    static int icon(Reach.Need n) {
        return switch (n) {
            case NOTICES, RINGING, DISTURB, SILENT -> R.drawable.i_bell;
            case SCREEN -> R.drawable.i_call;
            case LINE -> R.drawable.i_server;
            default -> R.drawable.i_clock;
        };
    }

    /** Whether it would ring now, with everything that stands in the way, and a call for trying it. */
    static void test(MainActivity on) {
        on.act(() -> Core.json("call-bell", Long.MAX_VALUE, 0), b -> {
            Sheet s = new Sheet(on, "Does this phone ring?");
            Reach.Is is = is(on);
            is.line = b.optBoolean("hears");
            List<Reach.Need> missing = Reach.missing(is);
            if (missing.isEmpty()) Look.add(s.in, Look.text(on, "Nothing stands in the way. Try it to be sure.", 15, R.color.mid), 8);
            else {
                LinearLayout c = Look.card(s.in, 14);
                for (Reach.Need n : missing) Look.line(c, icon(n), Reach.title(n), Reach.why(n), Look.small(on, R.drawable.i_next, R.color.dim), () -> {
                    s.close();
                    fix(on, n);
                });
            }
            String maker = maker(Build.MANUFACTURER);
            if (maker != null) Look.add(s.in, Look.text(on, maker, 14, R.color.dim), 14);
            Look.add(s.in, Look.pill(on, Look.FULL, "Call this phone", () -> {
                s.close();
                on.act(() -> Core.run("call-try", 20), r -> on.tell("Your server calls this phone in 20 seconds. Lock it and put it down."));
            }), 16);
        });
    }

    /** Some makers end apps by rules of their own, and Android can't tell the app about it. */
    static String maker(String name) {
        String n = name.toLowerCase(Locale.ROOT), what = switch (n) {
            case "samsung" -> "add this app to \"Never auto sleeping apps\"";
            case "xiaomi", "redmi", "poco" -> "turn on \"Autostart\" for this app";
            case "huawei", "honor" -> "set \"App launch\" for this app to be managed by hand, with everything allowed";
            case "oppo", "realme", "oneplus" -> "allow \"Auto launch\" for this app";
            case "vivo", "iqoo" -> "turn on \"Autostart\" for this app";
            default -> null;
        };
        return what == null ? null : "Phones from " + name.substring(0, 1).toUpperCase(Locale.ROOT) + name.substring(1) + " can end apps by rules of their own. "
            + "If calls don't ring, look for the battery settings of the phone and " + what + ".";
    }

    /** An alarm that comes at its time also while the phone sleeps. Android allows that to an app that may stay connected. */
    @SuppressLint("MissingPermission") static void alarm(Context c, long in, android.app.PendingIntent what) {
        AlarmManager m = c.getSystemService(AlarmManager.class);
        long at = android.os.SystemClock.elapsedRealtime() + in;
        try {
            if (Build.VERSION.SDK_INT < 31 || m.canScheduleExactAlarms()) {
                m.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, what);
                return;
            }
        } catch (SecurityException e) {
            // Then it comes when Android finds it convenient.
        }
        m.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, what);
    }
}
