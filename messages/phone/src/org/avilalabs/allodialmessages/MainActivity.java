package org.avilalabs.allodialmessages;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsets;
import android.view.WindowInsetsAnimation;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.BackEvent;
import android.window.OnBackAnimationCallback;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;

/** Holds the pages, and asks the program again and again what is new. */
public final class MainActivity extends Activity {
    interface Job<T> { T run() throws Core.Problem; }

    private static final int PICK = 7;
    /** Commands run one after the other, away from the screen. Pictures have a thread of their own. */
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    static final ExecutorService PICTURES = Executors.newSingleThreadExecutor();

    final Handler main = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Page> pages = new ArrayDeque<>();
    private final ArrayDeque<Layer> layers = new ArrayDeque<>();
    private FrameLayout root, over;
    private View shade;
    private TextView said;
    private Device device;
    private Banner banner;
    private JSONObject state = new JSONObject();
    private volatile Thread watch;
    private Consumer<List<Uri>> picked;
    private Runnable allowed;
    private String without = "";
    private Insets bars = Insets.NONE;
    private int keys;
    private boolean keysMove, armed;
    /** What the keyboard of the phone takes, and what the one of the app does. */
    private int theirs, own, under;
    private boolean theirsMove, ownMoves, low;
    Board board;
    /** The page that is going away. */
    private Page leaving;
    /** 0 when the page in front covers all, and 1 when it is out of sight at the side. */
    private final Spring slide = new Spring(0, .0006f, this::slid);
    private final Map<Integer, Integer> unread = new HashMap<>(), mentions = new HashMap<>();
    private final java.util.Set<String> asked = new java.util.HashSet<>();
    private Object backs;
    private android.content.SharedPreferences kept;
    private Guard guard;
    private CallStrip strip;
    /** When the app was left, in milliseconds since the phone began. 0 if it is only starting. */
    private long left;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        kept = getSharedPreferences("settings", MODE_PRIVATE);
        begin(b);
        getWindow().setDecorFitsSystemWindows(false);
        slide.like(.36f, 1);
        root = new FrameLayout(this);
        over = new FrameLayout(this);
        shade = new View(this);
        shade.setBackgroundColor(0xff000000);
        shade.setVisibility(View.GONE);
        root.setBackgroundColor(getColor(R.color.main));
        root.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            bars = strip.under(in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()));
            board.bars(bars);
            if (!theirsMove) theirs = in.getInsets(WindowInsets.Type.ime()).bottom;
            moved(true);
            return WindowInsets.CONSUMED;
        });
        root.setWindowInsetsAnimationCallback(new WindowInsetsAnimation.Callback(
            WindowInsetsAnimation.Callback.DISPATCH_MODE_STOP) {
            @Override public void onPrepare(WindowInsetsAnimation a) {
                if ((a.getTypeMask() & WindowInsets.Type.ime()) != 0) theirsMove = keysMove = true;
            }

            @Override public WindowInsets onProgress(WindowInsets in, List<WindowInsetsAnimation> all) {
                theirs = in.getInsets(WindowInsets.Type.ime()).bottom;
                moved(false);
                return in;
            }

            @Override public void onEnd(WindowInsetsAnimation a) {
                if ((a.getTypeMask() & WindowInsets.Type.ime()) == 0) return;
                theirsMove = false;
                WindowInsets in = root.getRootWindowInsets();
                if (in != null) theirs = in.getInsets(WindowInsets.Type.ime()).bottom;
                moved(false);
            }
        });
        root.addView(shade);
        root.addView(over);
        strip = new CallStrip(this);
        root.addView(strip);
        board = new Board(this);
        root.addView(board.box, board.place());
        setContentView(root);
        guard();
        // The first page is there at once, and its rows come with the notes.
        if (kept("ready", false)) push(new People(this));
    }

    /** The notes are opened while the first page is made. */
    private void begin(Bundle b) {
        String[] was = b == null ? null : b.getStringArray("pages");
        // The names of the days and the like are read by the first one who asks. That can happen beside the rest.
        PICTURES.execute(() -> {
            Talk.hands(this);
            for (long ago : new long[] {0, 86400, 3 * 86400, 30 * 86400}) Talk.when(this, System.currentTimeMillis() / 1000 - ago);
        });
        act(() -> {
            Core.open(this);
            return Core.json("state");
        }, s -> {
            state = s;
            boolean ready = s.optBoolean("ready"), front = pages.peek() instanceof People;
            if (ready != kept("ready", false)) keep("ready", ready);
            if (!ready || !front) only(ready ? new People(this) : new Start(this));
            fresh(s);
            // Android builds everything anew when the theme changes, and ends the app when it needs the room. It goes on
            // where it was.
            if (was != null && ready) for (String t : was) {
                Page p = again(t, s);
                if (p != null) push(p);
            }
            finish(true);
            told(getIntent());
            reportFullyDrawn();
        });
    }

    private Page again(String tag, JSONObject s) {
        String[] t = tag.split(":");
        int n = t.length > 1 ? Integer.parseInt(t[1]) : 0;
        if (n > 0 && Person.find(s, n) == null) return null;
        return switch (t[0]) {
            case "talk" -> new Talk(this, n, t.length > 2 ? t[2] : "");
            case "person" -> new Person(this, n);
            case "group" -> new Group(this, n);
            case "find" -> new Find(this, n);
            case "add" -> new Add(this);
            case "new-group" -> new GroupNew(this);
            case "settings" -> new Settings(this);
            case "keyboard" -> new Keyboard(this);
            case "offer-try" -> new Offer(this);
            case "offer-other" -> new Offer(this, Offer.OTHER);
            case "offer-steps" -> new Offer(this, Offer.STEPS);
            case "offer-done" -> new Offer(this, Offer.DONE);
            case "storage" -> new Storage(this, n);
            case "calls" -> new Recent(this);
            default -> null;
        };
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        ArrayList<String> all = new ArrayList<>();
        for (var i = pages.descendingIterator(); i.hasNext();) {
            String t = i.next().tag();
            if (t != null) all.add(t);
        }
        b.putStringArray("pages", all.toArray(new String[0]));
    }

    // -- who may look

    boolean kept(String what, boolean otherwise) { return kept.getBoolean(what, otherwise); }

    String kept(String what, String otherwise) { return kept.getString(what, otherwise); }

    void keep(String what, String is) { kept.edit().putString(what, is).apply(); }

    void keep(String what, boolean is) {
        kept.edit().putBoolean(what, is).apply();
        cover();
    }

    int number(String what, int otherwise) { return kept.getInt(what, otherwise); }

    void number(String what, int otherwise, int now) { if (kept.getInt(what, otherwise) != now) kept.edit().putInt(what, now).apply(); }

    /** The app lock, if somebody wants it, on the way in and after a minute away. Choosing a photo in between doesn't count. */
    private void guard() {
        if (guard != null || !kept("lock", false) || !Guard.can(this)
            || left > 0 && android.os.SystemClock.elapsedRealtime() - left < 60_000) return;
        guard = new Guard(this, () -> {
            guard = null;
            cover();
        });
        guard.fit(bars);
        hideKeys();
        root.addView(guard, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        cover();
    }

    /**
     * Whether pictures of the screen can be taken. Never of a page that shows the words of a key, except in a build for testing, which has none
     * that matter.
     */
    void hide() {
        Page p = pages.peek();
        boolean tests = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0, words = p != null && p.secret() || device != null;
        if (words && !tests || !kept("shots", true)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        // What is locked isn't in the list of apps either.
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!kept("lock", false));
    }

    @Override public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        board.focus(has);
        if (has && front() instanceof Keyboard k) k.fresh();
        // Android writes down what was chosen a moment after its list has gone.
        if (has && front() instanceof Offer o) {
            o.fresh();
            main.postDelayed(() -> { if (front() == o) o.fresh(); }, 500);
        }
    }

    @Override protected void onStart() {
        super.onStart();
        guard();
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        Calls.leave(strip);
        board.end();
    }

    @Override protected void onStop() {
        super.onStop();
        if (guard == null) left = android.os.SystemClock.elapsedRealtime();
    }

    /** The conversation that a notification was about. */
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        // One that is being built anew hears this before it has its notes. It is read when they are there.
        if (state.has("ready")) told(i);
        else setIntent(i);
    }

    private void told(Intent i) {
        String link = Link.tapped(i);
        if (link != null) {
            if (front() instanceof Start s) s.brought(link);
            else if (state.optBoolean("ready")) {
                while (!layers.isEmpty()) layers.peek().back();
                only(new People(this));
                Add a = new Add(this);
                push(a);
                a.brought(link);
            }
            return;
        }
        boolean listed = i.getComponent() != null && i.getComponent().getClassName().endsWith(".KeyboardPage");
        if ((listed || i.getBooleanExtra("keyboard", false)) && state.optBoolean("ready")) {
            i.removeExtra("keyboard");
            i.setClass(this, MainActivity.class);
            keyboard();
            if (front() instanceof Keyboard k) k.outside = true;
        }
        int n = i.getIntExtra("n", 0);
        boolean plays = i.getBooleanExtra("play", false);
        i.removeExtra("n");
        i.removeExtra("play");
        if (n == 0 || Person.find(state, n) == null) return;
        if (plays && front() instanceof GamePage g && g.shows(n)) return;
        if (!(front() instanceof Talk t && t.n == n)) {
            while (!layers.isEmpty()) layers.peek().back();
            only(new People(this));
            push(new Talk(this, n));
        }
        if (plays) plays(n);
        if (Calls.speaks(n) && front() instanceof Talk t) main.postDelayed(() -> { if (front() == t) t.speak(); }, 400);
    }

    /** From a call: the game that is going on with them, or all of them to choose from. */
    private void plays(int n) {
        act(() -> Core.json("talk", n), c -> {
            if (!(front() instanceof Talk t && t.n == n)) return;
            JSONArray all = c.optJSONArray("entries");
            JSONObject on = null;
            for (int i = 0; all != null && i < all.length(); i++) {
                JSONObject e = all.optJSONObject(i);
                boolean goes = e.optString("kind").equals("game") && e.optInt("game") > 0 && !e.has("end") && !e.optBoolean("bad");
                if (goes && (on == null || e.optLong("at") >= on.optLong("at"))) on = e;
            }
            if (on == null) t.games();
            else push(new GamePage(this, n, on, t.name(), null));
        });
    }

    @Override protected void onResume() {
        super.onResume();
        Stay.front = true;
        strip.front(true);
        board.resume();
        Stay.begin(this);
        Ask.back(this);
        if (left > 0) act(() -> {
            Talk.hands(this);
            return 0;
        }, r -> { });
        hide();
        if (guard != null) main.post(() -> { if (guard != null) guard.ask(); });
        Thread t = new Thread(() -> {
            long version = Long.MAX_VALUE;
            boolean asked = false;
            while (watch == Thread.currentThread()) {
                try {
                    JSONObject s = Core.json("wait", version, 2000);
                    // Between two changes there is nothing to do, except when the device is asked for something.
                    long v = s.optLong("version", 0);
                    boolean asks = s.has("device");
                    if (v != version || asks != asked) main.post(() -> { if (watch != null) fresh(s); });
                    version = v;
                    asked = asks;
                    if (!s.optBoolean("ready")) Thread.sleep(300);
                } catch (Core.Problem | InterruptedException e) {
                    try { Thread.sleep(300); } catch (InterruptedException x) { return; }
                }
            }
        }, "watch");
        watch = t;
        t.start();
    }

    @Override protected void onPause() {
        super.onPause();
        Stay.front = false;
        strip.front(false);
        watch = null;
        board.pause();
        if (Build.VERSION.SDK_INT < 33 && kept("lock", false)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        for (Page p : pages) if (p instanceof Talk t) t.keepDraft();
        Voice.quiet();
    }

    void fresh(JSONObject s) {
        state = s;
        if (s.optBoolean("ready") && pages.peek() instanceof Start) {
            keep("ready", true);
            // From now on somebody can call, also if the app is put away now and not opened again.
            Stay.begin(this);
            only(new People(this));
        }
        else for (Page p : pages) p.update(s);
        JSONObject d = s.optJSONObject("device");
        if (d == null && device != null) {
            device.close();
            device = null;
        } else if (d != null) {
            if (device == null) device = new Device(this);
            device.show(d);
        }
        tellNew(s);
        cover();
    }

    /** Something came from somebody whose conversation isn't open. */
    private void tellNew(JSONObject s) {
        JSONArray all = s.optJSONArray("contacts");
        boolean first = unread.isEmpty();
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject p = all.optJSONObject(i);
            int n = p.optInt("n"), now = p.optInt("unread");
            Integer was = unread.put(n, now), named = mentions.put(n, p.optInt("mentions"));
            if (first || was == null || now <= was || Stay.silent(p, named) || p.optBoolean("mine")) continue;
            boolean open = false;
            Page x = pages.peek();
            open |= x instanceof Talk t && t.n == n || x instanceof GamePage g && g.shows(n, p.optString("last_id"));
            if (pages.peek() instanceof People && banner != null) {
                banner.close();
                banner = null;
            }
            if (open || pages.peek() instanceof People && layers.isEmpty() || device != null || guard != null) continue;
            if (banner != null && banner.say(p)) continue;
            if (banner != null) banner.close();
            banner = new Banner(this, p);
        }
        JSONArray invited = s.optJSONArray("invitations");
        for (int i = 0; invited != null && i < invited.length(); i++) {
            JSONObject x = invited.optJSONObject(i);
            if (!asked.add(x.optString("id")) || first || pages.peek() instanceof People && layers.isEmpty() || device != null || guard != null) continue;
            if (banner != null) banner.close();
            banner = new Banner(this, People.invitation(x));
        }
        if (first) unread.put(-1, 0);
    }

    JSONObject state() { return state; }

    // -- pages

    boolean deep() { return !pages.isEmpty(); }

    Page front() { return pages.peek(); }

    void push(Page p) {
        finish(true);
        hideKeys();
        Page before = pages.peek();
        p.view = p.make();
        p.view.setBackgroundColor(getColor(R.color.main));
        root.addView(p.view, root.indexOfChild(over),
            new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        pages.push(p);
        p.fit(bars, 0);
        p.update(state);
        cover();
        if (before == null) {
            slide.set(0);
            Look.rise(p.view, 0);
            p.settled();
            return;
        }
        if (p.enter(() -> ended(p))) {
            slide.set(0);
            before.view.setTranslationX(0);
            return;
        }
        under();
        slide.set(1);
        slide.go(0, 0, () -> finish(false));
    }

    /** A page that moves by itself has arrived, if nothing else happened in the meantime. */
    private void ended(Page p) { if (leaving == null && pages.peek() == p) finish(false); }

    /** What lies under the page in front comes to light, with a shade on it. */
    private void under() {
        if (pages.size() < 2 && leaving == null) return;
        Page top = leaving != null ? leaving : pages.peek();
        View v = below().view;
        v.setVisibility(View.VISIBLE);
        root.removeView(shade);
        root.addView(shade, root.indexOfChild(top.view));
        shade.setVisibility(View.VISIBLE);
    }

    private Page below() {
        if (leaving != null) return pages.peek();
        var i = pages.iterator();
        i.next();
        return i.next();
    }

    private void slid(float at) {
        if (pages.isEmpty() || (leaving == null && pages.size() < 2)) return;
        float w = root.getWidth() == 0 ? getResources().getDisplayMetrics().widthPixels : root.getWidth();
        int way = root.getLayoutDirection() == View.LAYOUT_DIRECTION_RTL ? -1 : 1;
        (leaving != null ? leaving : pages.peek()).view.setTranslationX(way * at * w);
        below().view.setTranslationX(-way * (1 - at) * w * .27f);
        shade.setAlpha((1 - at) * (Look.light(this) ? .1f : .45f));
    }

    /** The end of a change between two pages, now. */
    private void finish(boolean now) {
        if (now) slide.halt();
        Page old = leaving;
        if (old != null) {
            leaving = null;
            root.removeView(old.view);
        }
        if (swapped != null) {
            root.removeView(swapped.view);
            swapped = null;
        }
        shade.setVisibility(View.GONE);
        Page top = pages.peek();
        if (top == null) return;
        top.view.setTranslationX(0);
        for (Page p : pages) if (p != top) p.view.setVisibility(View.GONE);
        top.settled();
    }

    void pop() {
        if (pages.size() < 2) return;
        hideKeys();
        float at = slide.now();
        if (leaving != null) {
            finish(true);
            at = 0;
        }
        slide.halt();
        Page p = pages.pop();
        leaving = p;
        p.gone();
        Page now = pages.peek();
        under();
        now.fit(bars, keys);
        now.update(state);
        cover();
        if (p.leave(() -> { if (leaving == p) finish(false); })) {
            slide.set(0);
            shade.setVisibility(View.GONE);
            p.view.setTranslationX(0);
            now.view.setTranslationX(0);
            return;
        }
        slide.set(Math.min(at, .9f));
        slide.go(1, Math.max(0, slide.speed()), () -> finish(false));
    }

    /** Goes on to this one, and the way back leads to the one before. */
    void swap(Page p) {
        finish(true);
        if (pages.size() < 2) {
            push(p);
            return;
        }
        Page old = pages.peek();
        push(p);
        pages.remove(old);
        old.gone();
        swapped = old;
    }

    private Page swapped;

    /** Leaves everything and begins with this one. */
    void only(Page p) {
        finish(true);
        while (!pages.isEmpty()) {
            Page old = pages.pop();
            old.gone();
            root.removeView(old.view);
        }
        push(p);
    }

    // -- back

    /** What would go away first. */
    private Layer first() {
        if (board.up()) return board;
        if (device != null) return device;
        if (!layers.isEmpty()) return layers.peek();
        return pages.isEmpty() ? null : pages.peek().layer();
    }

    void back() {
        if (guard != null) {
            moveTaskToBack(true);
            return;
        }
        Layer l = first();
        // Somebody came for its settings from another app, and goes back there.
        if (l == null && front() instanceof Keyboard k && k.outside) {
            k.outside = false;
            moveTaskToBack(true);
            pop();
        } else if (l != null) l.back();
        else if (pages.size() > 1) pop();
        else moveTaskToBack(true);
        arm();
    }

    @Override public void onBackPressed() { back(); }

    /** The system asks for the gesture only while there is something here to go back to. Otherwise it shows the home screen behind. */
    void arm() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean want = guard == null && (first() != null || pages.size() > 1);
        if (want == armed) return;
        armed = want;
        if (backs == null) backs = Build.VERSION.SDK_INT >= 34 ? Backs.follow(this) : (OnBackInvokedCallback) this::back;
        OnBackInvokedDispatcher d = getOnBackInvokedDispatcher();
        if (want) d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) backs);
        else d.unregisterOnBackInvokedCallback((OnBackInvokedCallback) backs);
    }

    /** Only loaded where the system has it. */
    @android.annotation.TargetApi(34) private static final class Backs {
        static OnBackInvokedCallback follow(MainActivity on) {
            return new OnBackAnimationCallback() {
                @Override public void onBackStarted(BackEvent e) { on.backAt(e.getProgress()); }
                @Override public void onBackProgressed(BackEvent e) { on.backAt(e.getProgress()); }
                @Override public void onBackCancelled() { on.backOff(); }
                @Override public void onBackInvoked() { on.back(); }
            };
        }
    }

    private void backAt(float p) {
        if (!Look.moves() || guard != null) return;
        Layer l = first();
        if (l != null) l.backAt(p);
        else if (pages.size() > 1 && leaving == null) {
            if (pages.peek().follow(p)) {
                below().view.setTranslationX(0);
                below().view.setVisibility(View.VISIBLE);
                return;
            }
            under();
            // The page gives way less and less, so it is clear that letting go decides.
            slide.set(.42f * (1 - (1 - p) * (1 - p)));
        }
    }

    private void backOff() {
        Layer l = first();
        if (l != null) l.backOff();
        else if (pages.size() > 1 && leaving == null) {
            Page p = pages.peek();
            if (slide.now() == 0) p.unfollow(() -> ended(p));
            else slide.go(0, 0, () -> finish(false));
        }
    }

    // -- what lies over the pages

    void open(Layer l, View v) {
        layers.push(l);
        over.addView(v, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        l.fit(bars, keys);
        cover();
    }

    void closed(Layer l) {
        layers.remove(l);
        cover();
    }

    void refuse() { act(() -> Core.json("refuse"), this::fresh); }

    /** What lies under something else is left out when the screen is read aloud. */
    void cover() {
        boolean free = layers.isEmpty() && device == null && guard == null;
        over.setImportantForAccessibility(guard == null ? View.IMPORTANT_FOR_ACCESSIBILITY_AUTO : View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        hide();
        for (Page p : pages) p.view.setImportantForAccessibility(free && p == pages.peek()
            ? View.IMPORTANT_FOR_ACCESSIBILITY_AUTO : View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        arm();
    }

    FrameLayout over() { return over; }

    FrameLayout root() { return root; }

    Insets bars() { return bars; }

    int keys() { return keys; }

    private void fit(boolean all) {
        // A keyboard for a sheet is none of the page's business. The page stays down until it is one for itself.
        if (!layers.isEmpty()) low = true;
        else if (keys == 0 || board.up()) low = false;
        under = low ? Math.min(under, keys) : keys;
        for (Page p : pages) if (all || p == pages.peek()) p.fit(bars, p == pages.peek() ? under : 0);
        for (Layer l : layers) l.fit(bars, keys);
        if (device != null) device.fit(bars, keys);
        if (guard != null) guard.fit(bars);
    }

    /** The keyboard of the app is so high now. */
    void lifted(int high, boolean moving) {
        own = high;
        ownMoves = moving;
        moved(false);
    }

    private void moved(boolean all) {
        keys = Math.max(theirs, own);
        keysMove = theirsMove || ownMoves;
        fit(all);
        board.phones(theirs, theirsMove);
    }

    /** Its settings, for whoever held the comma. */
    void keyboard() {
        while (!layers.isEmpty()) layers.peek().back();
        if (!(front() instanceof Keyboard)) push(new Keyboard(this));
    }

    void hideKeys() {
        board.hide();
        View f = getCurrentFocus();
        if (f == null) return;
        f.clearFocus();
        getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(f.getWindowToken(), 0);
    }

    /** The keyboard goes, and the place where one writes stays where it is. */
    void dropKeys() {
        board.hide();
        View f = getCurrentFocus();
        if (f != null) getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(f.getWindowToken(), 0);
    }

    /** Whether the keyboard is on its way. */
    boolean keysMove() { return keysMove; }

    void showKeys(View to) {
        to.requestFocus();
        if (to instanceof Field f && board.show(f)) return;
        getSystemService(android.view.inputmethod.InputMethodManager.class).showSoftInput(to, 0);
    }

    // -- work

    /** Does something away from the screen and comes back with it. What goes wrong is said in words. */
    <T> void act(Job<T> job, Consumer<T> then) { act(job, then, this::tell); }

    /** `wrong` gets the reason why it didn't work. */
    <T> void act(Job<T> job, Consumer<T> then, Consumer<String> wrong) {
        WORK.execute(() -> {
            try {
                T t = job.run();
                main.post(() -> { if (!isDestroyed()) then.accept(t); });
            } catch (Core.Problem e) {
                main.post(() -> { if (!isDestroyed()) wrong.accept(e.getMessage()); });
            }
        });
    }

    void command(Object... args) { act(() -> Core.run(args), r -> { }); }

    void tell(String words) {
        if (said != null) over.removeView(said);
        TextView t = Look.text(this, words, 15, R.color.main);
        t.setBackground(Look.round(getColor(R.color.ink), Look.dp(this, 18)));
        int side = Look.dp(this, 18), up = Look.dp(this, 12);
        t.setPadding(side, up, side, up);
        t.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        p.setMargins(side, up, side, Look.dp(this, 76) + Math.max(bars.bottom, keys));
        over.addView(t, p);
        said = t;
        Look.rise(t, 10);
        Runnable away = () -> t.animate().alpha(0).translationY(Look.dp(this, 8)).setDuration(Look.moves() ? Look.SHORT : 0)
            .withEndAction(() -> over.removeView(t));
        t.setOnClickListener(v -> away.run());
        main.postDelayed(away, 2500 + 60L * words.length());
    }

    // -- other parts of the phone

    void pick(Intent i, Consumer<Uri> then) { pickAll(i, l -> then.accept(l.get(0))); }

    void pickAll(Intent i, Consumer<List<Uri>> then) {
        picked = then;
        try {
            startActivityForResult(i, PICK);
        } catch (android.content.ActivityNotFoundException e) {
            tell("No app on this phone can choose files.");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == Signer.ASK) {
            Signer.back(this, result, data);
            return;
        }
        Consumer<List<Uri>> then = picked;
        picked = null;
        if (request != PICK || result != RESULT_OK || data == null) return;
        ArrayList<Uri> all = new ArrayList<>();
        android.content.ClipData c = data.getClipData();
        for (int i = 0; c != null && i < c.getItemCount(); i++) if (c.getItemAt(i).getUri() != null) all.add(c.getItemAt(i).getUri());
        if (all.isEmpty() && data.getData() != null) all.add(data.getData());
        if (all.isEmpty()) return;
        if (then != null) then.accept(all);
        else tell("Android closed this screen. Choose the file again.");
    }

    void camera(Runnable then) {
        allow(android.Manifest.permission.CAMERA, then, "No camera access. You can send an invitation instead.");
    }

    void allow(String what, Runnable then, String without) { allow(new String[] {what}, false, then, without); }

    /** One of them is enough. `again` asks although it has one, since Android can give the app more of them. */
    void allow(String[] what, boolean again, Runnable then, String without) {
        if (!again) for (String s : what) if (checkSelfPermission(s) == PackageManager.PERMISSION_GRANTED) {
            then.run();
            return;
        }
        allowed = then;
        this.without = without;
        requestPermissions(what, PICK);
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        Runnable then = allowed;
        allowed = null;
        boolean one = false;
        for (int r : results) one |= r == PackageManager.PERMISSION_GRANTED;
        if (one && then != null) then.run();
        else tell(without);
    }
}
