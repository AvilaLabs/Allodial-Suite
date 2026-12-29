package org.avilalabs.allodialkeyboard;

import android.inputmethodservice.InputMethodService;
import android.view.View;
import android.view.Window;
import android.view.inputmethod.EditorInfo;

/** What Android starts when the keyboard is needed. */
public final class Service extends InputMethodService {
    private Core core;
    private Panel panel;
    private boolean watched;

    @Override public void onCreate() {
        setTheme(R.style.App);
        super.onCreate();
        core = Core.get(this);
        Store.read(this, core);
    }

    @Override public View onCreateInputView() {
        Window w = getWindow().getWindow();
        w.setDecorFitsSystemWindows(false);
        w.setNavigationBarContrastEnforced(false);
        if (!watched) Latency.watch(w);
        watched = true;
        return panel = new Panel(this, core);
    }

    @Override public void onStartInputView(EditorInfo info, boolean again) {
        super.onStartInputView(info, again);
        // Once the phone is unlocked, what was learned is there too.
        Store.read(this, core);
        panel.start(getCurrentInputConnection(), info, again);
    }

    @Override public void onFinishInputView(boolean done) {
        super.onFinishInputView(done);
        if (panel != null) panel.leave();
        Store.write(this, core);
    }

    @Override public void onUpdateSelection(int oldStart, int oldEnd, int start, int end, int openStart, int openEnd) {
        super.onUpdateSelection(oldStart, oldEnd, start, end, openStart, openEnd);
        if (panel != null && isInputViewShown() && !panel.searching()) panel.typist.moved(start, end);
    }

    @Override public boolean onKeyDown(int code, android.view.KeyEvent e) {
        if (code == android.view.KeyEvent.KEYCODE_BACK && isInputViewShown() && panel != null && panel.back()) return true;
        return super.onKeyDown(code, e);
    }

    /** Never a page of its own over the whole screen: what one writes to should stay in sight. */
    @Override public boolean onEvaluateFullscreenMode() { return false; }
}
