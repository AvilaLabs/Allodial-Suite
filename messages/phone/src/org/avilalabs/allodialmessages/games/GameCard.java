package org.avilalabs.allodialmessages;

import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** A game in the conversation, with its board as it is now. There is one for each game, and it goes along with the last move. */
final class GameCard extends LinearLayout {
    private final Talk talk;
    private final MainActivity on;
    private final FrameLayout place;
    private final TextView name, how, score;
    private GameView board;
    private Show show;
    private JSONObject e = new JSONObject();

    GameCard(Talk talk) {
        super(talk.on);
        this.talk = talk;
        on = talk.on;
        setOrientation(VERTICAL);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        float r = Look.dp(on, 22);
        GradientDrawable d = Look.round(on.getColor(R.color.side), r);
        setBackground(d);
        setClipToOutline(true);
        GradientDrawable line = Look.round(0, r);
        line.setStroke(Look.dp(on, 1), on.getColor(R.color.line));
        setForeground(line);
        place = new FrameLayout(on);
        addView(place);
        LinearLayout under = Look.row(on);
        int side = Look.dp(on, 15);
        under.setPadding(side, Look.dp(on, 10), side, Look.dp(on, 12));
        LinearLayout words = Look.column(on);
        name = Look.weight(Look.text(on, "", 15, R.color.ink), 550);
        how = Look.text(on, "", 14, R.color.mid);
        words.addView(name);
        words.addView(how);
        Look.add(under, words, 0, 0, 1);
        score = Look.text(on, "", 14, R.color.dim);
        score.setGravity(Gravity.END);
        Look.add(under, score, 0, LayoutParams.WRAP_CONTENT, 0);
        addView(under);
    }

    /** The width of all cards. */
    static int wide(MainActivity on) { return Math.min(Look.dp(on, 268), on.getResources().getDisplayMetrics().widthPixels * 3 / 4); }

    boolean is(String id) { return e.optString("id").equals(id); }

    void set(JSONObject e) {
        this.e = e;
        int kind = e.optInt("game");
        String who = talk.name();
        name.setText(Games.name(kind));
        how.setText(Games.status(e, who));
        boolean turn = e.optBoolean("turn");
        Look.weight(how, turn ? 550 : 400);
        how.setTextColor(on.getColor(turn || Games.won(e) ? R.color.accent : R.color.mid));
        int[] s = Games.score(e);
        score.setText(s[0] + s[1] == 0 ? "" : s[1] + " : " + s[0]);
        if (kind == 0) return;
        if (board == null) {
            board = Games.view(on, kind);
            board.who = who;
            int w = wide(on);
            place.addView(board, new FrameLayout.LayoutParams(w, Math.round(w * board.cardHigh())));
            board.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            show = new Show(on, board, () -> { });
        }
        show.set(talk.n, e, -1);
    }

    /** How it is read aloud. The row does that for all it shows. */
    String says() {
        int[] s = Games.score(e);
        return name.getText() + ". " + how.getText() + (s[0] + s[1] == 0 ? "" : ". You " + s[1] + ", " + talk.name() + " " + s[0]);
    }

    GameView board() { return board; }

    void open() {
        if (e.optInt("game") == 0) {
            on.tell("This game needs a newer version of the app.");
            return;
        }
        on.push(new GamePage(on, talk.n, e, talk.name(), this));
    }
}
