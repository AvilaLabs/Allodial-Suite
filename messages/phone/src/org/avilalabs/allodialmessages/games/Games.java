package org.avilalabs.allodialmessages;

import org.json.JSONArray;
import org.json.JSONObject;

/** What the app knows about the games by itself: their order, their words and their drawings. The rules are in Rust. */
final class Games {
    static final int FOUR = 1, EIGHT = 2, SEA = 3, CHESS = 4, CUPS = 5, DRAUGHTS = 6, REVERSI = 7, DOTS = 8, FIVE = 9,
        SIX = 10, SEVEN = 11, HUNT = 12, BLOCKS = 13,
        MANCALA = 14, LIAR = 15, SKETCH = 16;
    static final int ARCHERY = 17, DARTS = 18, BASKET = 19, GOLF = 20, CROKINOLE = 21;
    static final int[] ALL = {EIGHT, SEA, CHESS, FOUR, CUPS, DRAUGHTS, REVERSI, DOTS, FIVE, SIX, HUNT, BLOCKS,
        MANCALA, LIAR, SKETCH,
        ARCHERY, DARTS, BASKET, GOLF, CROKINOLE};

    private Games() { }

    /** Whether each plays a round of their own, whenever they want. */
    static boolean rounds(int kind) { return kind >= SIX && kind <= BLOCKS || kind == BASKET; }

    /** Whether something flies or rolls as soon as the finger lets go. */
    static boolean flies(int kind) { return kind >= ARCHERY && kind <= CROKINOLE; }

    /** Whether there is something to watch in a move that the rules work out. */
    static boolean rolls(int kind) { return kind == EIGHT || kind == CUPS || flies(kind); }

    /** Whether both do the same thing, each when it suits, after both phones have mixed it. Then nobody begins. */
    static boolean shared(int kind) { return rounds(kind) || kind == ARCHERY || kind == GOLF; }

    static String name(int kind) {
        return switch (kind) {
            case FOUR -> "Four in a row";
            case EIGHT -> "Eight ball";
            case SEA -> "Sea battle";
            case CHESS -> "Chess";
            case CUPS -> "Cups";
            case DRAUGHTS -> "Checkers";
            case REVERSI -> "Reversi";
            case DOTS -> "Dots and boxes";
            case FIVE -> "Five in a row";
            case SIX, SEVEN -> "Anagrams";
            case HUNT -> "Word hunt";
            case BLOCKS -> "Letter blocks";
            case MANCALA -> "Mancala";
            case LIAR -> "Liar's dice";
            case SKETCH -> "Draw and guess";
            case ARCHERY -> "Archery";
            case DARTS -> "Darts";
            case BASKET -> "Basketball";
            case GOLF -> "Mini golf";
            case CROKINOLE -> "Crokinole";
            default -> "A new game";
        };
    }

    static String[] how(int kind) {
        return switch (kind) {
            case FOUR -> new String[] {"Drop a disc into a column.", "Four in a row wins, in any direction."};
            case EIGHT -> new String[] {"Drag to aim, then pull the cue down and let go.",
                "Pocket all your solids or stripes, then the eight ball.",
                "After a foul, your opponent can place the cue ball anywhere."};
            case SEA -> new String[] {"Hide your five ships.",
                "Choose three squares each turn and fire.", "Sink all five to win."};
            case CHESS -> new String[] {"Tap a piece to see its moves.",
                "Castling, en passant and promotion all work.",
                "Threefold repetition and the fifty-move rule end in a draw."};
            case CUPS -> new String[] {"Swipe up to throw. The faster you swipe, the farther it goes.",
                "You get two throws per turn. Make both to go again.", "Clear all ten cups to win."};
            case DRAUGHTS -> new String[] {"Move diagonally forward, one square at a time.",
                "Jump over a piece to capture it. If you can jump, you must.", "Reach the far side to become a king, which can also move "
                    + "backward."};
            case REVERSI -> new String[] {"Place a piece so that you trap your opponent’s between two of yours.",
                "The trapped pieces become yours.", "The most pieces at the end wins. Corners can\'t be flipped."};
            case DOTS -> new String[] {"Draw a line between two dots.", "Complete a box to claim it and go again.",
                "Most boxes win."};
            case FIVE -> new String[] {"Place a stone where two lines cross.", "Five in a row wins, in any direction."};
            case SIX, SEVEN -> new String[] {"Make words out of the letters. You have one minute.",
                "You both get the same letters. Play whenever you like.", "Longer words score much more."};
            case HUNT -> new String[] {"Drag from letter to letter, in any direction. You have 80 seconds.",
                "You both get the same letters. Play whenever you like.", "Longer words score much more."};
            case BLOCKS -> new String[] {"Move the blocks together into words, across or down. You have 80 seconds.",
                "You both get the same blocks. Play whenever you like.", "Longer words score much more."};
            case MANCALA -> new String[] {"Pick a pit to drop its stones one by one around the board and into your store.",
                "If your last stone lands in your store, go again. If it lands in an empty pit on your side, you capture it and the stones "
                    + "across from it.",
                "The game ends when one side is empty. The most stones wins."};
            case LIAR -> new String[] {"You each have five dice under a cup. Only you can see yours.",
                "Bid how many of a number are under both cups. Each bid has to raise the count or the number.",
                "Ones are wild, so you can’t bid on them.",
                "Don't believe a bid? Call \"Liar!\" Whoever is wrong loses a die. Lose all your dice and you lose."};
            case SKETCH -> new String[] {"Pick one of three words and draw it. The other person guesses it from twelve letters.",
                "Then you switch. You get five guesses per drawing, and fewer guesses wins."};
            case ARCHERY -> new String[] {"Pull the string, aim, and let go before your arm gets tired.",
                "Watch the wind. It changes with every arrow and is the same for both of you.",
                "Three rounds of three arrows, each from farther away."};
            case DARTS -> new String[] {"Flick up to throw. The faster you flick, the higher the dart lands.",
                "You start with 301 and get three darts per turn. The outer ring counts double and the inner ring triple.",
                "You have to finish on exactly zero. If you go over, the turn doesn't count."};
            case BASKET -> new String[] {"Flick the ball at the hoop. You have 45 seconds.",
                "The hoop starts moving after 15 seconds.",
                "Play whenever you like. You’ll see the result when you’ve both played."};
            case GOLF -> new String[] {"Pull back and let go. The farther you pull, the harder the shot.",
                "Four holes, the same for both of you. Sand slows the ball, arrows show slopes, and water costs a stroke.",
                "The limit is seven strokes per hole, which counts as eight. Fewest strokes wins."};
            case CROKINOLE -> new String[] {"Pull a disc back and let go. Drag along the line to move it.",
                "If your opponent has discs on the board, you have to hit one, or your disc is removed.",
                "The hole is worth 20, and the rings 15, 10 and 5. You get eight discs each."};
            default -> new String[0];
        };
    }

    static GameView view(MainActivity on, int kind) {
        return switch (kind) {
            case FOUR -> new FourView(on);
            case EIGHT -> new PoolView(on);
            case SEA -> new SeaView(on);
            case CHESS -> new ChessView(on);
            case CUPS -> new CupsView(on);
            case DRAUGHTS -> new DraughtsView(on);
            case REVERSI -> new ReversiView(on);
            case DOTS -> new DotsView(on);
            case SIX, SEVEN -> new AnagramView(on);
            case HUNT -> new HuntView(on);
            case BLOCKS -> new BlocksView(on);
            case MANCALA -> new MancalaView(on);
            case LIAR -> new LiarView(on);
            case SKETCH -> new SketchView(on);
            case ARCHERY -> new ArcheryView(on);
            case DARTS -> new DartsView(on);
            case BASKET -> new BasketView(on);
            case GOLF -> new GolfView(on);
            case CROKINOLE -> new CrokinoleView(on);
            default -> new FiveView(on);
        };
    }

    static boolean over(JSONObject e) { return e.has("end"); }

    static boolean won(JSONObject e) { return e.optString("end").equals("won"); }

    /** One line about how it stands. `name` is the other one. */
    static String status(JSONObject e, String name) {
        if (e.optInt("game") == 0) return "This game needs a newer version of the app.";
        if (over(e)) return switch (e.optString("end")) {
            case "won" -> "You won";
            case "lost" -> name + " won";
            default -> e.optString("why").equals("apart") ? "Couldn't be finished" : "No one won";
        };
        JSONObject v = e.optJSONObject("view");
        if (rounds(e.optInt("game"))) return e.optBoolean("tossing") || v == null ? e.optInt("game") == BASKET ? "Getting ready" : "Shuffling the letters" : switch (v.optString("phase")) {
            case "ready" -> "Your turn";
            case "play" -> "Your turn";
            case "show" -> e.optInt("game") == BASKET ? "Comparing the throws" : "Comparing the words";
            default -> v.optString("other").equals("play") ? name + " is playing" : name + "'s turn";
        };
        if (e.optBoolean("tossing")) return e.optInt("begins") == 2 ? "Tossing a coin" : "Getting ready";
        if (e.optInt("game") == ARCHERY && !e.optBoolean("turn")) return v != null && v.optString("phase").equals("show") ? "Comparing the arrows" : name + "'s turn";
        if (e.optBoolean("turn")) return v != null && v.optString("phase").equals("place") ? "Hide your ships" : "Your turn";
        if (v != null && v.optString("phase").equals("wait")) return name + " hides the ships";
        if (v != null && !v.optString("flying").isEmpty()) return "Waiting for the answer";
        if (e.optInt("game") == LIAR && v != null && !v.optString("phase").equals("bid"))
            return v.optString("phase").equals("show") ? "Lifting the cups" : "Shaking the dice";
        return name + "'s turn";
    }

    /** Why it ended, or what is special right now. */
    static String more(JSONObject e, String name) {
        JSONObject v = e.optJSONObject("view");
        if (v == null) v = new JSONObject();
        boolean won = won(e);
        if (over(e)) return switch (e.optString("why")) {
            case "apart" -> "Some moves were lost when a phone was replaced. This game doesn't count.";
            case "gave-up" -> won ? name + " gave up." : "You gave up.";
            case "mate" -> "Checkmate.";
            case "stalemate" -> "Stalemate.";
            case "again" -> "Draw by repetition.";
            case "quiet" -> "Draw by the move limit.";
            case "bare" -> "Neither side can win.";
            case "agreed" -> "Draw by agreement.";
            case "no-move" -> won ? name + " has no moves left." : "You have no moves left.";
            case "full" -> "The board is full.";
            case "eight" -> "You sank the eight ball.";
            case "eight-early" -> won ? name + " sank the eight ball too early." : "You sank the eight ball too early.";
            case "sunk" -> won ? v.optString("checked").equals("1") ? "All five ships are sunk."
                : "All five ships are sunk." : "Your ships are gone.";
            case "lied" -> won ? name + "'s phone reported wrong hits." : "This phone reported wrong hits.";
            case "both-clear" -> "Both tables are clear.";
            case "stones", "boxes" -> count(e, v);
            case "words" -> points(v);
            case "stores" -> stores(e, v);
            case "dice" -> LiarView.told(v, name);
            case "sketch" -> SketchView.over(v, name);
            case "points" -> hits(v);
            case "zero" -> won ? "You got to zero first." : name + " got to zero first.";
            case "baskets", "strokes", "discs" -> tally(e, v);
            case "changed" -> e.optInt("game") >= ARCHERY ? won ? name + "'s phone changed its hidden pieces." : "This "
                + "phone changed its hidden pieces."
                : won ? name + "'s word list was changed after sending." : "This phone’s word list was changed after sending.";
            default -> "";
        };
        if (rounds(e.optInt("game")) && !e.optBoolean("tossing")) return switch (v.optString("phase")) {
            case "ready" -> (v.optString("other").equals("done") ? name + " has played. " : "") + "The clock starts when you tap the "
                + "button.";
            case "wait" -> e.optInt("game") == BASKET ? "You see the result when " + name + " has played too." : "You see both lists when " + name + " has played too.";
            case "show" -> "Waiting for " + name + "'s phone.";
            default -> "";
        };
        if (e.optInt("game") == ARCHERY && !e.optBoolean("tossing")) return archery(v, name);
        if (e.optInt("game") >= DARTS && !e.optBoolean("tossing")) return flick(e, v, name);
        if (e.optBoolean("tossing")) return "Waiting for " + name + "'s phone.";
        if (e.optInt("game") == CHESS && v.optString("offered").equals("1"))
            return e.optBoolean("turn") ? name + " offers a draw." : "You offered a draw.";
        if (!v.optString("check").isEmpty()) return "Check.";
        if (v.optString("passed").equals("1")) return e.optBoolean("turn") ? name + " had no move." : "You had no move.";
        if (v.optString("phase").equals("place") && e.optBoolean("turn")) return "Drag a ship to move it. Tap to rotate.";
        if (e.optInt("game") == EIGHT) return pool(e, v, name);
        if (e.optInt("game") == SKETCH) return SketchView.more(e, v, name);
        if (e.optInt("game") == LIAR) return v.optString("phase").equals("show") ? "Waiting for " + name + "'s phone."
            : !v.optString("bids").isEmpty() ? ""
            : v.optString("round").equals("1") && e.optBoolean("turn") ? "Tap your cup to see your dice, then make a bid." : LiarView.told(v, name);
        if (v.optString("again").equals("1")) return (e.optBoolean("turn") ? "Into your store, so you go" : "Into the store, so " + name + " goes") + " again.";
        if (v.optString("last").equals("1") && e.optInt("game") == CUPS) return "The last two throws.";
        if (e.optInt("game") == MANCALA && e.optBoolean("turn")) {
            String[] pits = v.optString("pits").split(",", -1);
            if (pits.length > 6 && pits[6].isEmpty()) return "Tap one of your pits.";
        }
        return "";
    }

    private static String pool(JSONObject e, JSONObject v, String name) {
        boolean turn = e.optBoolean("turn");
        // A foul was made by whoever doesn't have the turn now.
        String did = switch (v.optString("foul")) {
            case "white" -> turn ? name + " sank the cue ball. " : "You sank the cue ball. ";
            case "nothing" -> turn ? name + " hit nothing. " : "You hit nothing. ";
            case "wrong" -> turn ? name + " hit a wrong ball first. " : "You hit a wrong ball first. ";
            case "cushion" -> "No ball reached a cushion after that. ";
            default -> "";
        };
        if (!did.isEmpty()) return did + (turn ? "Place the cue ball anywhere." : name + " puts it anywhere.");
        if (!v.optString("broken").equals("1")) return turn ? "Break!" : "";
        return switch (v.optString("group")) {
            case "1" -> "You’re solids.";
            case "2" -> "You\'re stripes.";
            default -> "The first ball pocketed decides who is solids or stripes.";
        };
    }

    static int[] numbers(String s) {
        if (s.isEmpty()) return new int[0];
        String[] parts = s.split("[ ,-]");
        int[] n = new int[parts.length];
        for (int i = 0; i < n.length; i++) n[i] = Integer.parseInt(parts[i]);
        return n;
    }

    /** Who has how many, in the games where that decides. */
    private static String count(JSONObject e, JSONObject v) {
        int[] b = numbers(v.optString(e.optInt("game") == DOTS ? "boxes" : "board"));
        int me = e.optBoolean("first") ? 1 : 2, mine = 0, theirs = 0;
        for (int x : b) {
            if (x == me) mine++;
            else if (x != 0) theirs++;
        }
        return mine + " to " + theirs + ".";
    }

    private static String stores(JSONObject e, JSONObject v) {
        String[] all = v.optString("pits").split(",", -1);
        int me = e.optBoolean("first") ? 6 : 13;
        if (all.length != 14) return "";
        return stones(all[me]) + " to " + stones(all[19 - me]) + ".";
    }

    private static int stones(String pit) { return pit.isEmpty() ? 0 : pit.split("\\.").length; }

    private static String points(JSONObject v) {
        int n = Math.abs(v.optInt("points") - v.optInt("their_points"));
        return n == 0 ? "You have the same points." : "By " + WordView.number(n) + " points.";
    }

    /** The rounds of archery: what there is to do now. */
    private static String archery(JSONObject v, String name) {
        String[] far = v.optString("far").split(" "), mine = v.optString("mine").split(";");
        int r = v.optInt("round"), shot = mine.length > r && !mine[r].isEmpty() ? mine[r].split(" ").length : 0;
        return switch (v.optString("phase")) {
            case "shoot" -> "Round " + (r + 1) + " of 3, " + far[Math.min(r, far.length - 1)] + " meters. " + (shot == 0 ? "Three arrows." : shot == 1 ? "Two arrows left." : "One arrow left.");
            case "wait" -> "You see all the arrows when " + name + " has shot too.";
            default -> "Waiting for " + name + "'s phone.";
        };
    }

    /** What there is to know before the next throw or stroke. */
    private static String flick(JSONObject e, JSONObject v, String name) {
        boolean turn = e.optBoolean("turn");
        switch (e.optInt("game")) {
            case DARTS -> {
                int left = v.optInt("left");
                if (left == 3 && v.optString(turn ? "their-last" : "last").equals("bust")) return turn ? name + " went over. That turn "
                    + "didn't count." : "You went over. "
                    + "That turn didn't count.";
                return !turn ? "" : left == 3 ? "Three darts." : left == 2 ? "Two darts left." : "One dart left.";
            }
            case GOLF -> {
                int[] pars = numbers(v.optString("pars"));
                int h = v.optInt("hole");
                return h < pars.length ? "Hole " + (h + 1) + " of " + pars.length + ", par " + pars[h] + "." : "";
            }
            default -> {
                if (!turn) return "";
                for (String d : v.optString("discs").split(" ")) if (!d.isEmpty() && Integer.parseInt(d.substring(0, d.indexOf(','))) / 8 != v.optInt("side")) return "You have to hit one of theirs.";
                return "Aim for the middle.";
            }
        }
    }

    /** The result of the games that are counted at the end. */
    private static String tally(JSONObject e, JSONObject v) {
        int[] n = {0, 0};
        for (int i = 0; i < 2; i++) {
            String s = v.optString(i == 0 ? "mine" : "theirs");
            if (e.optInt("game") == BASKET) {
                for (String one : s.split(" ")) if (!one.isEmpty()) n[i] += Integer.parseInt(one.substring(one.lastIndexOf(',') + 1));
            } else for (int x : numbers(s)) n[i] += x;
        }
        return n[0] + " to " + n[1] + (e.optInt("game") == GOLF ? " strokes." : " points.");
    }

    /** All that was shot, for both. */
    private static String hits(JSONObject v) {
        int[] n = new int[2];
        for (int i = 0; i < 2; i++)
            for (String a : v.optString(i == 0 ? "mine" : "theirs").split("[ ;]"))
                if (!a.isEmpty()) n[i] += Math.max(0, Integer.parseInt(a.substring(a.lastIndexOf(',') + 1)));
        return n[0] == n[1] ? n[0] + " to " + n[1] + ", and the tens decided." : n[0] + " to " + n[1] + ".";
    }

    /** They won, we won, nobody. */
    static int[] score(JSONObject e) {
        JSONArray s = e.optJSONArray("score");
        int[] n = new int[3];
        for (int i = 0; s != null && i < 3; i++) n[i] = Integer.parseInt(s.optString(i, "0"));
        return n;
    }

    static String hex(int... bytes) {
        StringBuilder s = new StringBuilder();
        for (int b : bytes) s.append(String.format("%02x", b & 255));
        return s.toString();
    }
}
