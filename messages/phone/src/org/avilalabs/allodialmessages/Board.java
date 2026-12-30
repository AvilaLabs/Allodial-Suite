package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.FrameLayout;
import org.avilalabs.allodialkeyboard.Inside;

/**
 * The keyboard of the app. It stands in the window itself, so it is there without anything being switched on, and the keyboard of the phone isn't
 * told of what is written. Pages see it as they see that one: as something that takes room from below.
 */
final class Board implements Layer {
    /** Ours unless the phone speaks another language than it knows, ours, and the one of the phone. */
    static final int AUTO = 0, OURS = 1, PHONES = 2;

    private final MainActivity on;
    final FrameLayout box;
    private Inside inside;
    private Field to;
    private Insets bars = Insets.NONE;
    private boolean ours = true, wanted, learns, asked, drags, picks;
    /** The one of the phone was asked for this once, and had come already. */
    private boolean once, came;
    private float grip;
    private int held;
    private final Spring up = new Spring(0, .0008f, v -> moved());
    private final AccessibilityManager access;
    private final AccessibilityManager.TouchExplorationStateChangeListener read = is -> look();

    Board(MainActivity on) {
        this.on = on;
        up.like(.3f, 1);
        box = new FrameLayout(on);
        box.setVisibility(View.INVISIBLE);
        box.setClickable(true);
        box.addOnLayoutChangeListener((v, a, b, c, d, e, f, g, h) -> { if (d - b != h - f) box.post(this::moved); });
        access = on.getSystemService(AccessibilityManager.class);
        access.addTouchExplorationStateChangeListener(read);
        look();
        // It is made when there is nothing else to do, so that the first tap doesn't have to wait for it.
        on.main.postDelayed(() -> { if (ours && !on.isDestroyed()) make(); }, 600);
    }

    FrameLayout.LayoutParams place() { return new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM); }

    void end() { access.removeTouchExplorationStateChangeListener(read); }

    Inside inside() {
        make();
        return inside;
    }

    private void make() {
        if (inside != null) return;
        inside = new Inside(on, on::keyboard, this::phones);
        inside.bars(bars);
        box.addView(inside.view());
    }

    // -- which one

    /** Why the one of the phone is there if nobody chose, or null. */
    String why() {
        if (access.isTouchExplorationEnabled()) return "Your phone's keyboard is used while a screen reader is on. You can still choose "
            + "Allodial.";
        return on.getResources().getConfiguration().getLocales().get(0).getLanguage().equals("en") ? null
            : "Allodial Keyboard only supports English for now, so your phone's keyboard is used.";
    }

    int chosen() { return on.number("keyboard", AUTO); }

    void choose(int k) {
        on.number("keyboard", AUTO, k);
        once = false;
        look();
    }

    boolean ours() { return ours; }

    void look() {
        int k = chosen();
        boolean was = ours;
        ours = !once && (k == OURS || k == AUTO && why() == null);
        // With this, Android gives the window no keyboard, and the one of the phone gets no connection to the fields.
        int none = WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM;
        on.getWindow().setFlags(ours ? none : 0, none);
        if (!ours && wanted) hide();
        if (was || !ours || !(on.getCurrentFocus() instanceof Field f)) return;
        // It still has the connection from before, and is asked to take one that isn't there.
        f.setShowSoftInputOnFocus(false);
        android.view.inputmethod.BaseInputConnection.removeComposingSpans(f.getText());
        InputMethodManager m = on.getSystemService(InputMethodManager.class);
        m.hideSoftInputFromWindow(f.getWindowToken(), 0);
        m.restartInput(f);
    }

    /** For what only the keyboard of the phone can do, such as voice typing. Once it is closed, this one is back. */
    private void phones() {
        Field f = to;
        once = true;
        came = false;
        look();
        if (f == null) return;
        f.setShowSoftInputOnFocus(true);
        ask(f, 6);
    }

    /** Android's list of the keyboards it allows. It shows that only to a window that takes its keyboard, so this one does until the list is there. */
    void pick() {
        picks = once = true;
        look();
        pick(8);
    }

    private void pick(int more) {
        box.postDelayed(() -> {
            if (!picks || !on.hasWindowFocus()) return;
            if (more == 0) picked();
            else {
                on.getSystemService(InputMethodManager.class).showInputMethodPicker();
                pick(more - 1);
            }
        }, 120);
    }

    private void picked() {
        picks = once = false;
        look();
    }

    /** The window has a connection only after its next frame. */
    private void ask(Field f, int more) {
        f.postDelayed(() -> {
            if (!once || came || !f.isFocused()) return;
            if (!on.getSystemService(InputMethodManager.class).showSoftInput(f, 0) && more > 0) ask(f, more - 1);
        }, 60);
    }

    /** How high the keyboard of the phone stands. */
    void phones(int high, boolean moving) {
        if (!once) return;
        if (high > 0) came = true;
        else if (came && !moving) {
            once = false;
            look();
        }
    }

    // -- coming and going

    boolean up() { return wanted; }

    /** False if it isn't this one that is used. */
    boolean show(Field f) {
        if (!ours) return false;
        if (wanted && f == to) {
            inside.same();
            return true;
        }
        make();
        to = f;
        begin();
        wanted = true;
        box.setVisibility(View.VISIBLE);
        up.go(1);
        on.arm();
        return true;
    }

    private void begin() {
        to.own = true;
        inside.start(to, learns = to.learns.getAsBoolean());
        to.own = false;
    }

    /** It may be another field now, or the same one with something else in it. */
    void again() { if (wanted && learns != to.learns.getAsBoolean()) begin(); }

    void hide() { hide(0); }

    private void hide(float speed) {
        if (!wanted) return;
        wanted = false;
        inside.leave();
        up.go(0, speed, null);
        on.arm();
    }

    void lost(Field f) {
        if (wanted && f == to) box.post(() -> { if (wanted && f == to && !f.isFocused()) hide(); });
    }

    void changed(Field f) {
        if (!wanted || f != to || asked) return;
        asked = true;
        box.post(() -> {
            asked = false;
            if (wanted) inside.same();
        });
    }

    void pause() { if (inside != null) inside.save(); }

    void resume() { look(); }

    /** Something else is written to while another window is in front, maybe with the same keyboard. */
    void focus(boolean has) {
        if (has && picks) picked();
        if (!wanted) return;
        if (has) begin();
        else inside.leave();
    }

    /** With the bar of Android under it, as the insets of Android have it too. */
    int high() {
        if (inside == null) return 0;
        if (box.getHeight() > 0) return box.getHeight();
        int w = on.root().getWidth();
        box.measure(View.MeasureSpec.makeMeasureSpec(w > 0 ? w : on.getResources().getDisplayMetrics().widthPixels, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        return box.getMeasuredHeight();
    }

    void bars(Insets b) {
        bars = b;
        if (inside != null) inside.bars(b);
    }

    private void moved() {
        int all = high(), at = Math.round(all * up.now());
        box.setTranslationY(all - at);
        boolean moving = drags || up.busy();
        if (at == 0 && !moving) box.setVisibility(View.INVISIBLE);
        on.lifted(at, moving);
    }

    // -- under the finger

    boolean drags() { return drags; }

    /** Pulled down past `over`, the finger takes it along. Gives back how far. */
    float dragged(float y, boolean vertical, View over) {
        if (drags) {
            int all = high(), before = held;
            held = Math.round(Look.clamp(all - (y - grip), 0, all));
            up.set(held / (float) Math.max(1, all));
            return before - held;
        }
        if (!vertical || !wanted || !Look.moves()) return 0;
        int[] at = new int[2];
        over.getLocationOnScreen(at);
        if (y < at[1]) return 0;
        drags = true;
        grip = y;
        held = high();
        return 0;
    }

    /** The finger let go. False if it held nothing. */
    boolean let(float speed) {
        if (!drags) return false;
        drags = false;
        float all = Math.max(1, high());
        if (speed > Look.dp(on, 500) || held < all * .55f && speed > -Look.dp(on, 300)) {
            Field f = to;
            hide(-speed / all);
            f.clearFocus();
        } else up.go(1, -speed / all, null);
        return true;
    }

    // -- the way back

    @Override public void back() { if (!inside.back()) hide(); }

    @Override public void backAt(float p) { }

    @Override public void backOff() { }
}
