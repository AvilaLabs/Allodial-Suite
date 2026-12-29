package org.avilalabs.allodialmessages;

import android.graphics.drawable.InsetDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;

/** All the games to choose from, in the place of the keyboard. Each one plays a little by itself. */
final class GameSheet extends FrameLayout {
    private final MainActivity on;
    private final Talk talk;
    private final ArrayList<Show.Demo> demos = new ArrayList<>();
    private int begins, at;
    private ScrollView shelf;

    GameSheet(Talk talk) {
        super(talk.on);
        on = talk.on;
        this.talk = talk;
        all();
    }

    void stop() {
        demos.forEach(Show.Demo::stop);
        demos.clear();
    }

    private int room() { return on.getResources().getDisplayMetrics().widthPixels - on.bars().left - on.bars().right - 2 * side(); }

    private int side() { return Look.dp(on, 16); }

    private void put(LinearLayout c) {
        stop();
        removeAllViews();
        c.setPadding(side(), Look.dp(on, 14), side(), Look.dp(on, 14));
        addView(shelf = Look.scroll(c));
    }

    private void all() {
        LinearLayout in = Look.column(on);
        put(in);
        int gap = Look.dp(on, 10), count = Math.max(3, room() / Look.dp(on, 140));
        int w = (room() - (count - 1) * gap) / count;
        for (int i = 0; i < Games.ALL.length; i += count) {
            LinearLayout row = Look.row(on);
            row.setGravity(Gravity.TOP);
            for (int k = i; k < Math.min(Games.ALL.length, i + count); k++) {
                int kind = Games.ALL[k];
                LinearLayout one = Look.column(on);
                one.addView(frame(w, w, kind, -1, Look.dp(on, 18)));
                TextView t = Look.text(on, Games.name(kind), 13.5f, R.color.ink);
                t.setGravity(Gravity.CENTER);
                t.setPadding(0, Look.dp(on, 6), 0, 0);
                one.addView(t);
                one.setContentDescription(Games.name(kind));
                one.setAccessibilityDelegate(Look.BUTTON);
                one.setOnClickListener(v -> {
                    at = shelf.getScrollY();
                    about(kind);
                });
                Look.gives(one);
                LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, LayoutParams.WRAP_CONTENT);
                if (k > i) p.leftMargin = gap;
                row.addView(one, p);
            }
            Look.add(in, row, i == 0 ? 0 : 12);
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
        // Nine that move at once are too much, for the eye and for the battery. The one that is picked plays.
        demos.add(new Show.Demo(on, g, kind, wait));
        return f;
    }

    /** One of them. The button to play is at the top, so it is in sight however low the keyboard is. */
    private void about(int kind) {
        LinearLayout in = Look.column(on);
        put(in);
        LinearLayout top = Look.row(on);
        top.addView(Look.button(on, R.drawable.i_back, on.getColor(R.color.ink), "All games", () -> {
            all();
            shelf.post(() -> shelf.scrollTo(0, at));
        }), new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        ((LinearLayout.LayoutParams) top.getChildAt(0).getLayoutParams()).leftMargin = -Look.dp(on, 10);
        TextView t = Look.weight(Look.text(on, Games.name(kind), 20, R.color.ink), 560);
        t.setAccessibilityHeading(true);
        t.setPadding(Look.dp(on, 4), 0, Look.dp(on, 8), 0);
        Look.add(top, t, 0, 0, 1);
        // Where each plays a round of their own nobody begins, and where the course comes from both phones there is nothing to see
        // until the other one has answered.
        boolean rounds = Games.shared(kind);
        Look.add(top, Look.pill(on, Look.FULL, rounds ? "Send" : "Play", () -> {
            if (rounds) on.command("game", talk.n, kind + begins, 0);
            else GamePage.start(on, talk.n, kind, begins, talk.name(), e -> GamePage.begun(on, talk, e));
            talk.lower();
        }), 0, LayoutParams.WRAP_CONTENT, 0);
        Look.add(in, top, 0);
        LinearLayout who = Look.row(on);
        who.setBackground(Look.round(on.getColor(R.color.on), Look.dp(on, 24)));
        begins = 0;
        // The letters can be six or seven.
        String[] names = rounds ? kind == Games.SIX ? new String[] {"Six letters", "Seven letters"} : new String[0]
            : new String[] {talk.name() + " first", "Me first", "Toss a coin"};
        TextView[] all = new TextView[names.length];
        for (int i = 0; i < all.length; i++) {
            int k = i;
            all[i] = Look.weight(Look.text(on, names[i], 14, R.color.ink), 500);
            all[i].setGravity(Gravity.CENTER);
            all[i].setSingleLine();
            all[i].setEllipsize(android.text.TextUtils.TruncateAt.END);
            all[i].setMinHeight(Look.dp(on, 48));
            all[i].setPadding(Look.dp(on, 6), 0, Look.dp(on, 6), 0);
            all[i].setAccessibilityDelegate(Look.BUTTON);
            all[i].setOnClickListener(v -> {
                begins = k;
                choose(all);
            });
            Look.add(who, all[i], 0, 0, 1);
        }
        choose(all);
        if (names.length > 0) Look.add(in, who, 12);
        LinearLayout r = Look.row(on);
        r.setGravity(Gravity.TOP);
        int w = Math.min(Math.round(room() * .42f), Look.dp(on, 190));
        r.addView(frame(w, 0, kind, 350, Look.dp(on, 18)));
        LinearLayout how = Look.column(on);
        how.setPadding(Look.dp(on, 14), 0, 0, 0);
        int i = 0;
        for (String l : Games.how(kind)) Look.add(how, Look.text(on, l, 14.5f, R.color.mid), i++ == 0 ? 0 : 7);
        Look.add(r, how, 0, 0, 1);
        Look.add(in, r, 14);
        Look.rise(in, 8);
    }

    private void choose(TextView[] all) {
        for (int i = 0; i < all.length; i++) {
            boolean is = i == begins;
            all[i].setSelected(is);
            all[i].setTextColor(on.getColor(is ? R.color.ink : R.color.mid));
            all[i].setBackground(new InsetDrawable(Look.round(is ? on.getColor(R.color.main) : 0, Look.dp(on, 21)), Look.dp(on, 3)));
        }
    }
}
