package org.avilalabs.allodialsuite;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.system.ErrnoException;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.avilalabs.allodialhandover.Ask;
import org.avilalabs.allodialhandover.Kin;
import org.avilalabs.allodialhandover.Part;
import org.avilalabs.allodialhandover.Same;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The window. It holds the view with the page, and does for the page what only an app can do. */
public final class MainActivity extends Activity {
    static final List<String> KINDS = List.of("docs", "sheets", "slides", "photos", "mail", "calendar", "notes", "contacts", "forms", "pdf");
    private static final int CHOOSE = 1, SAVE = 2, CAMERA = 3, FILM = 4;
    /** After this long away it asks again, if it asks at all. */
    private static final long AWAY = 60_000;

    /** The files are opened once for the whole app. What comes of it is null, or why it didn't work. */
    private static FutureTask<String> opening;

    /** How long it goes on with what is being sent after somebody has left the app. */
    private static final long LEAVES = 10;
    private static final ScheduledExecutorService RESTS = Executors.newSingleThreadScheduledExecutor();
    private static ScheduledFuture<?> resting;

    Files files;
    private Lock lock;
    private CountDownLatch unlocked = new CountDownLatch(1);
    private Web web;
    private FrameLayout root;
    private View top, bottom, cover, whole;
    private WebChromeClient.CustomViewCallback unwhole;
    private Insets bars = Insets.NONE;
    private int keys;
    private boolean ready, deep, asking, alone;
    private long left;
    private String place, go;
    private final List<JSONObject> given = new ArrayList<>();
    private ValueCallback<Uri[]> chosen;
    private int saving = -1, camera = -1;
    /** Who waits for an answer about the camera. */
    private final List<Consumer<Boolean>> filming = new ArrayList<>();
    private OnBackInvokedCallback back;
    private boolean armed;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setDecorFitsSystemWindows(false);
        // The system keeps a picture of each app for its list of them, on the disk and not encrypted by this app.
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        Line.app = getApplicationContext();
        File home = new File(getNoBackupFilesDir(), "drive");
        synchronized (MainActivity.class) {
            if (opening == null) {
                sweep(new File(getDataDir(), "app_webview/Default/blob_storage"));
                String name = Settings.Global.getString(getContentResolver(), Settings.Global.DEVICE_NAME);
                String phone = name == null || name.isBlank() ? Build.MODEL : name;
                opening = new FutureTask<>(() -> {
                    home.mkdirs();
                    byte[] r = Core.run(Core.OPEN, Core.bytes(home.getPath()), Core.bytes(phone));
                    return r[0] == 0 ? null : Core.rest(r);
                });
                new Thread(opening, "opening").start();
            }
        }
        files = new Files(this);
        lock = new Lock(getApplicationContext(), getNoBackupFilesDir());
        if (b != null) place = b.getString("place");

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.main));
        top = new View(this);
        bottom = new View(this);
        root.addView(top);
        root.addView(bottom);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            keys = in.getInsets(WindowInsets.Type.ime()).bottom;
            fit();
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        take(getIntent(), b == null);
        begin();
        new Thread(() -> {
            String why;
            try {
                why = opening.get();
            } catch (Exception e) {
                why = "It didn't start.";
            }
            String said = why;
            if (said != null) runOnUiThread(() -> new android.app.AlertDialog.Builder(this).setTitle("Your files can't be opened")
                .setMessage(said).setPositiveButton("Close", (d, w) -> finish()).setCancelable(false).show());
        }).start();
        if (lock.asks()) cover();
        else new Thread(() -> { lock.open(); unlocked.countDown(); }, "lock").start();
    }

    /** What the system's view put aside of files too large for its memory. They aren't encrypted, so nothing of them stays. */
    private static void sweep(File f) {
        File[] in = f.listFiles();
        if (in != null) for (File g : in) sweep(g);
        f.delete();
    }

    private void begin() {
        web = new Web(this);
        root.addView(web, 0, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        fit();
        web.begin();
        web.requestFocus();
    }

    /** The part of the system that draws the page has ended, most likely for lack of memory. */
    void again() {
        ready = alone = false;
        whole(null, null);
        root.removeView(web);
        web.destroy();
        begin();
    }

    /** Whether the files are open. It waits for that, so it isn't for the thread of the window. */
    boolean opened() {
        try {
            return opening.get() == null;
        } catch (Exception e) {
            return false;
        }
    }

    /** What the page seals its notes under, as soon as the person is known. */
    byte[] lock() {
        try {
            unlocked.await();
        } catch (InterruptedException e) {
            return Core.NONE;
        }
        byte[] k = lock.key();
        return k == null ? Core.NONE : k;
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        unlocked.countDown();
        root.removeView(web);
        web.destroy();
    }

    /** The size of letters or of the screen can change while the page is open. It is told, and nothing is loaded again. */
    @Override public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        if (web != null) letters();
    }

    private void letters() {
        say("letters", o -> o.put("viewport", web.viewport()));
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        b.putString("place", place);
    }

    @Override protected void onStop() {
        super.onStop();
        left = SystemClock.elapsedRealtime();
        rest(true, LEAVES);
    }

    /** Out of sight there is no connection to a server, and nobody tries to make one. */
    private void rest(boolean on, long later) {
        if (resting != null) resting.cancel(false);
        resting = RESTS.schedule(() -> { if (opened()) Core.run(Core.REST, new byte[] {(byte) (on ? 1 : 0)}, Core.NONE); }, later, TimeUnit.SECONDS);
    }

    @Override protected void onStart() {
        super.onStart();
        rest(false, 0);
        if (left > 0 && cover == null && !waits() && lock.asks() && SystemClock.elapsedRealtime() - left > AWAY) cover();
        if (cover != null) root.post(this::ask);
    }

    /** Something of the system is in front that the page asked for. */
    private boolean waits() { return chosen != null || saving >= 0 || camera >= 0 || !filming.isEmpty(); }

    // -- asking who it is

    private void cover() {
        cover = getLayoutInflater().inflate(R.layout.cover, root, false);
        cover.findViewById(R.id.open).setOnClickListener(v -> ask());
        root.addView(cover);
        web.setVisibility(View.INVISIBLE);
        shade();
    }

    private void ask() {
        if (cover == null || asking) return;
        asking = true;
        lock.ask(this, why -> {
            asking = false;
            if (why != null) {
                ((android.widget.TextView) cover.findViewById(R.id.why)).setText(why);
                return;
            }
            unlocked.countDown();
            root.removeView(cover);
            cover = null;
            web.setVisibility(View.VISIBLE);
            web.requestFocus();
            shade();
        });
    }

    // -- the edges

    private void fit() {
        boolean all = whole != null;
        place(top, android.view.Gravity.TOP, all ? 0 : bars.top);
        place(bottom, android.view.Gravity.BOTTOM, all ? 0 : Math.max(bars.bottom, keys));
        if (web == null) return;
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) web.getLayoutParams();
        int low = Math.max(bars.bottom, keys);
        if (p.leftMargin == bars.left && p.topMargin == bars.top && p.rightMargin == bars.right && p.bottomMargin == low) return;
        p.setMargins(bars.left, bars.top, bars.right, low);
        web.setLayoutParams(p);
    }

    private static void place(View v, int at, int height) {
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) v.getLayoutParams();
        if (p.gravity == at && p.height == height) return;
        p.gravity = at;
        p.height = height;
        v.setLayoutParams(p);
    }

    private int above, below;

    /** The bars have the colors that the page has next to them. */
    private void shade() {
        int main = getColor(R.color.main), a = cover != null || above == 0 ? main : above, b = cover != null || below == 0 ? main : below;
        top.setBackgroundColor(a);
        bottom.setBackgroundColor(b);
        root.setBackgroundColor(a);
        int light = (Color.luminance(a) > .4f ? WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS : 0)
            | (Color.luminance(b) > .4f ? WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS : 0);
        root.getWindowInsetsController().setSystemBarsAppearance(light,
            WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
    }

    /** Something of the page takes the whole screen, such as a film or a presentation. */
    void whole(View v, WebChromeClient.CustomViewCallback then) {
        if (whole != null) {
            root.removeView(whole);
            WebChromeClient.CustomViewCallback u = unwhole;
            whole = null;
            unwhole = null;
            if (u != null) u.onCustomViewHidden();
        }
        if (v != null) {
            whole = v;
            unwhole = then;
            v.setBackgroundColor(Color.BLACK);
            root.addView(v, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        }
        edges();
    }

    /** Without the bars of the system while something has the whole screen. They come with a stroke from the edge. */
    private void edges() {
        WindowInsetsController c = root.getWindowInsetsController();
        if (c != null) {
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (whole != null || alone) c.hide(WindowInsets.Type.systemBars());
            else c.show(WindowInsets.Type.systemBars());
        }
        fit();
    }

    // -- back

    private void back() {
        if (cover != null) moveTaskToBack(true);
        else say("back", null);
    }

    @Override public void onBackPressed() {
        if (deep) back();
        else moveTaskToBack(true);
    }

    /** The system asks for the gesture only while there is something here to go back to. Otherwise it shows the home screen behind. */
    private void arm() {
        if (Build.VERSION.SDK_INT < 33 || armed == deep) return;
        armed = deep;
        if (back == null) back = this::back;
        if (deep) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, back);
        else getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(back);
    }

    // -- the page and the app

    private interface Fill { void in(JSONObject o) throws JSONException; }

    private void say(String what, Fill more) {
        try {
            JSONObject o = new JSONObject();
            if (what != null) o.put("what", what);
            if (more != null) more.in(o);
            web.say(o.toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void reply(int n, Fill more) {
        say(null, o -> {
            o.put("n", n);
            more.in(o);
        });
    }

    /** Everything that the page can ask for. */
    void heard(String json) {
        try {
            JSONObject m = new JSONObject(json);
            int n = m.optInt("n");
            boolean on = m.optBoolean("on");
            switch (m.getString("what")) {
                case "ready" -> begun();
                case "deep" -> {
                    deep = on;
                    arm();
                }
                case "bars" -> {
                    above = Color.parseColor(m.getString("top"));
                    below = Color.parseColor(m.getString("bottom"));
                    shade();
                }
                case "place" -> place = m.getJSONObject("place").toString();
                case "named" -> named(m.getString("kind"), m.getString("name"));
                case "favorites" -> favorites(m.getJSONArray("kinds"));
                case "awake" -> flag(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, on);
                // Words of a key are never in a picture of the screen, except in builds for tests.
                case "secret" -> {
                    web.secret(on);
                    flag(WindowManager.LayoutParams.FLAG_SECURE, on && (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0);
                }
                case "whole" -> {
                    alone = on;
                    edges();
                }
                case "meeting" -> Meeting.open(this, m.getString("given"));
                case "leave" -> moveTaskToBack(true);
                case "tick" -> web.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
                case "print" -> print(Files.clean(m.getString("name")), m.optDouble("w", 210), m.optDouble("h", 297));
                case "save" -> save(n, Files.clean(m.getString("name")));
                case "camera" -> film(yes -> {
                    if (yes) camera(n);
                    else reply(n, o -> o.put("why", "Drive may not use the camera").put("settings", true));
                });
                case "settings" -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
                case "lock" -> lock.change(this, on, why -> reply(n, o -> {
                    if (why != null) o.put("why", why);
                    else o.put("on", lock.asks());
                }));
                // What another app of ours gets, or has. The page hands a part over and can't have it back.
                case "both" -> both(n, app(m));
                case "choose" -> {
                    Part.choose(this, app(m), m.getInt("choice"));
                    both(n, app(m));
                }
                case "keep" -> {
                    byte[] part = Core.unhex(m.getString("part"));
                    boolean kept = Part.keep(this, app(m), Give.RUST, part);
                    java.util.Arrays.fill(part, (byte) 0);
                    reply(n, o -> o.put("on", kept));
                }
                case "fetch" -> Ask.start(this, Give.RUST, Kin.MESSAGES, new Ask.Then() {
                    @Override public void got(byte[] drawing, byte[] part) { reply(n, o -> o.put("drawing", Core.hex(drawing)).put("part", Core.hex(part))); }

                    @Override public void not(int why) { reply(n, o -> o.put("not", why)); }
                });
                case "people" -> {
                    String app = app(m), name = Kin.called(app);
                    if (on) Ask.people(this, app, why -> reply(n, o -> {
                        o.put("on", why == Ask.YES);
                        if (why == Ask.NONE) o.put("why", name + " isn’t set up yet, or uses a different key");
                        else if (why == Ask.UPDATE) o.put("why", name + " and Drive are different versions. Update both and try again");
                        else if (why == Ask.WRONG) o.put("why", "The answer of " + name + " can’t be read");
                    }));
                    else {
                        Same.stop(this, app);
                        reply(n, o -> o.put("on", false));
                    }
                }
                // Drive has a key. If it isn't from Messages, that one may still keep something that nobody needs any more, and so may Drive.
                case "have" -> {
                    Part.opened(this);
                    if (on) Ask.have(this, Kin.MESSAGES);
                }
                case "forget" -> {
                    Part.forget(this);
                    reply(n, o -> o.put("on", true));
                }
                case "sign" -> {
                    String kind = m.getString("kind");
                    if (!KINDS.contains(kind)) return;
                    getPackageManager().setComponentEnabledSetting(sign(kind), on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                        : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
                    reply(n, o -> o.put("on", signed(kind)));
                }
                default -> { }
            }
        } catch (JSONException | IllegalArgumentException e) {
            // Not something the page says.
        }
    }

    private static String app(JSONObject m) throws JSONException {
        return switch (m.getString("app")) {
            case "messages" -> Kin.MESSAGES;
            case "pay" -> Kin.PAY;
            default -> throw new JSONException("no such app");
        };
    }

    private void both(int n, String app) {
        reply(n, o -> {
            boolean there = Kin.is(this, app);
            o.put("there", there).put("can", Part.can(this)).put("kept", Part.is(this, app)).put("choice", Part.choice(this, app));
            if (there && Same.shown(this)) o.put("people", Same.is(this, app));
        });
    }

    private void flag(int flag, boolean on) {
        if (on) getWindow().addFlags(flag);
        else getWindow().clearFlags(flag);
    }

    /** The files are there, so what waited for them goes in now. */
    private void begun() {
        ready = true;
        letters();
        say("hello", o -> {
            o.put("lock", lock.asks()).put("can", lock.can());
            JSONObject s = new JSONObject();
            for (String k : KINDS) s.put(k, signed(k));
            o.put("signs", s);
        });
        if (go == null && given.isEmpty() && place != null) {
            String p = place;
            say("place", o -> o.put("place", new JSONObject(p)));
        }
        tell();
    }

    private void tell() {
        if (!ready) return;
        if (go != null) {
            String k = go;
            say("go", o -> o.put("kind", k));
        }
        go = null;
        for (JSONObject g : given) web.say(g.toString());
        given.clear();
    }

    // -- the signs of the programs

    private ComponentName sign(String kind) {
        return new ComponentName(this, "org.avilalabs.allodialsuite.sign." + kind.substring(0, 1).toUpperCase(Locale.ROOT) + kind.substring(1));
    }

    private boolean signed(String kind) {
        return getPackageManager().getComponentEnabledSetting(sign(kind)) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private int picture(String kind) {
        return switch (kind) {
            case "docs" -> R.mipmap.docs;
            case "sheets" -> R.mipmap.sheets;
            case "slides" -> R.mipmap.slides;
            case "photos" -> R.mipmap.photos;
            case "mail" -> R.mipmap.mail;
            case "calendar" -> R.mipmap.calendar;
            case "notes" -> R.mipmap.notes;
            case "contacts" -> R.mipmap.contacts;
            case "forms" -> R.mipmap.forms;
            case "pdf" -> R.mipmap.pdf;
            default -> R.mipmap.drive;
        };
    }

    /** What the list of apps says while a program is open. */
    private void named(String kind, String name) {
        if (Build.VERSION.SDK_INT >= 33) setTaskDescription(new ActivityManager.TaskDescription.Builder().setLabel(name).setIcon(picture(kind)).build());
        else setTaskDescription(new ActivityManager.TaskDescription(name, picture(kind)));
    }

    /** Somebody who holds the sign of Drive for a moment gets their first programs. */
    private void favorites(JSONArray kinds) throws JSONException {
        List<ShortcutInfo> all = new ArrayList<>();
        for (int i = 0; i < kinds.length(); i++) {
            String k = kinds.getString(i);
            if (!KINDS.contains(k)) continue;
            String name = k.equals("pdf") ? "PDF" : k.substring(0, 1).toUpperCase(Locale.ROOT) + k.substring(1);
            all.add(new ShortcutInfo.Builder(this, k).setShortLabel(name).setIcon(Icon.createWithResource(this, picture(k))).setRank(i)
                .setIntent(new Intent(Intent.ACTION_MAIN).setClass(this, MainActivity.class).putExtra("go", k)).build());
        }
        ShortcutManager s = getSystemService(ShortcutManager.class);
        if (!s.isRateLimitingActive()) s.setDynamicShortcuts(all.subList(0, Math.min(all.size(), s.getMaxShortcutCountPerActivity())));
    }

    // -- from other apps

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        take(i, true);
        tell();
    }

    private void take(Intent i, boolean first) {
        if (!first || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String name = i.getComponent() == null ? "" : i.getComponent().getShortClassName().toLowerCase(Locale.ROOT), kind = i.getStringExtra("go");
        for (String k : KINDS) if (name.endsWith(".sign." + k) || k.equals(kind)) go = k;
        String what = i.getAction();
        if (what == null) return;
        try {
            boolean open = what.equals(Intent.ACTION_VIEW);
            if (!open && !what.equals(Intent.ACTION_SEND) && !what.equals(Intent.ACTION_SEND_MULTIPLE)) return;
            List<Uri> all = files.sent(i);
            CharSequence text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
            JSONObject o = new JSONObject().put("what", "given").put("open", open);
            if (!all.isEmpty()) given.add(o.put("files", files.offer(all)));
            else if (!open && text != null) {
                String title = i.getStringExtra(Intent.EXTRA_SUBJECT);
                given.add(o.put("text", new JSONObject().put("name", Files.clean(title == null || title.isBlank() ? "Shared text" : title) + ".txt")
                    .put("text", text.toString())));
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** To the browser, or to what writes mails. */
    void outside(Uri to) {
        String s = to.getScheme();
        // The phone and the messages only open with the number in them. Nothing is called or sent before somebody presses it there.
        if (s == null || !java.util.Set.of("https", "http", "mailto", "tel", "sms").contains(s)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, to).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            tell("No app on this phone can open that");
        }
    }

    private void tell(String words) { android.widget.Toast.makeText(this, words, android.widget.Toast.LENGTH_LONG).show(); }

    // -- files

    void choose(ValueCallback<Uri[]> then, WebChromeClient.FileChooserParams p) {
        if (chosen != null) chosen.onReceiveValue(null);
        chosen = then;
        boolean several = p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        LinkedHashSet<String> kinds = new LinkedHashSet<>();
        boolean any = false;
        for (String all : p.getAcceptTypes()) for (String a : all.split(",")) {
            a = a.strip().toLowerCase(Locale.ROOT);
            if (a.isEmpty()) continue;
            String kind = a.startsWith(".") ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(a.substring(1)) : a;
            // The phone doesn't know the kinds of the suite itself, and then everything can be chosen.
            if (kind == null || !kind.contains("/")) any = true;
            else kinds.add(kind);
        }
        boolean pictures = !any && !kinds.isEmpty() && kinds.stream().allMatch(k -> k.startsWith("image/") || k.startsWith("video/"));
        Intent i;
        if (pictures && Build.VERSION.SDK_INT >= 33) {
            i = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if (several) i.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
            if (kinds.stream().allMatch(k -> k.startsWith("image/"))) i.setType("image/*");
            else if (kinds.stream().allMatch(k -> k.startsWith("video/"))) i.setType("video/*");
        } else {
            i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, several);
            if (!any && !kinds.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, kinds.toArray(new String[0]));
        }
        try {
            startActivityForResult(i, CHOOSE);
        } catch (ActivityNotFoundException e) {
            chosen = null;
            then.onReceiveValue(null);
            tell("No app on this phone can choose files");
        }
    }

    private void save(int n, String name) {
        String kind = name.contains(".") ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) : null;
        try {
            if (saving >= 0) reply(saving, o -> o.put("why", ""));
            saving = n;
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(kind == null ? "application/octet-stream" : kind).putExtra(Intent.EXTRA_TITLE, name), SAVE);
        } catch (ActivityNotFoundException e) {
            saving = -1;
            reply(n, o -> o.put("why", "No app on this phone can save files"));
        }
    }

    /** Android asks somebody about the camera when it is needed for the first time, and not before. */
    void film(Consumer<Boolean> then) {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            then.accept(true);
            return;
        }
        filming.add(then);
        if (filming.size() == 1) requestPermissions(new String[] {Manifest.permission.CAMERA}, FILM);
    }

    @Override public void onRequestPermissionsResult(int request, String[] what, int[] how) {
        super.onRequestPermissionsResult(request, what, how);
        if (request != FILM) return;
        boolean yes = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        List<Consumer<Boolean>> all = new ArrayList<>(filming);
        filming.clear();
        for (Consumer<Boolean> f : all) f.accept(yes);
    }

    private void camera(int n) {
        try {
            Uri to = Shelf.begin(this);
            camera = n;
            startActivityForResult(Shelf.camera(to), CAMERA);
        } catch (ActivityNotFoundException | ErrnoException | SecurityException e) {
            camera = -1;
            reply(n, o -> o.put("why", "This phone has no camera for that"));
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        boolean good = result == RESULT_OK;
        if (request == CHOOSE) {
            ValueCallback<Uri[]> then = chosen;
            chosen = null;
            LinkedHashSet<Uri> all = new LinkedHashSet<>();
            if (good && data != null) {
                if (data.getClipData() != null) for (int i = 0; i < data.getClipData().getItemCount(); i++) all.add(data.getClipData().getItemAt(i).getUri());
                all.add(data.getData());
                all.removeIf(u -> !files.fits(u));
            }
            if (then != null) then.onReceiveValue(all.isEmpty() ? null : all.toArray(new Uri[0]));
            else if (!all.isEmpty()) tell("Android closed Drive. Choose the files again.");
        } else if (request == SAVE) {
            int n = saving;
            saving = -1;
            Uri to = good && data != null ? data.getData() : null;
            if (n < 0) {
                if (to != null) tell("Android closed Drive. Save the file again.");
                return;
            }
            if (!files.fits(to)) {
                reply(n, o -> o.put("why", ""));
                return;
            }
            try {
                int id = files.put(to);
                reply(n, o -> o.put("id", id));
            } catch (IOException e) {
                reply(n, o -> o.put("why", "Can't save there"));
            }
        } else if (request == CAMERA) {
            int n = camera;
            camera = -1;
            try {
                InputStream in = good ? Shelf.take() : null;
                Shelf.end();
                if (n >= 0) reply(n, o -> { });
                if (in == null) return;
                String name = "Photo " + new SimpleDateFormat("yyyy-MM-dd HH.mm.ss", Locale.ROOT).format(new Date()) + ".jpg";
                given.add(new JSONObject().put("what", "given").put("files", new JSONArray().put(files.offer(name, () -> in))));
                tell();
            } catch (ErrnoException | JSONException e) {
                tell("The picture didn't arrive");
            }
        }
    }

    // -- paper

    /** The paper with that size in mm. Slides have a size that no paper has, and get the paper that is usual where somebody lives. */
    private static PrintAttributes.MediaSize paper(double w, double h) {
        PrintAttributes.MediaSize of = List.of("US", "CA", "MX").contains(Locale.getDefault().getCountry())
            ? PrintAttributes.MediaSize.NA_LETTER : PrintAttributes.MediaSize.ISO_A4;
        double off = 12;
        for (PrintAttributes.MediaSize m : List.of(of, PrintAttributes.MediaSize.NA_LETTER, PrintAttributes.MediaSize.NA_LEGAL,
            PrintAttributes.MediaSize.ISO_A3, PrintAttributes.MediaSize.ISO_A5)) {
            double d = Math.abs(m.getWidthMils() * .0254 - Math.min(w, h)) + Math.abs(m.getHeightMils() * .0254 - Math.max(w, h));
            if (d < off) {
                of = m;
                off = d;
            }
        }
        return w > h ? of.asLandscape() : of;
    }

    private void print(String name, double w, double h) {
        PrintDocumentAdapter page = web.createPrintDocumentAdapter(name);
        Web of = web;
        getSystemService(PrintManager.class).print(name, new PrintDocumentAdapter() {
            @Override public void onStart() { page.onStart(); }

            @Override public void onLayout(PrintAttributes a, PrintAttributes b, CancellationSignal c, LayoutResultCallback then, Bundle more) {
                page.onLayout(a, b, c, then, more);
            }

            @Override public void onWrite(PageRange[] pages, ParcelFileDescriptor to, CancellationSignal c, WriteResultCallback then) {
                page.onWrite(pages, to, c, then);
            }

            /** The page has what it prints beside everything else, and takes it away now. */
            @Override public void onFinish() {
                page.onFinish();
                if (of == web) say("printed", null);
            }
        }, new PrintAttributes.Builder().setMediaSize(paper(w, h)).setMinMargins(PrintAttributes.Margins.NO_MARGINS).setColorMode(PrintAttributes.COLOR_MODE_COLOR).build());
    }
}
