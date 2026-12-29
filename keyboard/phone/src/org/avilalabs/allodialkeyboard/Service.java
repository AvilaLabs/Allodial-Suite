package org.avilalabs.allodialkeyboard;

import android.inputmethodservice.InputMethodService;
import android.view.View;
import android.view.Window;
import android.view.inputmethod.EditorInfo;

/** What Android starts when the keyboard is needed. */
public final class Service extends InputMethodService {
    private Core core;
    private Panel panel;
    private boolean watched, learned;

    @Override public void onCreate() {
        setTheme(R.style.App);
        super.onCreate();
        core = Core.get(this);
        // A keyboard that falls over again and again would keep somebody out of the phone. If it has done so three times in a row, it goes on
        // without what it has learned, which is the only thing that can differ from one phone to another.
        int falls = Set.all(this).getInt("falls", 0);
        learned = falls < 3;
        Set.all(this).edit().putInt("falls", falls + 1).commit();
        new android.os.Handler(getMainLooper()).postDelayed(this::stands, 20_000);
        read();
    }

    private void stands() { if (learned) Set.put(this, "falls", 0); }

    private void read() { if (learned) Store.read(this, core); }

    @Override public void onDestroy() {
        super.onDestroy();
        stands();
    }

    @Override public View onCreateInputView() {
        Window w = getWindow().getWindow();
        w.setDecorFitsSystemWindows(false);
        w.setNavigationBarContrastEnforced(false);
        if (!watched) Latency.watch(w);
        watched = true;
        return panel = new Panel(this, core, this::settings, null);
    }

    /** They are in the app that this is part of. */
    private void settings() {
        android.content.Intent i = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (i != null) startActivity(i.putExtra("keyboard", true).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @Override public void onStartInputView(EditorInfo info, boolean again) {
        super.onStartInputView(info, again);
        // Once the phone is unlocked, what was learned is there too.
        read();
        panel.start(getCurrentInputConnection(), info, again);
    }

    @Override public void onFinishInputView(boolean done) {
        super.onFinishInputView(done);
        if (panel != null) panel.leave();
        if (learned) Store.write(this, core);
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
