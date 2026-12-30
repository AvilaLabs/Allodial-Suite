package org.avilalabs.allodialmessages;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import org.json.JSONObject;

/** One game on the whole screen. It grows out of its card and goes back into it. */
final class GamePage extends Page {
    private final int n;
    private final String who;
    private JSONObject e;
    private GameCard card;
    private GameView board;
    private Show show;
    private Tones tones;
    private Grow root;
    private FrameLayout place;
    private LinearLayout tools, foot;
    private TextView title, score, status, more;
    private Party party;
    private boolean asking, again, first = true, leaving;
    /** I have played, and whether I touched the screen after that. */
    private boolean moved, stays;
    private final Runnable home = this::home;
    /** What was cheered for already. */
    private String cheered = "";

    GamePage(MainActivity on, int n, JSONObject e, String who, GameCard card) {
        super(on);
        this.n = n;
        this.e = e;
        this.who = who;
        this.card = card;
    }

    static boolean sounds(Context on) { return on.getSharedPreferences("games", 0).getBoolean("sounds", true); }

    static boolean feels(Context on) { return on.getSharedPreferences("games", 0).getBoolean("feels", true); }

    private String id() { return e.optString("id"); }

    /** This is what somebody would be told about. */
    boolean shows(int n, String id) { return this.n == n && id().equals(id); }

    /** Whether this is a game with them that goes on. */
    boolean shows(int n) { return this.n == n && !Games.over(e); }

    @Override View make() {
        root = new Grow(on);
        LinearLayout c = Look.column(on);
        c.setClipChildren(false);
        LinearLayout top = Look.row(on);
        top.setPadding(Look.dp(on, 8), Look.dp(on, 6), Look.dp(on, 8), 0);
        int button = Look.dp(on, 48);
        top.addView(Look.button(on, R.drawable.i_back, on.getColor(R.color.ink), "Back", on::back), new LinearLayout.LayoutParams(button, button));
        LinearLayout names = Look.column(on);
        title = Look.weight(Look.text(on, Games.name(e.optInt("game")), 17, R.color.ink), 550);
        score = Look.text(on, "", 13, R.color.dim);
        for (TextView t : new TextView[] {title, score}) {
            t.setGravity(Gravity.CENTER);
            t.setSingleLine();
            Look.add(names, t, 0);
        }
        Look.add(top, names, 0, 0, 1);
        top.addView(Look.button(on, R.drawable.i_more, on.getColor(R.color.ink), "More", this::menu), new LinearLayout.LayoutParams(button, button));
        c.addView(top);
        place = new FrameLayout(on);
        place.setClipChildren(false);
        board = Games.view(on, e.optInt("game"));
        board.live = true;
        board.who = who;
        board.tones = tones = new Tones(on);
        board.out = this::play;
        board.changed = this::tools;
        place.addView(board);
        place.addOnLayoutChangeListener((v, a, t, r, b, oa, ot, or, ob) -> size(r - a, b - t));
        LinearLayout body = Look.column(on);
        body.setClipChildren(false);
        body.addView(place, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        c.addView(body, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        LinearLayout foot = Look.column(on);
        int side = Look.dp(on, 20);
        foot.setPadding(side, Look.dp(on, 4), side, Look.dp(on, 14));
        status = Look.weight(Look.text(on, "", 24, R.color.ink), 380);
        status.setLetterSpacing(-.02f);
        more = Look.text(on, "", 14, R.color.mid);
        // Its place stays, or the board would jump when it says something.
        more.setMinLines(1);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        for (TextView t : new TextView[] {status, more}) {
            t.setGravity(Gravity.CENTER);
            Look.add(foot, t, 0);
        }
        tools = Look.row(on);
        tools.setGravity(Gravity.CENTER);
        tools.setMinimumHeight(Look.dp(on, 64));
        tools.setPadding(0, Look.dp(on, 10), 0, 0);
        foot.addView(tools);
        if (board.whole()) under(foot);
        else {
            body.addView(foot);
            body.addOnLayoutChangeListener((v, a, t, r, b, oa, ot, or, ob) -> turn(body, foot, r - a, b - t));
        }
        root.addView(c);
        party = new Party(on);
        root.addView(party);
        root.setClickable(true);
        show = new Show(on, board, this::seen);
        show.begun = this::words;
        show.set(n, e, e.optInt("seen"));
        words();
        board.hurry = () -> show.skip();
        board.setOnClickListener(v -> show.skip());
        root.setOnClickListener(v -> show.skip());
        root.touched = () -> {
            if (moved) stays = true;
            root.removeCallbacks(home);
        };
        return root;
    }

    /** Puts the words and buttons over the lower end of a board that takes all the room, or beside it if there is little height. */
    private void under(LinearLayout foot) {
        this.foot = foot;
        place.addView(foot, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        foot.addOnLayoutChangeListener((v, a, t, r, b, oa, ot, or, ob) -> {
            if (board.foot == b - t) return;
            board.foot = b - t;
            board.wake();
        });
    }

    /** A phone that lies on its side has little height, so the words and buttons stand beside the board. */
    private void turn(LinearLayout body, View foot, int w, int h) {
        boolean lying = w > h * 1.15f;
        if (w <= 0 || h <= 0 || lying == (body.getOrientation() == LinearLayout.HORIZONTAL)) return;
        body.setOrientation(lying ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        place.setLayoutParams(new LinearLayout.LayoutParams(lying ? 0 : LayoutParams.MATCH_PARENT, lying ? LayoutParams.MATCH_PARENT : 0, 1));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(lying ? Look.dp(on, 320) : LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        p.gravity = lying ? Gravity.CENTER_VERTICAL : Gravity.TOP;
        foot.setLayoutParams(p);
        sides(foot, lying);
        body.post(body::requestLayout);
    }

    private void sides(View foot, boolean lying) {
        int side = Look.dp(on, lying ? 8 : 20);
        foot.setPadding(side, foot.getPaddingTop(), side, foot.getPaddingBottom());
    }

    private void size(int w, int h) {
        if (w <= 0 || h <= 0) return;
        if (foot != null) {
            boolean lying = w > h * 1.15f;
            FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) foot.getLayoutParams();
            int wide = lying ? Look.dp(on, 320) : LayoutParams.MATCH_PARENT;
            if (p.width == wide) return;
            p.width = wide;
            p.gravity = lying ? Gravity.END | Gravity.CENTER_VERTICAL : Gravity.BOTTOM;
            sides(foot, lying);
            foot.post(foot::requestLayout);
            return;
        }
        float high = board.high();
        int bw = Math.round(Math.min(w - 2 * board.margin(), h / high)), bh = Math.round(bw * high);
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) board.getLayoutParams();
        if (p.width == bw && p.height == bh) return;
        p.width = bw;
        p.height = bh;
        p.gravity = Gravity.CENTER;
        board.post(board::requestLayout);
    }

    // -- how it opens and closes

    /** Its small board, if it can be seen where the page would go. */
    private GameView small() {
        GameView small = card == null || !card.is(id()) ? null : card.board();
        return !Look.moves() || small == null || !small.isAttachedToWindow() ? null : small;
    }

    @Override boolean enter(Runnable then) {
        GameView small = small();
        if (small == null) return false;
        board.coverWith(small);
        root.open(small, board, then);
        return true;
    }

    @Override boolean follow(float p) {
        GameView small = small();
        if (small == null) return false;
        root.follow(small, board, p);
        return true;
    }

    @Override void unfollow(Runnable then) { root.back(then); }

    @Override boolean leave(Runnable then) {
        leaving = true;
        if (card == null && on.front() instanceof Talk t) card = t.shown(id());
        GameView small = small();
        if (small == null || !small.getGlobalVisibleRect(new Rect())) {
            root.whole();
            return false;
        }
        party.stop();
        root.close(small, board, then);
        return true;
    }

    @Override void gone() {
        leaving = true;
        tones.close();
        party.stop();
    }

    /** What goes from the place of the card to the whole screen, and back, and can turn around on the way. */
    private static final class Grow extends FrameLayout {
        private final Path path = new Path();
        private final RectF from = new RectF(), now = new RectF();
        private final MainActivity on;
        private Runnable touched = () -> { };
        private View small;
        private GameView board;
        private float at = 1;
        private ValueAnimator moving;

        Grow(MainActivity on) {
            super(on);
            this.on = on;
            setClipChildren(false);
        }

        @Override public boolean dispatchTouchEvent(android.view.MotionEvent m) {
            if (m.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) touched.run();
            return super.dispatchTouchEvent(m);
        }

        void open(GameView small, GameView board, Runnable then) {
            this.small = small;
            this.board = board;
            at = 0;
            setAlpha(0);
            getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
                private int waited;
                @Override public boolean onPreDraw() {
                    // The board gets its size a moment after the page has one.
                    if (board.getWidth() == 0 && waited++ < 6) return true;
                    getViewTreeObserver().removeOnPreDrawListener(this);
                    setAlpha(1);
                    move(1, then);
                    return true;
                }
            });
        }

        void close(GameView small, GameView board, Runnable then) {
            this.small = small;
            this.board = board;
            move(0, then);
        }

        /** The finger pulls it a little way back to its card. */
        void follow(GameView small, GameView board, float p) {
            if (moving != null) moving.cancel();
            this.small = small;
            this.board = board;
            small.setAlpha(0);
            put(1 - .3f * (1 - (1 - p) * (1 - p)));
        }

        void back(Runnable then) {
            if (small == null) then.run();
            else move(1, then);
        }

        /** There is no card to go back to. */
        void whole() {
            if (moving != null) moving.cancel();
            if (small == null) return;
            small.setAlpha(1);
            put(1);
        }

        private void move(float to, Runnable then) {
            if (moving != null) moving.cancel();
            small.setAlpha(0);
            moving = ValueAnimator.ofFloat(at, to);
            moving.setDuration(Math.round(90 + 250 * Math.abs(to - at)));
            moving.setInterpolator(new android.view.animation.PathInterpolator(.3f, .05f, .1f, 1));
            moving.addUpdateListener(a -> put((float) a.getAnimatedValue()));
            moving.addListener(new android.animation.AnimatorListenerAdapter() {
                private boolean stopped;
                @Override public void onAnimationCancel(android.animation.Animator a) { stopped = true; }
                @Override public void onAnimationEnd(android.animation.Animator a) {
                    if (stopped) return;
                    small.setAlpha(1);
                    if (then != null) then.run();
                }
            });
            put(at);
            moving.start();
        }

        private void put(float t) {
            at = t;
            int[] here = new int[2], there = new int[2];
            getLocationInWindow(here);
            small.getLocationInWindow(there);
            float x = there[0] - here[0], y = there[1] - here[1], r = GameView.mix(Look.dp(on, 22), 0, t);
            from.set(x, y, x + small.getWidth(), y + small.getHeight());
            now.set(from.left * (1 - t), from.top * (1 - t), GameView.mix(from.right, getWidth(), t), GameView.mix(from.bottom, getHeight(), t));
            path.rewind();
            path.addRoundRect(now, r, r, Path.Direction.CW);
            // The large board starts exactly over the small one.
            boolean lies = board.lies();
            RectF core = board.core();
            float scale = (lies ? small.getHeight() : small.getWidth()) / core.width();
            View v = board;
            board.setPivotX(core.centerX());
            board.setPivotY(core.centerY());
            float cx = core.centerX(), cy = core.centerY();
            while (v != this) {
                cx += v.getLeft();
                cy += v.getTop();
                v = (View) v.getParent();
            }
            float s = GameView.mix(scale, 1, t);
            board.setScaleX(s);
            board.setScaleY(s);
            board.setRotation(lies ? -90 * (1 - t) : 0);
            board.setTranslationX((from.centerX() - cx) * (1 - t));
            board.setTranslationY((from.centerY() - cy) * (1 - t));
            android.view.ViewGroup c = (android.view.ViewGroup) getChildAt(0);
            for (int i = 0; i < c.getChildCount(); i++)
                if (c.getChildAt(i) != board.getParent()) c.getChildAt(i).setAlpha(GameView.smooth(t * 2 - 1));
            android.view.ViewGroup o = (android.view.ViewGroup) board.getParent();
            for (int i = 0; i < o.getChildCount(); i++) if (o.getChildAt(i) != board) o.getChildAt(i).setAlpha(GameView.smooth(t * 2 - 1));
            invalidate();
        }

        @Override public void draw(Canvas c) {
            if (at >= 1) {
                super.draw(c);
                return;
            }
            // What lies behind steps back, as it does under every other page.
            c.drawColor(Math.round(255 * (Look.light(on) ? .1f : .45f) * at) << 24);
            c.save();
            c.clipPath(path);
            super.draw(c);
            c.restore();
        }
    }

    // -- what happens in the game

    @Override void update(JSONObject s) {
        if (first) {
            first = false;
            return;
        }
        if (asking) {
            again = true;
            return;
        }
        asking = true;
        on.act(() -> {
            try {
                return Core.json("one", n, id());
            } catch (Core.Problem x) {
                return new JSONObject();
            }
        }, t -> {
            asking = false;
            if (t.has("entries") && !leaving) {
                e = t.optJSONArray("entries").optJSONObject(0);
                show.set(n, e, e.optInt("seen"));
                if (!show.busy()) words();
            }
            if (again) {
                again = false;
                update(on.state());
            }
        });
    }

    private void play(String move) {
        String[] round = move.split("\\|");
        if (round[0].equals("found")) {
            on.command("found", n, id(), round[1]);
            return;
        }
        if (round[0].equals("shot")) {
            // It flies first. Whether it is noted in time is for the rules.
            on.act(() -> {
                Step.Track t = new Step.Track(Core.run("try", n, id(), round[1] + round[2]));
                on.main.post(() -> board.fly(t));
                return Core.run("found", n, id(), round[2]);
            }, r -> { });
            return;
        }
        on.act(() -> {
            try {
                if (round[0].equals("over")) return Core.run("round-over");
                if (round[0].equals("round")) return Core.run("round", n, id());
                if (!move.isEmpty() && Games.flies(e.optInt("game"))) {
                    Step.Track t = new Step.Track(Core.run("try", n, id(), move));
                    on.main.post(() -> board.fly(t));
                }
                return Core.run(move.startsWith("hide") ? "hide" : "play", n, id(), move.replace("hide", ""));
            } catch (Core.Problem x) {
                on.main.post(show::refused);
                throw x;
            }
        }, r -> {
            moved = true;
            stays = false;
            update(on.state());
        });
    }

    /** After my move there is nothing more to do here, so it goes back to the conversation, unless somebody touches the board. */
    private void home() {
        // During a call both stay at the board.
        if (CallFaces.playing() || !moved || stays || leaving || show.busy() || Games.over(e) || e.optBoolean("turn") || on.front() != this) return;
        on.back();
    }

    private void seen() {
        words();
        if (leaving) return;
        root.removeCallbacks(home);
        if (moved && !stays) root.postDelayed(home, Look.moves() && board.note().isEmpty() ? 900 : 2400);
        if (e.optInt("seen") < e.optInt("steps") || e.optInt("steps") == 0) on.command("watched", n, id());
        on.command("looked", n);
        if (Games.over(e) && !cheered.equals(id())) {
            boolean fresh = e.optInt("seen") < e.optInt("steps") || !cheered.isEmpty();
            cheered = id();
            if (fresh) cheer();
        } else if (!Games.over(e)) cheered = "-";
    }

    private void cheer() {
        boolean won = Games.won(e);
        board.sound(won ? Tones.WIN : Tones.LOSE, .55f, 1);
        board.feel(true);
        if (won) party.go();
        if (!Look.moves()) return;
        status.setScaleX(.7f);
        status.setScaleY(.7f);
        status.animate().scaleX(1).scaleY(1).setDuration(420).setInterpolator(new android.view.animation.OvershootInterpolator(2.2f));
    }

    private void words() {
        int[] s = Games.score(e);
        // The score must not tell how it ends before the last move was seen.
        if (show != null && show.busy() && Games.over(e) && e.optInt("seen") < e.optInt("steps")) {
            int i = Games.won(e) ? 1 : e.optString("end").equals("lost") ? 0 : 2;
            s[i] = Math.max(0, s[i] - 1);
        }
        score.setText("You " + s[1] + "  :  " + s[0] + " " + who);
        if (show != null && show.busy()) {
            tools.removeAllViews();
            more.setText("");
            if (show.theirs) status.setText(who + " plays");
            else status.setText("You play");
            status.setTextColor(on.getColor(R.color.ink));
            return;
        }
        String now = Games.status(e, who), why = Games.more(e, who);
        if (why.isEmpty()) why = board.note();
        if (!now.contentEquals(status.getText())) {
            status.setText(now);
            Look.rise(status, 6);
        }
        status.setTextColor(on.getColor(e.optBoolean("turn") || Games.won(e) ? R.color.accent : R.color.ink));
        more.setText(e.optBoolean("bad") ? "Their phone sent a move that the rules don't allow. It doesn't count." : why);
        more.setVisibility(more.length() == 0 ? View.INVISIBLE : View.VISIBLE);
        tools();
    }

    /** The buttons under the board. */
    private void tools() {
        tools.removeAllViews();
        if (foot != null) foot.setVisibility(board.alone() ? View.INVISIBLE : View.VISIBLE);
        if (show.busy()) return;
        if (Games.over(e)) {
            add(Look.pill(on, Look.FULL, "Rematch", this::rematch));
            if (Games.won(e)) add(Look.pill(on, Look.SOFT, "Send a picture", this::picture));
        } else board.tools(this::add);
    }

    private void add(View v) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        p.setMargins(Look.dp(on, 5), 0, Look.dp(on, 5), 0);
        tools.addView(v, p);
    }

    /** Whoever began doesn't begin again. */
    private void rematch() {
        int begins = e.optBoolean("first") ? 0 : 1;
        start(on, n, e.optInt("game"), begins, who, x -> {
            e = x;
            card = null;
            party.stop();
            cheered = "-";
            if (Look.moves()) {
                board.setAlpha(0);
                board.setScaleX(.94f);
                board.setScaleY(.94f);
                board.animate().alpha(1).scaleX(1).scaleY(1).setDuration(220).setInterpolator(Look.EASE);
            }
            show = new Show(on, board, this::seen);
            show.begun = this::words;
            show.set(n, e, 0);
        });
    }

    /** The board only opens if there is something to do on it. Otherwise the game is a message like any other. */
    static void begun(MainActivity on, Talk talk, JSONObject e) {
        if (e.optBoolean("turn") || CallFaces.playing()) on.push(new GamePage(on, talk.n, e, talk.name(), null));
        else talk.newest();
    }

    /** Starts one and gives what is known about it. */
    static void start(MainActivity on, int n, int kind, int begins, String who, java.util.function.Consumer<JSONObject> then) {
        on.act(() -> {
            String id = Core.json("game", n, kind, begins).optString("id");
            return Core.json("one", n, id).optJSONArray("entries").optJSONObject(0);
        }, then);
    }

    private void menu() {
        Sheet s = new Sheet(on, null);
        s.line("How to play", () -> {
            Sheet h = new Sheet(on, Games.name(e.optInt("game")));
            for (String l : Games.how(e.optInt("game"))) Look.add(h.in, Look.text(on, l, 16, R.color.mid), 12);
        });
        if (e.optInt("steps") > e.optInt("from") && !Games.rounds(e.optInt("game")) && !show.busy() && !e.optString("why").equals("gave-up")) s.line("Show the last move again", show::again);
        var kept = on.getSharedPreferences("games", 0);
        s.line(sounds(on) ? "Turn sounds off" : "Turn sounds on", () -> kept.edit().putBoolean("sounds", !sounds(on)).apply());
        s.line(feels(on) ? "Turn vibration off" : "Turn vibration on", () -> kept.edit().putBoolean("feels", !feels(on)).apply());
        if (!Games.over(e)) s.line("Give up", () -> {
            Sheet g = new Sheet(on, "Give up?");
            Look.add(g.in, Look.text(on, who + " wins this game then.", 16, R.color.mid), 8);
            Look.add(g.in, Look.pill(on, Look.FULL, "Give up", () -> {
                g.close();
                play("");
            }), 18);
            Look.add(g.in, Look.pill(on, Look.PLAIN, "Keep playing", g::close), 6);
        });
    }

    // -- something to send

    /** The board as it is, with who won, as a picture in the conversation. */
    private void picture() {
        int w = 1080, side = 90;
        String name = on.state().optString("name");
        board.picture(name.isEmpty() ? "I" : name);
        float high = board.high();
        int bw = Math.round(Math.min(w - 2f * side, 1250 / high)), bh = Math.round(bw * high), h = bh + side * 2 + 300;
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(on.getColor(R.color.main));
        c.save();
        c.translate((w - bw) / 2f, side);
        c.scale((float) bw / board.getWidth(), (float) bw / board.getWidth());
        board.paint(c);
        board.picture(null);
        c.restore();
        int[] s = Games.score(e);
        android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        p.setTypeface(status.getTypeface());
        p.setTextAlign(android.graphics.Paint.Align.CENTER);
        p.setFontVariationSettings("'wght' 330");
        p.setColor(on.getColor(R.color.accent));
        p.setTextSize(92);
        p.setLetterSpacing(-.02f);
        // Both see the same picture, so it says it for both.
        c.drawText((name.isEmpty() ? "I" : name) + " won", w / 2f, bh + side + 170, p);
        p.setColor(on.getColor(R.color.dim));
        p.setTextSize(44);
        p.setLetterSpacing(0);
        c.drawText(Games.name(e.optInt("game")) + ", " + s[1] + " : " + s[0], w / 2f, bh + side + 240, p);
        ByteArrayOutputStream large = new ByteArrayOutputStream(), small = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 88, large);
        Bitmap little = Bitmap.createScaledBitmap(b, 200, 200 * h / w, true);
        for (int q = 60; q >= 20; q -= 10) {
            small.reset();
            little.compress(Bitmap.CompressFormat.JPEG, q, small);
            if (small.size() <= 11000) break;
        }
        if (small.size() > 12000) small.reset();
        on.act(() -> Core.run("file", n, "game.jpg", large.toByteArray(), w, h, small.toByteArray(), "", 0, 0), r ->
            on.tell("Sent to " + who + "."));
    }
}
