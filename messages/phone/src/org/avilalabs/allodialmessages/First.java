package org.avilalabs.allodialmessages;

import android.content.Context;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The pages of web/first.js, which has what they say and in which order they come. Drive reads the same file. */
final class First {
    /** One part of a page. `kind` is the first of KINDS that it has, and `more` is what stands with a choice or a line. */
    record Bit(String kind, String words, String more, String title, String does) { }

    record One(String drawing, String caption, String title, List<Bit> body, String next) { }

    private static final String[] KINDS = {"why", "way", "strong", "ask", "note", "link", "text"};
    private static JSONObject all;

    private First() { }

    private static JSONObject all(Context c) {
        if (all != null) return all;
        try (InputStream in = c.getAssets().open("first.js")) {
            String s = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            // It is a script with the texts in it, and those are JSON.
            int from = s.indexOf('{', s.indexOf("const FIRST"));
            return all = new JSONObject(s.substring(from, s.indexOf("\n};") + 2));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The page that comes `by` pages after this one, or null. */
    static String beside(Context c, String name, int by) {
        JSONArray order = all(c).optJSONArray("order");
        for (int i = 0; i < order.length(); i++) if (order.optString(i).equals(name)) {
            // A page can be for another app only.
            for (i += by; i >= 0 && i < order.length() && !ours(all(c).optJSONObject(order.optString(i)).optString("only")); ) i += by;
            return i < 0 ? null : order.optString(i, null);
        }
        return null;
    }

    static String start(Context c) {
        String first = all(c).optJSONArray("order").optString(0);
        return ours(all(c).optJSONObject(first).optString("only")) ? first : beside(c, first, 1);
    }

    static One page(Context c, String name, int... numbers) {
        JSONObject p = all(c).optJSONObject(name);
        JSONArray list = p.optJSONArray("body");
        JSONObject titles = p.optJSONObject("titles");
        String title = titles == null ? "" : titles.optString("Messages");
        List<Bit> body = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject b = list.optJSONObject(i);
            if (!ours(b.optString("only")) || b.has("when") && b.optString("when").equals("now") != movable(c)) continue;
            String kind = "text";
            for (String k : KINDS) if (b.has(k)) {
                kind = k;
                break;
            }
            body.add(new Bit(kind, say(b.optString(kind), numbers), say(b.optString("text"), numbers), say(b.optString("title"), numbers), b.optString("does")));
        }
        return new One(p.optString("drawing"), say(p.optString("caption"), numbers), say(title.isEmpty() ? p.optString("title") : title, numbers), body, say(p.optString("next"), numbers));
    }

    /** Whether there is a way to a key on a signing device. */
    static boolean movable(Context c) { return all(c).optBoolean("movable"); }

    /** What the settings say about a key. `later` and `move` are empty where they don't belong. */
    record Kind(String title, String text, String later, String move) { }

    static Kind kind(Context c, String kind) {
        JSONObject k = all(c).optJSONObject("kinds"), one = k.optJSONObject(kind);
        if (one == null) one = k.optJSONObject("used");
        boolean hot = one.optBoolean("hot");
        return new Kind(say(one.optString("title")), say(one.optString("text", k.optString("text"))), hot && !movable(c) ? say(k.optString("later")) : "",
            hot && movable(c) ? say(k.optString("move")) : "");
    }

    static String ofKinds(Context c, String what) { return say(all(c).optJSONObject("kinds").optString(what)); }

    /** For every place where somebody types their key, and for the settings. */
    static String asked(Context c) { return say(all(c).optString("asked")); }

    private static boolean ours(String only) {
        for (String k : only.split(" ")) if (!k.isEmpty() && !k.equals("Messages") && !k.equals("phone")) return false;
        return true;
    }

    private static String say(String s, int... numbers) {
        s = s.replace("{app}", "Messages").replace("{here}", "phone").replace("{other}", "Drive").replace('’', '\''); // as it is written in the rest of the app
        for (int i = 0; i < numbers.length; i++) s = s.replace("{" + (i + 1) + "}", "" + numbers[i]);
        return s;
    }
}
