package org.avilalabs.allodialmessages;

import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextPaint;
import android.text.method.LinkMovementMethod;
import android.text.style.ClickableSpan;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** One message with what belongs to it. */
final class Line extends LinearLayout {
    static final String[] MARKS = {"\u2764\ufe0f", "\ud83d\udc4d", "\ud83d\udc4e", "\ud83d\ude02", "\u203c\ufe0f", "\u2753"};
    private static final Pattern LINK = Pattern.compile("https?://[^\\s<>\"]+");

    private final Talk talk;
    private final MainActivity on;
    private JSONObject e = new JSONObject();
    private String shown = "";
    private View bubble;
    private boolean uncovered, held;
    private Board board;

    Line(Talk talk) {
        super(talk.on);
        this.talk = talk;
        on = talk.on;
        setOrientation(VERTICAL);
        setClipChildren(false);
    }

    boolean mine() { return e.optBoolean("mine"); }

    int effect() { return e.optInt("effect"); }

    private int dp(float n) { return Look.dp(on, n); }

    void show(JSONObject e, JSONObject before, boolean last) {
        boolean gap = before == null || e.optLong("at") - before.optLong("at") > 3600;
        boolean same = !gap && before.optBoolean("mine") == e.optBoolean("mine") && !before.optString("kind").equals("note");
        String key = e + "|" + last + gap + same;
        if (key.equals(shown)) return;
        shown = key;
        this.e = e;
        removeAllViews();
        setPadding(0, dp(same ? 3 : 12), 0, 0);
        if (gap) {
            TextView t = Look.text(on, Talk.full(on, e.optLong("at")), 12.5f, R.color.dim);
            t.setGravity(Gravity.CENTER);
            t.setPadding(0, dp(6), 0, dp(8));
            Look.add(this, t, 0);
        }
        if (e.has("late")) {
            TextView t = Look.text(on, "This one only came " + Talk.full(on, e.optLong("late")), 12.5f, R.color.dim);
            t.setPadding(dp(14), dp(4), dp(14), dp(4));
            Look.add(this, t, 0);
        }
        if (e.optString("kind").equals("note")) {
            TextView t = Look.text(on, e.optString("text"), 13.5f, R.color.dim);
            t.setGravity(Gravity.CENTER);
            t.setPadding(dp(24), dp(4), dp(24), dp(4));
            Look.add(this, t, 0);
            bubble = t;
            return;
        }
        int side = mine() ? Gravity.END : Gravity.START;
        if (e.has("reply")) {
            String words = e.optString("reply_text");
            TextView q = Look.text(on, words.isEmpty() ? "A message that isn't here any more" : words, 13.5f, R.color.dim);
            q.setMaxLines(2);
            q.setEllipsize(android.text.TextUtils.TruncateAt.END);
            q.setPadding(dp(14), dp(7), dp(14), dp(7));
            GradientDrawable d = Look.round(0, dp(16));
            d.setStroke(dp(1), on.getColor(R.color.line));
            q.setBackground(d);
            put(q, side, 0, 0);
        }
        FrameLayout f = new FrameLayout(on);
        f.setClipChildren(false);
        f.setClipToPadding(false);
        String mark = marks();
        View b = body();
        bubble = b;
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        if (!mark.isEmpty()) p.topMargin = dp(15);
        f.addView(b, p);
        if (e.optInt("effect") == Talk.HIDDEN && !uncovered) {
            Sky.Dust d = new Sky.Dust(on, mine());
            f.addView(d, new FrameLayout.LayoutParams(p));
            b.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            d.setOnClickListener(v -> {
                uncovered = true;
                b.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                v.animate().alpha(0).setDuration(Look.moves() ? 180 : 0).withEndAction(() -> f.removeView(v));
            });
        }
        if (!mark.isEmpty()) {
            TextView m = Look.text(on, mark, 14, R.color.ink);
            m.setPadding(dp(8), dp(3), dp(8), dp(3));
            GradientDrawable d = Look.round(on.getColor(R.color.main), dp(14));
            d.setStroke(dp(1), on.getColor(R.color.line));
            m.setBackground(d);
            f.addView(m, new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT,
                Gravity.TOP | (mine() ? Gravity.START : Gravity.END)));
        }
        put(f, side, e.has("reply") ? 3 : 0, 0);
        if (last) {
            String words = switch (e.optString("state")) {
                case "way" -> "On its way";
                case "host" -> "At the host";
                default -> "Arrived";
            };
            TextView t = Look.text(on, words, 12, R.color.dim);
            t.setPadding(dp(6), dp(3), dp(6), 0);
            put(t, side, 0, 0);
        }
    }

    private void put(View v, int side, int above, int under) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        p.gravity = side;
        p.topMargin = dp(above);
        p.bottomMargin = dp(under);
        if (side == Gravity.END) p.leftMargin = getResources().getDisplayMetrics().widthPixels / 6;
        else p.rightMargin = getResources().getDisplayMetrics().widthPixels / 6;
        addView(v, p);
    }

    private String marks() {
        JSONArray m = e.optJSONArray("marks");
        if (m == null) return "";
        String a = m.optString(0), b = m.optString(1);
        return a.equals(b) || b.isEmpty() ? a : a.isEmpty() ? b : a + " " + b;
    }

    /** The bubble, with one corner that points to who wrote it. */
    static GradientDrawable shape(MainActivity on, boolean mine) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(on.getColor(mine ? R.color.accent : R.color.on));
        float r = Look.dp(on, 20), s = Look.dp(on, 6);
        float br = mine ? s : r, bl = mine ? r : s;
        d.setCornerRadii(new float[] {r, r, r, r, br, br, bl, bl});
        return d;
    }

    private int ink() { return on.getColor(mine() ? R.color.on_accent : R.color.ink); }

    @android.annotation.SuppressLint("ClickableViewAccessibility") private View body() {
        View v = switch (e.optString("kind")) {
            case "file" -> e.has("x") ? picture() : file();
            case "ask" -> ask();
            case "game" -> game();
            default -> text(e.optString("text"));
        };
        v.setOnLongClickListener(x -> {
            held = true;
            menu();
            return true;
        });
        v.setOnTouchListener((x, m) -> {
            if (m.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) held = false;
            return false;
        });
        return v;
    }

    private TextView text(String s) {
        TextView t = Look.text(on, s, 16.5f, R.color.ink);
        t.setTextColor(ink());
        t.setPadding(dp(15), dp(9), dp(15), dp(10));
        t.setBackground(shape(on, mine()));
        int count = s.codePointCount(0, s.length());
        if (count <= 3 && s.codePoints().allMatch(c -> c >= 0x1f000 || c >= 0x2600 && c < 0x27c0 || c == 0x200d || c == 0xfe0f)) {
            t.setTextSize(44);
            t.setBackground(null);
            t.setPadding(dp(4), 0, dp(4), 0);
        }
        Matcher m = LINK.matcher(s);
        SpannableString out = null;
        while (m.find()) {
            if (out == null) out = new SpannableString(s);
            String where = m.group();
            out.setSpan(new ClickableSpan() {
                @Override public void onClick(View v) { if (!held) link(where); }
                @Override public void updateDrawState(TextPaint p) { p.setUnderlineText(true); }
            }, m.start(), m.end(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        if (out != null) {
            t.setText(out);
            t.setMovementMethod(LinkMovementMethod.getInstance());
        }
        return t;
    }

    /** Nothing is opened before all of the address was shown. */
    private void link(String where) {
        Sheet s = new Sheet(on, "Open this address?");
        TextView t = Look.add(s.in, Look.text(on, where, 16, R.color.mid), 10);
        t.setTextIsSelectable(true);
        Look.add(s.in, Look.text(on, "The other side sees your address on the internet when you open it.", 14, R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Open in the browser", () -> {
            s.close();
            try {
                on.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(where)).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (android.content.ActivityNotFoundException x) {
                on.tell("This phone has no browser.");
            }
        }), 16);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Don't open it", s::close), 6);
    }

    private View picture() {
        ImageView i = new ImageView(on);
        float x = e.optInt("x"), y = e.optInt("y");
        float w = dp(230), h = Math.max(dp(80), Math.min(dp(320), w * y / x));
        i.setScaleType(ImageView.ScaleType.CENTER_CROP);
        i.setMinimumWidth((int) w);
        i.setMinimumHeight((int) h);
        i.setMaxWidth((int) w);
        i.setMaxHeight((int) h);
        i.setBackground(Look.round(on.getColor(R.color.on), dp(20)));
        i.setClipToOutline(true);
        i.setContentDescription("Picture");
        i.setLayoutParams(new FrameLayout.LayoutParams((int) w, (int) h));
        boolean whole = e.optBoolean("whole");
        Pictures.show(on, talk.n, e.optString("id"), whole, i, 900);
        i.setOnClickListener(v -> {
            if (whole) on.push(new Pictures.Large(on, talk.n, e.optString("id")));
            else fetch();
        });
        FrameLayout f = new FrameLayout(on);
        f.addView(i);
        if (!whole) {
            TextView t = Look.text(on, e.optBoolean("coming") ? "On its way" : "Tap to fetch it", 13, R.color.ink);
            t.setBackground(Look.round(on.getColor(R.color.main), dp(14)));
            t.setPadding(dp(12), dp(5), dp(12), dp(5));
            f.addView(t, new FrameLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        }
        i.setOnLongClickListener(v -> {
            menu();
            return true;
        });
        return f;
    }

    private void fetch() {
        if (mine()) return;
        Sheet s = new Sheet(on, "Fetch this now?");
        Look.add(s.in, Look.text(on, "Smaller files are fetched by everybody on the host, so that nobody can tell whose they are. If you fetch this "
            + "one now, the host sees that you want what the other one stored.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Fetch it", () -> {
            s.close();
            on.command("want", talk.n, e.optString("id"));
        }), 16);
    }

    private LinearLayout card() {
        LinearLayout c = Look.column(on);
        c.setPadding(dp(16), dp(13), dp(16), dp(14));
        GradientDrawable d = Look.round(on.getColor(R.color.side), dp(20));
        d.setStroke(dp(1), on.getColor(R.color.line));
        c.setBackground(d);
        return c;
    }

    private View file() {
        LinearLayout c = card();
        Look.add(c, Look.weight(Look.text(on, e.optString("text"), 16, R.color.ink), 500), 0, LayoutParams.WRAP_CONTENT, 0);
        boolean whole = e.optBoolean("whole");
        String size = android.text.format.Formatter.formatShortFileSize(on, e.optLong("size"));
        String words = whole ? "Tap to save it somewhere" : e.optBoolean("coming") ? "On its way" : "Tap to fetch it";
        Look.add(c, Look.text(on, size + ". " + words, 14, R.color.dim), 2, LayoutParams.WRAP_CONTENT, 0);
        c.setOnClickListener(v -> {
            if (!whole) fetch();
            else on.pick(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream")
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, e.optString("text")), u ->
                Pictures.save(on, talk.n, e.optString("id"), u));
        });
        return c;
    }

    private View ask() {
        LinearLayout c = card();
        String proof = e.optString("proof"), at = Talk.full(on, e.optLong("proof_at"));
        Look.add(c, Look.weight(Look.text(on, mine() ? "You asked them to prove it" : "Prove that it is you", 16, R.color.ink), 550), 0,
            LayoutParams.WRAP_CONTENT, 0);
        Look.add(c, Look.text(on, "\u201c" + e.optString("text") + "\u201d", 16, R.color.ink), 6, LayoutParams.WRAP_CONTENT, 0);
        Look.add(c, Look.text(on, "Code " + e.optString("code"), 13.5f, R.color.dim), 6, LayoutParams.WRAP_CONTENT, 0);
        String words = switch (proof) {
            case "proven" -> mine() ? "\u2713  Proven. Their device signed this question. " + at : "\u2713  You proved it. " + at;
            case "no" -> mine() ? "Their phone says no. Nobody has signed that, so it may be only the phone." : "You said no.";
            case "wrong" -> "An answer came, and it isn't from their device. Don't go on.";
            default -> mine() ? "Waiting for their device" : "";
        };
        if (!words.isEmpty()) {
            TextView t = Look.weight(Look.text(on, words, 15, proof.equals("proven") ? R.color.accent : proof.equals("wrong")
                ? R.color.red : R.color.mid), 500);
            Look.add(c, t, 10, LayoutParams.WRAP_CONTENT, 0);
        }
        if (!mine() && proof.equals("open")) {
            Look.add(c, Look.pill(on, Look.FULL, "Prove it with the device", () -> on.act(() ->
                Core.json("prove", talk.n, e.optString("id"), 1), on::fresh)), 14);
            Look.add(c, Look.pill(on, Look.SOFT, "Say no", () -> on.command("prove", talk.n, e.optString("id"), 0)), 8);
        }
        return c;
    }

    private View game() {
        LinearLayout c = card();
        c.setPadding(dp(12), dp(12), dp(12), dp(12));
        if (board == null) board = new Board(on);
        else ((LinearLayout) board.getParent()).removeView(board);
        board.set(e, k -> on.command("play", talk.n, e.optString("id"), k));
        c.addView(board, new LinearLayout.LayoutParams(dp(252), dp(216)));
        String words = e.optBoolean("over") ? e.has("won") ? e.optBoolean("won") ? "You won" : "They won" : "Nobody won"
            : e.optBoolean("turn") ? "Your turn" : "Their turn";
        TextView t = Look.weight(Look.text(on, words, 15, e.optBoolean("turn") ? R.color.accent : R.color.mid), 500);
        t.setGravity(Gravity.CENTER);
        Look.add(c, t, 8, dp(252), 0);
        if (e.optBoolean("bad")) Look.add(c, Look.text(on, "Their phone sent a move that the rules don't allow. It doesn't count.", 13,
            R.color.red), 4, dp(252), 0);
        return c;
    }

    // -- what can be done with it

    private void menu() {
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        String id = e.optString("id"), kind = e.optString("kind");
        Sheet s = new Sheet(on, null);
        if (!e.optBoolean("opened")) {
            LinearLayout r = Look.row(on);
            JSONArray now = e.optJSONArray("marks");
            String mine = now == null ? "" : now.optString(0);
            for (String m : MARKS) {
                TextView t = Look.text(on, m, 25, R.color.ink);
                t.setGravity(Gravity.CENTER);
                t.setMinHeight(dp(50));
                boolean is = m.equals(mine);
                Look.press(t, Look.round(is ? on.getColor(R.color.on) : 0, dp(25)), dp(25), () -> {
                    s.close();
                    on.command("react", talk.n, id, is ? "" : m);
                });
                Look.add(r, t, 0, 0, 1);
            }
            Look.add(s.in, r, 0);
            s.line("Reply", () -> talk.answer(id, kind.equals("text") ? e.optString("text").replace('\n', ' ')
                : e.has("x") ? "Picture" : e.optString("text")));
        }
        if (kind.equals("text")) s.line("Copy", () -> People.copy(on, e.optString("text")));
        if (!e.optBoolean("opened")) s.line("Delete on this phone", () -> on.command("delete", talk.n, id));
    }

    // -- how it comes in

    void enter() {
        View b = bubble;
        if (b == null || !Look.moves()) return;
        int effect = e.optInt("effect");
        b.post(() -> {
            b.setPivotX(mine() ? b.getWidth() : 0);
            b.setPivotY(b.getHeight());
            switch (effect) {
                case Talk.SLAM -> {
                    b.setScaleX(3.2f);
                    b.setScaleY(3.2f);
                    b.setAlpha(0);
                    b.animate().scaleX(1).scaleY(1).alpha(1).setDuration(190)
                        .setInterpolator(new android.view.animation.AccelerateInterpolator(1.6f));
                    talk.shake(this);
                }
                case Talk.LOUD -> {
                    b.animate().scaleX(1.35f).scaleY(1.35f).setDuration(220).setInterpolator(Look.EASE).withEndAction(() ->
                        b.animate().scaleX(1).scaleY(1).setDuration(320).setInterpolator(new android.view.animation.OvershootInterpolator(2)));
                }
                case Talk.GENTLE -> {
                    b.setScaleX(.6f);
                    b.setScaleY(.6f);
                    b.setAlpha(.2f);
                    b.animate().scaleX(1).scaleY(1).alpha(1).setDuration(1400).setInterpolator(Look.EASE);
                }
                default -> {
                    b.setScaleX(.9f);
                    b.setScaleY(.9f);
                    b.setTranslationY(dp(14));
                    b.setAlpha(0);
                    b.animate().scaleX(1).scaleY(1).alpha(1).translationY(0).setDuration(180).setInterpolator(Look.EASE);
                    if (effect == Talk.BALLOONS || effect == Talk.CONFETTI) talk.sky().go(effect);
                }
            }
        });
    }
}
