package org.avilalabs.allodialmessages;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.function.Consumer;

/** The way to somebody new: beside each other, or far apart. */
final class Add extends Page {
    Add(MainActivity on) { super(on); }

    @Override String tag() { return "add"; }

    @Override View make() {
        LinearLayout c = plain("Add someone");
        Look.line(Look.card(c, 18), R.drawable.i_note, People.SELF_NAME, null, Look.small(on, R.drawable.i_next, R.color.dim),
            () -> People.self(on, () -> instead(new Talk(on, People.SELF))));
        Look.heading(c, "You’re together", 22);
        LinearLayout r = Look.row(on);
        r.setGravity(android.view.Gravity.FILL_VERTICAL);
        Look.add(c, r, 0);
        big(r, R.drawable.i_code, "Show my code", "They scan it", true, () -> name(on, "Who is it?", "Show my code", n -> invite(n, false)));
        big(r, R.drawable.i_scan, "Scan their code", "They show it", false, () -> scan());
        say(c, "One of you shows a code and the other scans it. Then you switch.", 14).setTextSize(14.5f);
        Look.heading(c, "You’re apart", 30);
        LinearLayout k = Look.card(c, 0);
        Look.line(k, R.drawable.i_forward, "Send an invitation", "Send it through any app.", Look.small(on, R.drawable.i_next, R.color.dim),
            () -> name(on, "Who is it for?", "Create invitation", n -> invite(n, true)));
        Look.line(k, R.drawable.i_copy, "I have an invitation", "Paste the message you received.", Look.small(on, R.drawable.i_next, R.color.dim), () -> letters(null));
        return Look.scroll(c);
    }

    private void big(LinearLayout to, int icon, String words, String more, boolean first, Runnable tap) {
        LinearLayout b = Look.column(on);
        int in = Look.dp(on, 18);
        b.setPadding(in, in, in, in);
        ImageView i = Look.small(on, icon, first ? R.color.on_accent : R.color.accent);
        b.addView(i, new LinearLayout.LayoutParams(Look.dp(on, 38), Look.dp(on, 38)));
        TextView a = Look.weight(Look.text(on, words, 17, first ? R.color.on_accent : R.color.ink), 560);
        Look.add(b, a, 26);
        TextView m = Look.text(on, more, 14, first ? R.color.on_accent : R.color.dim);
        if (first) m.setAlpha(.8f);
        Look.add(b, m, 1);
        Look.press(b, Look.round(on.getColor(first ? R.color.accent : R.color.on), Look.dp(on, 24)), Look.dp(on, 24), tap);
        Look.gives(b);
        b.setContentDescription(words + ". " + more);
        b.setAccessibilityDelegate(Look.BUTTON);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1);
        if (!first) p.leftMargin = Look.dp(on, 10);
        to.addView(b, p);
    }

    /** Asks what somebody is called. */
    static void name(MainActivity on, String title, String go, Consumer<String> then) {
        Sheet s = new Sheet(on, title);
        EditText e = Look.add(s.in, Look.field(on, "Their name", false), 14);
        e.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        e.setSingleLine();
        Look.add(s.in, Look.text(on, "They can see what you call them.", 14, R.color.dim), 8);
        Runnable done = () -> {
            String n = e.getText().toString().trim();
            if (n.isEmpty()) {
                on.tell("Enter a name first.");
                return;
            }
            s.close();
            then.accept(n);
        };
        e.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_ACTION_GO);
        e.setOnEditorActionListener((v, a, k) -> {
            done.run();
            return true;
        });
        Look.add(s.in, Look.pill(on, Look.FULL, go, done), 16);
        on.main.postDelayed(() -> { if (e.isAttachedToWindow()) on.showKeys(e); }, Look.moves() ? 180 : 0);
    }

    private void invite(String name, boolean far) {
        on.act(() -> Core.json("invite", name), r -> instead(new Person(on, r.optInt("n"), far ? Person.FAR : Person.NEAR)));
    }

    /** Straight from the empty list. */
    static void far(MainActivity on) {
        name(on, "Who is it for?", "Create invitation", n -> on.act(() -> Core.json("invite", n), r -> on.push(new Person(on, r.optInt("n"), Person.FAR))));
    }

    /** This page has done its work, so the way back leads to the list. */
    private void instead(Page p) {
        if (on.front() == this) on.swap(p);
        else on.push(p);
    }

    /** The camera first. Who it is can be typed after that, when the other phone isn't held up any more. */
    private void scan() {
        on.camera(() -> on.push(new Scan<>(on, "Scan their code", "On their phone: Add someone > Show my code.", Add::invitation, t -> name(on, "Who is it?", "Add", n ->
            on.act(() -> Core.json("accept", t, n, 1), r -> instead(new Person(on, r.optInt("n"), Person.NEAR)))))));
    }

    /** Whoever shows the code of their server by mistake is told so while the camera is still on. */
    private static String invitation(String code) throws Core.Problem {
        if (!code.toLowerCase(java.util.Locale.ROOT).startsWith("allo1")) throw new Core.Problem("This isn’t an invitation. On their "
            + "phone, tap Add someone, then Show my code.");
        return code;
    }

    /** Somebody has tapped the link of an invitation. Nothing is answered before they say so, since any website can lead here. */
    void brought(String link) {
        on.act(() -> Draft.read(on, link), this::letters);
    }

    private void letters(Draft d) {
        Sheet s = new Sheet(on, d == null ? "I have an invitation" : d.them.isEmpty() ? "You’re invited" : d.them + " invited you");
        EditText name = Look.add(s.in, Look.field(on, "Their name", false), 14), l = Look.field(on, "Invitation code", true);
        FrameLayout f = new FrameLayout(on);
        f.addView(l, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));
        TextView paste = Look.weight(Look.text(on, "Paste", 15, R.color.accent), 560);
        paste.setGravity(Gravity.CENTER);
        paste.setPadding(Look.dp(on, 18), 0, Look.dp(on, 18), 0);
        paste.setAccessibilityDelegate(Look.BUTTON);
        Look.press(paste, null, Look.dp(on, 24), () -> l.setText(pasted()));
        f.addView(paste, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.END));
        l.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence t, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence t, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable t) { paste.setVisibility(t.length() == 0 ? View.VISIBLE : View.GONE); }
        });
        if (d == null) Look.add(s.in, f, 10);
        else name.setText(d.them);
        name.setSingleLine();
        Look.add(s.in, Look.text(on, "They can see what you call them.", 14, R.color.dim), 8);
        var wrong = Look.wrong(s.in, l, name);
        Look.add(s.in, Look.pill(on, Look.FULL, "Add", () -> {
            if (name.getText().toString().isBlank()) {
                wrong.accept("Enter a name first.");
                return;
            }
            on.act(() -> Core.json("accept", d != null ? d.code : Draft.read(on, l.getText().toString()).code, name.getText()), r -> {
                s.close();
                instead(new Talk(on, r.optInt("n")));
            }, wrong);
        }), 16);
    }

    /** What was copied last. The words around the letters may stay, since they are looked for later. */
    private String pasted() {
        ClipData d = on.getSystemService(ClipboardManager.class).getPrimaryClip();
        CharSequence t = d == null || d.getItemCount() == 0 ? null : d.getItemAt(0).coerceToText(on);
        if (t == null || t.toString().isBlank()) on.tell("Copy the invitation first.");
        return t == null ? "" : t.toString().trim();
    }
}
