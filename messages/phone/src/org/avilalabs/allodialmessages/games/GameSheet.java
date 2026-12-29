package org.avilalabs.allodialmessages;

import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;

/** All the games to choose from. Each one plays a little by itself. */
final class GameSheet extends Sheet {
    private final Talk talk;
    private final ArrayList<Show.Demo> demos = new ArrayList<>();
    private int begins;

    GameSheet(Talk talk) {
        super(talk.on, "Play a game");
        this.talk = talk;
        all();
    }

    private void stop() {
        demos.forEach(Show.Demo::stop);
        demos.clear();
    }

    @Override void ended() { stop(); }

    private void all() {
        stop();
        int gap = Look.dp(on, 10), count = 3;
        int w = (on.getResources().getDisplayMetrics().widthPixels - 2 * (in.getPaddingLeft() + in.getPaddingLeft() / 3) - 2 * gap) / count;
        w = Math.min(w, Look.dp(on, 150));
        for (int i = 0; i < Games.ALL.length; i += count) {
            LinearLayout row = Look.row(on);
            row.setGravity(Gravity.TOP);
            for (int k = i; k < Math.min(i + count, Games.ALL.length); k++) {
                int kind = Games.ALL[k];
                LinearLayout one = Look.column(on);
                FrameLayout f = frame(w, w, kind, 300 + 430 * k, Look.dp(on, 18));
                one.addView(f);
                TextView t = Look.text(on, Games.name(kind), 13.5f, R.color.ink);
                t.setGravity(Gravity.CENTER);
                t.setPadding(0, Look.dp(on, 6), 0, 0);
                one.addView(t);
                one.setContentDescription(Games.name(kind));
                one.setAccessibilityDelegate(Look.BUTTON);
                one.setOnClickListener(v -> about(kind));
                LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, LayoutParams.WRAP_CONTENT);
                if (k > i) p.leftMargin = gap;
                row.addView(one, p);
            }
            Look.add(in, row, 14);
        }
    }

    /** A board that is cut to a tile. Without a height it is as high as the board, if there is room. */
    private FrameLayout frame(int w, int h, int kind, int wait, float round) {
        FrameLayout f = new FrameLayout(on);
        f.setBackground(Look.round(on.getColor(R.color.on), round));
        f.setClipToOutline(true);
        GameView g = Games.view(on, kind);
        g.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        float high = g.cardHigh();
        if (h == 0) h = Math.round(w * Math.min(high, .9f));
        // So large that nothing stays empty.
        int bw = Math.round(high >= (float) h / w ? w : h / high), bh = Math.round(bw * high);
        f.addView(g, new FrameLayout.LayoutParams(bw, bh, bw > w ? Gravity.START : Gravity.CENTER));
        f.setLayoutParams(new LinearLayout.LayoutParams(w, h));
        demos.add(new Show.Demo(on, g, kind, wait));
        return f;
    }

    private void about(int kind) {
        stop();
        in.removeAllViews();
        int w = on.getResources().getDisplayMetrics().widthPixels - 2 * (in.getPaddingLeft() + in.getPaddingLeft() / 3);
        TextView back = Look.pill(on, Look.PLAIN, "All games", () -> {
            in.removeAllViews();
            TextView t = Look.weight(Look.text(on, "Play a game", 20, R.color.ink), 450);
            t.setAccessibilityHeading(true);
            Look.add(in, t, 0);
            all();
            Look.rise(in, 8);
        });
        back.setPadding(0, back.getPaddingTop(), Look.dp(on, 22), back.getPaddingBottom());
        Look.add(in, back, -8, LayoutParams.WRAP_CONTENT, 0);
        in.addView(frame(w, 0, kind, 350, Look.dp(on, 20)));
        TextView t = Look.title(on, Games.name(kind));
        t.setTextSize(26);
        Look.add(in, t, 16);
        for (String l : Games.how(kind)) Look.add(in, Look.text(on, l, 15.5f, R.color.mid), 7);
        LinearLayout who = Look.row(on);
        who.setBackground(Look.round(on.getColor(R.color.on), Look.dp(on, 24)));
        begins = 0;
        // Where each plays a round of their own nobody begins. The letters can be six or seven there.
        boolean rounds = Games.rounds(kind);
        String[] names = rounds ? kind == Games.SIX ? new String[] {"Six letters", "Seven letters"} : new String[0]
            : new String[] {talk.name() + " begins", "I begin", "Toss a coin"};
        TextView[] all = new TextView[names.length];
        for (int i = 0; i < all.length; i++) {
            int k = i;
            all[i] = Look.weight(Look.text(on, names[i], 14, R.color.ink), 500);
            all[i].setGravity(Gravity.CENTER);
            all[i].setSingleLine();
            all[i].setEllipsize(android.text.TextUtils.TruncateAt.END);
            all[i].setMinHeight(Look.dp(on, 44));
            all[i].setPadding(Look.dp(on, 6), 0, Look.dp(on, 6), 0);
            all[i].setAccessibilityDelegate(Look.BUTTON);
            all[i].setOnClickListener(v -> {
                begins = k;
                choose(all);
            });
            Look.add(who, all[i], 0, 0, 1);
        }
        choose(all);
        if (names.length > 0) Look.add(in, who, 18);
        Look.add(in, Look.pill(on, Look.FULL, rounds ? "Send" : "Play", () -> {
            close();
            // The letters come from both phones, so there is nothing to see until the other one has answered.
            if (rounds) on.command("game", talk.n, kind + begins, 0);
            else GamePage.start(on, talk.n, kind, begins, talk.name(), e -> on.push(new GamePage(on, talk.n, e, talk.name(), null)));
        }), 12);
        Look.rise(in, 8);
    }

    private void choose(TextView[] all) {
        for (int i = 0; i < all.length; i++) {
            boolean is = i == begins;
            all[i].setSelected(is);
            all[i].setTextColor(on.getColor(is ? R.color.ink : R.color.mid));
            android.graphics.drawable.GradientDrawable g = Look.round(is ? on.getColor(R.color.main) : 0, Look.dp(on, 21));
            all[i].setBackground(new android.graphics.drawable.InsetDrawable(g, Look.dp(on, 3)));
        }
    }
}
