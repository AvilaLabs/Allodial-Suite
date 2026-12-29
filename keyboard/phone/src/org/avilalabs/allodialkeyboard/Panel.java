package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.graphics.Insets;
import android.text.InputType;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

/** The whole keyboard: the keys, or the emoji in their place, or both when somebody looks for one by its name. It can stand in any window. */
final class Panel extends LinearLayout implements Keys.Around {
    final Typist typist;
    final Keys keys;
    private final FrameLayout place;
    private Emoji emoji;
    private LinearLayout search;
    private EditText asked;
    private Emoji found;
    private InputConnection to;
    private EditorInfo info;

    Panel(Context c, Core core) {
        super(c);
        setOrientation(VERTICAL);
        setBackgroundColor(c.getColor(R.color.keys));
        // Two thumbs do two things at once only among the keys.
        setMotionEventSplittingEnabled(false);
        typist = new Typist(c, core);
        keys = new Keys(c, typist, this);
        place = new FrameLayout(c);
        place.addView(keys);
        addView(place);
        setOnApplyWindowInsetsListener((v, in) -> {
            Insets b = in.getInsets(WindowInsets.Type.navigationBars() | WindowInsets.Type.displayCutout());
            keys.bottom(b.bottom);
            setPadding(b.left, 0, b.right, 0);
            return in;
        });
    }

    void start(InputConnection to, EditorInfo info, boolean again) {
        this.to = to;
        this.info = info;
        closeSearch();
        if (!again) letters();
        typist.start(to, info, again);
        keys.renew();
    }

    void leave() {
        closeSearch();
        typist.leave();
    }

    private void letters() {
        if (emoji != null) {
            place.removeView(emoji);
            emoji = null;
        }
        keys.setVisibility(VISIBLE);
    }

    @Override public void emoji() {
        if (emoji != null || search != null) return;
        typist.stay();
        emoji = new Emoji(getContext(), false, new Emoji.Then() {
            @Override public void take(String s) { typist.sign(s); }

            @Override public boolean back(int many) { return typist.back(many); }

            @Override public void letters() { Panel.this.letters(); }

            @Override public void search() { look(); }
        }, !typist.secret && Set.learn(getContext()));
        // As high as the keys, so that nothing moves
        place.addView(emoji, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, keys.getHeight()));
        emoji.bottom(keys.bottom());
        keys.setVisibility(INVISIBLE);
    }

    /** A field for the name of an emoji, over the keys. What is typed goes there until one is taken. */
    private void look() {
        letters();
        Context c = getContext();
        search = Look.row(c);
        search.setMinimumHeight(Look.dp(c, 50));
        asked = Look.field(c, "Search emoji", true);
        asked.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        asked.setBackground(Look.round(c.getColor(R.color.cap), Look.dp(c, 12)));
        asked.setPadding(Look.dp(c, 14), Look.dp(c, 6), Look.dp(c, 14), Look.dp(c, 6));
        asked.setMinHeight(Look.dp(c, 40));
        asked.setShowSoftInputOnFocus(false);
        View close = Look.button(c, R.drawable.i_close, c.getColor(R.color.mid), "Close the search", () -> {
            closeSearch();
            typist.start(to, info, false);
        });
        found = new Emoji(c, true, new Emoji.Then() {
            @Override public void take(String s) {
                closeSearch();
                typist.start(to, info, false);
                typist.sign(s);
            }

            @Override public boolean back(int many) { return false; }

            @Override public void letters() { }

            @Override public void search() { }
        }, !typist.secret && Set.learn(c));
        LayoutParams p = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        p.leftMargin = Look.dp(c, 8);
        search.addView(asked, p);
        search.addView(close, new LayoutParams(Look.dp(c, 48), Look.dp(c, 48)));
        addView(search, 0);
        addView(found, 1, new LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(c, 48)));
        asked.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int n) { }

            @Override public void onTextChanged(CharSequence s, int a, int b, int n) { }

            @Override public void afterTextChanged(android.text.Editable e) { found.find(e.toString()); }
        });
        EditorInfo i = new EditorInfo();
        InputConnection own = asked.onCreateInputConnection(i);
        i.inputType = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
        i.imeOptions = EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
        i.initialSelStart = i.initialSelEnd = 0;
        typist.quiet = true;
        typist.start(own, i, false);
        found.find("");
        asked.setGravity(Gravity.CENTER_VERTICAL);
    }

    boolean searching() { return search != null; }

    private void closeSearch() {
        typist.quiet = false;
        if (search == null) return;
        removeView(search);
        removeView(found);
        search = null;
        found = null;
        asked = null;
    }

    /** Back closes what is open inside. */
    boolean back() {
        if (search != null) {
            closeSearch();
            typist.start(to, info, false);
            return true;
        }
        if (emoji != null) {
            letters();
            return true;
        }
        return false;
    }

    @Override public void settings() {
        getContext().startActivity(new android.content.Intent(getContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @Override public void hand(int side) {
        Set.put(getContext(), "hand", side);
        keys.renew();
    }

    @Override public boolean onInterceptTouchEvent(MotionEvent e) { return false; }
}
