package org.avilalabs.allodialmessages;

import android.text.Editable;
import android.text.InputType;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.text.style.BackgroundColorSpan;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/** Looks for words in one conversation, or in all of them. It happens on the phone, in the messages that are open there. */
final class Find extends Page {
    private final int n;
    private EditText field;
    private LinearLayout list;
    private TextView none;
    private int asked;
    private String shown = "";

    Find(MainActivity on, int n) {
        super(on);
        this.n = n;
    }

    @Override String tag() { return "find:" + n; }

    @Override View make() {
        LinearLayout all = Look.column(on);
        LinearLayout top = Look.row(on);
        top.setPadding(Look.dp(on, 2), Look.dp(on, 6), Look.dp(on, 14), Look.dp(on, 8));
        top.addView(Look.button(on, R.drawable.i_back, on.getColor(R.color.ink), "Back", on::back),
            new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        JSONObject p = n > 0 ? Person.find(on.state(), n) : null;
        field = Look.field(on, p == null ? "Search all messages" : n == People.SELF ? "Search your notes" : "Search with " + People.name(p), false);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_ACTION_SEARCH);
        field.setSingleLine();
        ((Field) field).learns = () -> false;
        field.setOnEditorActionListener((v, a, e) -> {
            on.hideKeys();
            return true;
        });
        Look.add(top, field, 0, 0, 1);
        all.addView(top);
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 12);
        c.setPadding(side, 0, side, Look.dp(on, 24));
        none = Look.text(on, "", 15, R.color.dim);
        none.setPadding(Look.dp(on, 12), Look.dp(on, 14), Look.dp(on, 12), Look.dp(on, 4));
        none.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        c.addView(none);
        list = Look.column(on);
        c.addView(list);
        ScrollView s = Look.scroll(c);
        s.setOnScrollChangeListener((v, x, y, a, b) -> { if (Math.abs(y - b) > 2 && field.hasFocus() && y > Look.dp(on, 30)) on.hideKeys(); });
        all.addView(s, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence x, int a, int b, int d) { }
            @Override public void onTextChanged(CharSequence x, int a, int b, int d) { }
            @Override public void afterTextChanged(Editable x) { look(); }
        });
        return all;
    }

    @Override void settled() { if (field.length() == 0) on.showKeys(field); }

    private void look() {
        int k = ++asked;
        String words = field.getText().toString().trim();
        if (words.isEmpty()) {
            list.removeAllViews();
            none.setText("");
            shown = "";
            return;
        }
        on.act(() -> k == asked ? Core.json("find", words, n) : null, r -> {
            if (r == null || k != asked) return;
            JSONArray f = r.optJSONArray("found");
            String now = words + f;
            if (now.equals(shown)) return;
            shown = now;
            list.removeAllViews();
            int count = f == null ? 0 : f.length();
            none.setText(count == 0 ? "No messages found" : count >= 200 ? "The newest 200" : count == 1 ? "1 message" : count + " messages");
            for (int i = 0; i < count; i++) list.addView(one(f.optJSONObject(i), words));
            // What is locked can't be looked through, and that has to be said, or it looks as if it were gone.
            if (on.state().optInt("sealed") == 0) return;
            LinearLayout old = Look.card(list, 14);
            Look.line(old, R.drawable.i_lock, "Older messages are locked", "Open them with your key to search them too.", null, () -> {
                on.hideKeys();
                Settings.open(on);
            });
        });
    }

    private View one(JSONObject m, String words) {
        JSONObject p = Person.find(on.state(), m.optInt("n"));
        String who = p == null ? "" : People.name(p), writer = m.optString("writer");
        LinearLayout r = Look.row(on);
        r.setPadding(Look.dp(on, 12), Look.dp(on, 10), Look.dp(on, 12), Look.dp(on, 10));
        if (n == 0 && p != null) {
            Face f = new Face(on);
            f.set(p);
            LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(Look.dp(on, 42), Look.dp(on, 42));
            l.rightMargin = Look.dp(on, 13);
            r.addView(f, l);
        }
        LinearLayout c = Look.column(on);
        LinearLayout t = Look.row(on);
        TextView name = Look.weight(Look.text(on, p != null && People.alone(p) ? who : m.optBoolean("mine") ? n == 0 ? "You to " + who : "You" : writer.isEmpty() ? who : n == 0 ? writer + " in " + who : writer, 14, R.color.mid), 550);
        name.setSingleLine();
        name.setEllipsize(TextUtils.TruncateAt.END);
        Look.add(t, name, 0, 0, 1);
        Look.add(t, Look.text(on, Talk.when(on, m.optLong("at")), 13, R.color.dim), 0, LayoutParams.WRAP_CONTENT, 0);
        c.addView(t);
        String s = m.optString("text").replace('\n', ' ');
        // The words as they were written if they stand together, and each of them otherwise.
        String find = words.trim().toLowerCase();
        boolean fits = s.toLowerCase().length() == s.length();
        String[] each = s.toLowerCase().contains(find) ? new String[] {find} : find.split("\\s+");
        int at = -1;
        for (String f : each) {
            int k = fits ? s.toLowerCase().indexOf(f) : -1;
            if (k >= 0 && (at < 0 || k < at)) at = k;
        }
        // What was looked for is in sight, also in a long message.
        if (at > 44) {
            int cut = s.lastIndexOf(' ', at - 24);
            s = "\u2026" + s.substring(cut < 0 ? at - 24 : cut + 1);
        }
        SpannableString x = new SpannableString(s);
        String low = s.toLowerCase();
        int mark = Look.mix(on.getColor(R.color.main), on.getColor(R.color.accent), .28f);
        for (String f : each) for (int k = fits && !f.isEmpty() ? low.indexOf(f) : -1; k >= 0; k = low.indexOf(f, k + f.length()))
            x.setSpan(new BackgroundColorSpan(mark), k, k + f.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        TextView w = Look.text(on, x, 16, R.color.ink);
        w.setMaxLines(2);
        w.setEllipsize(TextUtils.TruncateAt.END);
        Look.add(c, w, 1);
        r.addView(c, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        r.setMinimumHeight(Look.dp(on, 56));
        String id = m.optString("id");
        Look.press(r, Look.round(0, Look.dp(on, 18)), Look.dp(on, 18), () -> {
            on.hideKeys();
            if (n == 0) {
                on.push(new Talk(on, m.optInt("n"), id));
                return;
            }
            on.pop();
            if (on.front() instanceof Talk k) on.main.postDelayed(() -> k.jump(id), Look.moves() ? 260 : 0);
        });
        return r;
    }
}
