package org.avilalabs.allodialmessages;

import android.graphics.Rect;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import java.util.function.BooleanSupplier;

/** Where something is written. It asks for the keyboard of the app, and tells it what changed. */
final class Field extends EditText {
    private final MainActivity on;
    private boolean finger;
    /** Whether the keyboard may learn from what is written here. */
    BooleanSupplier learns = () -> false;

    Field(MainActivity on) {
        super(on);
        this.on = on;
    }

    @Override protected void onFocusChanged(boolean has, int way, Rect from) {
        if (has) setShowSoftInputOnFocus(!on.board.ours());
        super.onFocusChanged(has, way, from);
        if (!has) on.board.lost(this);
        else if (finger || on.board.up()) on.board.show(this);
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent e) {
        finger = true;
        boolean is = super.onTouchEvent(e);
        finger = false;
        if (e.getActionMasked() == MotionEvent.ACTION_UP && isFocused()) on.board.show(this);
        return is;
    }

    @Override public boolean performAccessibilityAction(int what, Bundle more) {
        boolean is = super.performAccessibilityAction(what, more);
        if (what == AccessibilityNodeInfo.ACTION_CLICK && isFocused()) on.board.show(this);
        return is;
    }

    @Override public void onEditorAction(int what) {
        super.onEditorAction(what);
        // Android asks its own keyboard to go then.
        if (what == EditorInfo.IME_ACTION_DONE && isFocused()) on.board.hide();
    }

    /** This is called before the constructor is through. */
    @Override protected void onSelectionChanged(int from, int to) { if (on != null) on.board.changed(this); }

    @Override protected void onTextChanged(CharSequence s, int at, int before, int now) { if (on != null) on.board.changed(this); }
}
