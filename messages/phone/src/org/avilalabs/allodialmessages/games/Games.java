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
            case FOUR -> new String[] {"Drop a disc into a column.", "Four next to each other win, also slanted.",
                "Watch what your disc makes room for."};
            case EIGHT -> new String[] {"Drag to aim, then pull the cue down and let go.",
                "Pocket all full or all striped balls, and then the eight.",
                "After a foul the other one puts the white ball where they like."};
            case SEA -> new String[] {"Hide five ships. Nobody sees them, and both phones check it at the end.",
                "Choose three squares each turn and fire.", "Whoever sinks all five first has won."};
            case CHESS -> new String[] {"Tap a piece to see where it can go.",
                "All rules count: castling, taking in passing, and a pawn that arrives becomes what you choose.",
                "The same position three times, or fifty quiet moves, is a draw."};
            case CUPS -> new String[] {"Swipe up to throw. How fast you swipe is how far it goes.",
                "You have two throws. If both go in, you get them again.", "Clear all ten cups to win."};
            case DRAUGHTS -> new String[] {"Go forward on the dark squares, one step at a time.",
                "Jump over a piece to take it. If you can, you have to.", "At the far side a man becomes a king and can go back."};
            case REVERSI -> new String[] {"Put a stone so that others lie between it and one of yours.",
                "All of those turn over and are yours.", "Whoever has more at the end has won. Corners never turn."};
            case DOTS -> new String[] {"Draw a line between two dots.", "Whoever closes a box gets it, and draws again.",
                "Most boxes win."};
            case FIVE -> new String[] {"Put a stone where two lines cross.", "Five next to each other win, also slanted.",
                "An open row of three has to be stopped."};
            case SIX, SEVEN -> new String[] {"Make words out of the letters. You have one minute.",
                "You both get the same letters, and each of you plays when it suits.", "Long words are worth much more. At the end you see both lists."};
            case HUNT -> new String[] {"Drag from letter to letter, in any direction. You have 80 seconds.",
                "You both get the same letters, and each of you plays when it suits.", "Long words are worth much more. At the end you see both lists."};
            case BLOCKS -> new String[] {"Move the blocks together into words, across or down. You have 80 seconds.",
                "You both get the same blocks, and each of you plays when it suits.", "Long words are worth much more. At the end you see both lists."};
            case MANCALA -> new String[] {"Take all stones out of one of your pits. They fall one by one along the board, and into your store on the way.",
                "If the last one falls into your store, you go again. If it falls into an empty pit of yours, you get it and all stones across from it.",
                "When one side is empty, the other one keeps what is left there. Most stones win."};
            case LIAR -> new String[] {"Each of you has five dice under a cup. Lift yours to look at them. The other one never sees them.",
                "Say how many of a number lie under both cups together. Each bid has to be higher: more dice, or as many of a higher number.",
                "Ones count as every number, so nobody bids on them.",
                "If you don't believe a bid, say \"Liar!\" and both cups are lifted. Whoever was wrong loses a die. Without dice you have lost."};
            case SKETCH -> new String[] {"Pick one of three things and draw it. The other one watches how it came to be and puts the word together from twelve letters.",
                "Then it is the other way around. There are five guesses for each drawing, and whoever needs fewer wins."};
            case ARCHERY -> new String[] {"Pull the string down, move the sight, and let go before your arm gets tired.",
                "Aim against the wind. You both get the same one, and it changes with every arrow.",
                "Three rounds of three arrows, each farther away. You see each other's arrows after every round."};
            case DARTS -> new String[] {"Flick up to throw. How fast you flick decides how high the dart lands.",
                "You both start with 301, and each turn has three darts. The narrow outer ring counts double, the inner one three times.",
                "You have to end at exactly zero. If you throw too much, the turn doesn't count."};
            case BASKET -> new String[] {"Flick the ball at the hoop. You have 45 seconds, and there is always another ball.",
                "After 15 seconds the hoop begins to move, and later it gets faster.",
                "Each of you plays when it suits. The hoop moves the same way for both, and you see the result when both have played."};
            case GOLF -> new String[] {"Pull back anywhere and let go. The farther you pull, the harder the shot.",
                "Four holes, and both play the same ones. Sand is slow, arrows show where it goes down, and water costs one stroke more.",
                "A hole ends after seven strokes and then counts eight. Fewest strokes win."};
            case CROKINOLE -> new String[] {"Pull a disc back and let go. Drag along the line to start from another place.",
                "If the other one has discs on the board, you have to touch one of them, or your disc comes off.",
                "The hole counts 20, and the rings count 15, 10 and 5 at the end. You have eight discs each."};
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
            default -> e.optString("why").equals("apart") ? "Couldn't be finished" : "Nobody won";
        };
        JSONObject v = e.optJSONObject("view");
        if (rounds(e.optInt("game"))) return e.optBoolean("tossing") || v == null ? e.optInt("game") == BASKET ? "Getting ready" : "Mixing the letters" : switch (v.optString("phase")) {
            case "ready" -> "Your turn";
            case "play" -> "Your clock is running";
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
            case "apart" -> "A phone was replaced twice in between, and its moves are lost. This game doesn't count.";
            case "gave-up" -> won ? name + " gave up." : "You gave up.";
            case "mate" -> "Checkmate.";
            case "stalemate" -> "Stalemate. There is no move left, and no check.";
            case "again" -> "The same position came three times.";
            case "quiet" -> "A long time passed without anything taken.";
            case "bare" -> "Nobody has enough left to win.";
            case "agreed" -> "You agreed on a draw.";
            case "no-move" -> won ? name + " has no move left." : "You have no move left.";
            case "full" -> "The board is full.";
            case "eight" -> "The eight is in.";
            case "eight-early" -> won ? name + " sank the eight too early." : "The eight went in too early.";
            case "sunk" -> won ? v.optString("checked").equals("1") ? "All five are sunk, and the answers were checked."
                : "All five are sunk." : "Your ships are gone.";
            case "lied" -> won ? name + "'s phone gave wrong answers." : "The answers from this phone were wrong.";
            case "both-clear" -> "Both tables are clear.";
            case "stones", "boxes" -> count(e, v);
            case "words" -> points(v);
            case "stores" -> stores(e, v);
            case "dice" -> LiarView.told(v, name);
            case "sketch" -> SketchView.over(v, name);
            case "points" -> hits(v);
            case "zero" -> won ? "You got to zero first." : name + " got to zero first.";
            case "baskets", "strokes", "discs" -> tally(e, v);
            case "changed" -> e.optInt("game") >= ARCHERY ? won ? name + "'s phone showed something else than it sent first." : "This phone showed something else than it sent first."
                : won ? name + "'s list is not the one that was sent first." : "The list from this phone is not the one that was sent first.";
            default -> "";
        };
        if (rounds(e.optInt("game")) && !e.optBoolean("tossing")) return switch (v.optString("phase")) {
            case "ready" -> (v.optString("other").equals("done") ? name + " has played. " : "") + "The clock starts with the button, and it doesn't stop.";
            case "wait" -> e.optInt("game") == BASKET ? "You see the result when " + name + " has played too." : "You see both lists when " + name + " has played too.";
            case "show" -> "It goes on when " + name + "'s phone has answered.";
            default -> "";
        };
        if (e.optInt("game") == ARCHERY && !e.optBoolean("tossing")) return archery(v, name);
        if (e.optInt("game") >= DARTS && !e.optBoolean("tossing")) return flick(e, v, name);
        if (e.optBoolean("tossing")) return "It goes on when " + name + "'s phone has answered.";
        if (e.optInt("game") == CHESS && v.optString("offered").equals("1"))
            return e.optBoolean("turn") ? name + " offers a draw." : "You offered a draw.";
        if (!v.optString("check").isEmpty()) return "Check.";
        if (v.optString("passed").equals("1")) return e.optBoolean("turn") ? name + " had no move." : "You had no move.";
        if (v.optString("phase").equals("place") && e.optBoolean("turn")) return "Drag a ship to move it, tap it to turn it.";
        if (e.optInt("game") == EIGHT) return pool(e, v, name);
        if (e.optInt("game") == SKETCH) return SketchView.more(e, v, name);
        if (e.optInt("game") == LIAR) return v.optString("phase").equals("show") ? "Both phones are needed for that, so it goes on when " + name + "'s is reached."
            : !v.optString("bids").isEmpty() ? ""
            : v.optString("round").equals("1") && e.optBoolean("turn") ? "Tap your cup to see your dice, then bid how many lie under both cups." : LiarView.told(v, name);
        if (v.optString("again").equals("1")) return (e.optBoolean("turn") ? "Into your store, so you go" : "Into the store, so " + name + " goes") + " again.";
        if (v.optString("last").equals("1") && e.optInt("game") == CUPS) return "The last two throws.";
        if (e.optInt("game") == MANCALA && e.optBoolean("turn")) {
            String[] pits = v.optString("pits").split(",", -1);
            if (pits.length > 6 && pits[6].isEmpty()) return "Tap one of your pits. They have the light rims.";
        }
        return "";
    }

    private static String pool(JSONObject e, JSONObject v, String name) {
        boolean turn = e.optBoolean("turn");
        // A foul was made by whoever doesn't have the turn now.
        String did = switch (v.optString("foul")) {
            case "white" -> turn ? name + " sank the white ball. " : "You sank the white ball. ";
            case "nothing" -> turn ? name + " hit nothing. " : "You hit nothing. ";
            case "wrong" -> turn ? name + " hit a wrong ball first. " : "You hit a wrong ball first. ";
            case "cushion" -> "No ball reached a cushion after that. ";
            default -> "";
        };
        if (!did.isEmpty()) return did + (turn ? "Put the white ball where you like." : name + " puts it anywhere.");
        if (!v.optString("broken").equals("1")) return turn ? "Open the game with a strong shot." : "";
        return switch (v.optString("group")) {
            case "1" -> "You have the full balls.";
            case "2" -> "You have the striped balls.";
            default -> "The first ball that goes in decides who has which.";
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
            default -> "It goes on when " + name + "'s phone has answered.";
        };
    }

    /** What there is to know before the next throw or stroke. */
    private static String flick(JSONObject e, JSONObject v, String name) {
        boolean turn = e.optBoolean("turn");
        switch (e.optInt("game")) {
            case DARTS -> {
                int left = v.optInt("left");
                if (left == 3 && v.optString(turn ? "their-last" : "last").equals("bust")) return turn ? name + " threw too much. That turn didn't count." : "That was too much. The turn didn't count.";
                return !turn ? "" : left == 3 ? "Three darts." : left == 2 ? "Two darts left." : "One dart left.";
            }
            case GOLF -> {
                int[] pars = numbers(v.optString("pars"));
                int h = v.optInt("hole");
                return h < pars.length ? "Hole " + (h + 1) + " of " + pars.length + ", par " + pars[h] + "." : "";
            }
            default -> {
                if (!turn) return "";
                for (String d : v.optString("discs").split(" ")) if (!d.isEmpty() && Integer.parseInt(d.substring(0, d.indexOf(','))) / 8 != v.optInt("side")) return "You have to touch one of theirs.";
                return "None of theirs is on the board, so aim for the middle.";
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
