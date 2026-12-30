package org.avilalabs.allodialmessages;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * An invitation as a link. Whoever has the app gets into it with one tap, and whoever doesn't sees a page that says where to get it (messages/invite). What the
 * invitation holds is behind the #, which a browser never sends, so the one who runs that page doesn't get it with the request.
 *
 * The name is only what the link says. Nobody has proven it, so it is a suggestion that can be changed before anything is answered.
 */
record Link(String code, String from) {
    /** In a link the invitation comes after a #, and from that page to the app after a /. */
    private static final Pattern IN = Pattern.compile("[#/](allo1[a-z0-9]+)(?:\\.(allohost1[a-z0-9]+))?(?:/([^\\s/#?]*))?", Pattern.CASE_INSENSITIVE);
    private static String page;

    /** Where the page is, or nothing in a build that doesn't know one. */
    private static String page(Context c) {
        if (page != null) return page;
        try (InputStream in = c.getAssets().open("link")) {
            return page = new String(in.readAllBytes(), StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            return page = "";
        }
    }

    /** The link for an invitation, or nothing. Our own server isn't named in it, since every app knows it. */
    static String of(Context c, String letters, String me) {
        if (page(c).isEmpty()) return "";
        String ours = Server.ours(c), l = letters.trim();
        if (!ours.isEmpty() && l.endsWith(ours)) l = l.substring(0, l.length() - ours.length()).trim();
        return page(c) + "#" + l.replaceAll("\\s+", ".") + "/" + Uri.encode(me);
    }

    /** The first one in a text, or null. */
    static Link in(Context c, String all) {
        Matcher m = IN.matcher(all);
        if (!m.find()) return null;
        String host = m.group(2) == null ? Server.ours(c) : m.group(2), from = m.group(3) == null ? "" : Uri.decode(m.group(3));
        from = from.replaceAll("[\\p{Cntrl}\\p{Cf}\\uFFFD]", "").trim();
        return new Link((m.group(1) + " " + host).trim(), from.length() > 40 ? from.substring(0, from.offsetByCodePoints(0, Math.min(40, from.codePointCount(0, from.length())))) : from);
    }

    /** What somebody has tapped, once. Android gives the same again when the app is opened from the list of recent ones. */
    static String tapped(Intent i) {
        String all = Intent.ACTION_VIEW.equals(i.getAction()) ? i.getDataString() : null;
        if (all == null) return null;
        i.setAction(Intent.ACTION_MAIN).setData(null);
        return (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0 ? null : all;
    }
}
