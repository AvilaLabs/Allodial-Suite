package org.avilalabs.allodialmessages;

import android.content.Intent;
import android.graphics.Insets;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * What opens in the place of the keyboard, exactly as high as the keyboard was, and the strip of round buttons over both of them. While one takes
 * the place of the other, nothing above them moves.
 */
final class Panel {
    static final int NONE = 0, PHOTOS = 1, CAMERA = 2, GAMES = 3, VOICE = 4, EFFECTS = 5, FILE = 6, TIMER = 7, POLL = 8;
    private static final int[] ICONS = {0, R.drawable.i_picture, R.drawable.i_camera, R.drawable.i_game, R.drawable.i_mic, R.drawable.i_spark, R.drawable.i_file,
        R.drawable.i_clock, R.drawable.i_poll};
    private static final String[] NAMES = {"", "Photos", "Camera", "Games", "Voice", "Effects", "File", "Timer", "Poll"},
        SAYS = {"", "Photos and videos", "Camera", "Games", "Voice message", "Send with an effect", "File", "Disappearing messages", "Poll"};

    private final MainActivity on;
    private final Talk talk;
    private final Ink ink;
    final HorizontalScrollView strip;
    final FrameLayout box;
    private final ImageView[] round = new ImageView[NAMES.length];
    private final Spring up;
    private int what = NONE, high;
    /** The keyboard is on its way, and the panel goes once it stands there. */
    private boolean yields;
    private Insets bars = Insets.NONE;
    private GameSheet games;
    private final Runnable late = this::settle;

    Panel(Talk talk, Ink ink, Runnable moved) {
        this.talk = talk;
        this.ink = ink;
        on = talk.on;
        up = new Spring(0, .002f, v -> moved.run());
        up.like(.3f, 1);
        LinearLayout r = Look.row(on);
        r.setGravity(Gravity.CENTER_VERTICAL);
        // Large letters don't fit under a small button. The names are read aloud all the same.
        boolean names = on.getResources().getConfiguration().fontScale < 1.35f;
        for (int i = 1; i < NAMES.length; i++) {
            int k = i;
            // They take another person.
            if (talk.alone() && (i == GAMES || i == EFFECTS)) continue;
            // A game is for two, and how long messages stay is said on the group's page.
            if (talk.group() && (i == GAMES || i == TIMER)) continue;
            // Who chose what says something only where there are several.
            if (!talk.group() && i == POLL) continue;
            LinearLayout one = Look.column(on);
            one.setGravity(Gravity.CENTER);
            round[i] = new ImageView(on);
            round[i].setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            int in = Look.dp(on, 9);
            round[i].setPadding(in, in, in, in);
            one.addView(round[i], new LinearLayout.LayoutParams(Look.dp(on, 40), Look.dp(on, 40)));
            if (names) {
                TextView t = Look.weight(Look.text(on, NAMES[i], 11, R.color.mid), 500);
                t.setGravity(Gravity.CENTER);
                t.setSingleLine();
                Look.add(one, t, 3);
            }
            one.setContentDescription(SAYS[i]);
            one.setTooltipText(SAYS[i]);
            one.setAccessibilityDelegate(Look.BUTTON);
            one.setOnClickListener(v -> tap(k));
            Look.gives(one);
            r.addView(one, new LinearLayout.LayoutParams(Look.dp(on, 50), LayoutParams.MATCH_PARENT, 1));
        }
        strip = new HorizontalScrollView(on);
        strip.setHorizontalScrollBarEnabled(false);
        strip.setFillViewport(true);
        strip.setBackgroundColor(ink.main);
        strip.setVisibility(View.INVISIBLE);
        strip.addView(r, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        box = new FrameLayout(on);
        box.setBackgroundColor(on.getColor(R.color.side));
        box.setClickable(true);
        box.setVisibility(View.INVISIBLE);
        looks();
    }

    private void looks() {
        for (int i = 1; i < round.length; i++) if (round[i] != null) {
            boolean is = i == what && !yields;
            round[i].setBackground(Look.round(is ? ink.accent : ink.on, Look.dp(on, 20)));
            round[i].setImageDrawable(Look.icon(on, ICONS[i], is ? ink.onAccent : ink.ink));
            ((View) round[i].getParent()).setSelected(is);
        }
        talk.turned(open());
    }

    // -- how high it stands

    private boolean lies() { return on.getResources().getConfiguration().screenHeightDp < 480; }

    /** As high as the keyboard was the last time, without the bar of Android under it. */
    int high() {
        int all = on.getResources().getDisplayMetrics().heightPixels, h = on.number(lies() ? "keys-wide" : "keys", 0);
        // The one of the app is known before it was ever there.
        if (on.board.ours() && on.board.high() > 0) h = on.board.high() - on.bars().bottom;
        if (h == 0) h = Math.min(Look.dp(on, 290), Math.round(all * .42f));
        return Math.min(h, Math.round(all * .6f));
    }

    float at() { return up.now(); }

    /** How far the panel lifts what is above it. */
    int lifts() { return Math.round(up.now() * high); }

    int stripHigh() { return Look.dp(on, 66); }

    /** How much of the strip is there. Where the screen is low, it only comes with the panel, so that something of the conversation is left. */
    float strip(int lift) { return Look.clamp((lies() ? lifts() : lift) / (float) Look.dp(on, 130), 0, 1); }

    /** The keyboard moved. */
    void fit(Insets bars, int keys, boolean moving) {
        this.bars = bars;
        if (!moving && keys > Look.dp(on, 100) && !yields) on.number(lies() ? "keys-wide" : "keys", 0, keys);
        if (yields && (keys >= high || !moving && keys > Look.dp(on, 100))) settle();
    }

    void put(int lift) {
        float f = strip(lift);
        int s = stripHigh();
        size(strip, s + bars.bottom);
        strip.setPadding(bars.left, 0, bars.right, bars.bottom);
        strip.setTranslationY(-lift + s * (1 - f));
        strip.setAlpha(Look.clamp(f * 1.5f - .5f, 0, 1));
        strip.setVisibility(f < .01f || talk.selecting() ? View.INVISIBLE : View.VISIBLE);
        size(box, high + bars.bottom);
        box.setTranslationY((high + bars.bottom) * (1 - up.now()));
        box.setVisibility(up.now() < .002f ? View.INVISIBLE : View.VISIBLE);
    }

    private static void size(View v, int h) {
        if (v.getLayoutParams().height == h) return;
        v.getLayoutParams().height = h;
        v.requestLayout();
    }

    // -- what it holds

    boolean open() { return what != NONE && !yields; }

    void tap(int k) {
        switch (k) {
            case CAMERA -> talk.camera();
            case VOICE -> talk.speak();
            case EFFECTS -> talk.effects();
            case FILE -> talk.files();
            case POLL -> talk.poll();
            default -> {
                if (what == k && !yields) {
                    if (k == PHOTOS && !Gallery.may(on)) picker();
                    return;
                }
                open(k);
                // Without access to the photos, Android shows them itself, and the app gets those that were chosen and no others.
                if (k == PHOTOS && !Gallery.may(on)) picker();
            }
        }
    }

    void open(int k) {
        box.removeCallbacks(late);
        yields = false;
        clear();
        what = k;
        int keys = talk.keys();
        if (up.now() == 0) high = keys > Look.dp(on, 100) ? keys : high();
        View v = switch (k) {
            case PHOTOS -> new Gallery(on, talk.tray(), this::picker, () -> { if (what == PHOTOS) open(PHOTOS); });
            case GAMES -> games = new GameSheet(talk);
            default -> timer();
        };
        v.setPadding(v.getPaddingLeft() + bars.left, v.getPaddingTop(), v.getPaddingRight() + bars.right, v.getPaddingBottom() + bars.bottom);
        box.addView(v, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        looks();
        // It stands behind the keyboard before that goes, so what is above stays where it is.
        if (keys >= high) up.set(1);
        else {
            if (up.now() * high < keys) up.set(keys / (float) high);
            up.go(1);
        }
        on.dropKeys();
        on.arm();
    }

    /** Gives its place to the keyboard. */
    void keyboard() {
        if (!open()) return;
        yields = true;
        looks();
        on.showKeys(talk.field());
        // If no keyboard comes, there is one with keys of its own.
        box.postDelayed(late, 600);
        on.arm();
    }

    private void settle() {
        box.removeCallbacks(late);
        if (!yields) return;
        yields = false;
        down(talk.keys() >= high);
    }

    void close() {
        if (what == NONE) return;
        box.removeCallbacks(late);
        yields = false;
        down(false);
    }

    private void down(boolean now) {
        what = NONE;
        looks();
        on.arm();
        if (now) {
            up.set(0);
            clear();
        } else up.go(0, 0, () -> { if (what == NONE) clear(); });
    }

    void clear() {
        if (games != null) games.stop();
        games = null;
        box.removeAllViews();
    }

    void picker() {
        Intent i = android.os.Build.VERSION.SDK_INT >= 33 ? new Intent(MediaStore.ACTION_PICK_IMAGES).putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, Tray.MOST)
            : new Intent(Intent.ACTION_GET_CONTENT).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/*", "video/*"})
            .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        on.pickAll(i, l -> l.forEach(u -> talk.tray().add(u, false)));
    }

    /** When messages disappear. */
    private View timer() {
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 20);
        c.setPadding(side, Look.dp(on, 14), side, side);
        TextView t = Look.weight(Look.text(on, "Disappearing messages", 17, R.color.ink), 560);
        t.setAccessibilityHeading(true);
        Look.add(c, t, 0);
        Look.add(c, Look.text(on, talk.alone() ? "New notes are deleted this long after you write them."
            : "New messages are deleted from both phones this long after they arrive.", 14, R.color.dim), 3);
        LinearLayout all = Look.card(c, 12);
        all.setBackground(Look.round(ink.main, Look.dp(on, 22)));
        for (int i = 0; i < Talk.TIMES.length; i++) {
            int s = Talk.TIMES[i];
            boolean is = s == talk.timer();
            View r = Look.line(all, 0, Talk.TIME_NAMES[i], null, is ? Look.small(on, R.drawable.i_check, R.color.accent) : null, () -> {
                talk.goneIn(s);
                if (what == TIMER) open(TIMER);
            });
            r.setMinimumHeight(Look.dp(on, 48));
            r.setSelected(is);
        }
        return Look.scroll(c);
    }
}
