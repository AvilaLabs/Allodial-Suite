package org.avilalabs.allodialmessages;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What somebody brought along before they have a key: the server or an invitation, and the two names. It waits on the phone, sealed, until the key is made,
 * so nobody has to ask for the invitation again who went to look for a pen. The words of a key are never in it.
 */
final class Draft {
    /** An invitation works for 14 days, so it is of no use after that. */
    private static final long GOOD = 14L * 24 * 60 * 60 * 1000;

    /** What somebody scanned or pasted, and if it is an invitation, and not only the code of a server. */
    String code = "", name = "", them = "";
    boolean invitation;
    /** The camera read it, and it was on the phone of the person it is from. Only then nobody can be in between. */
    boolean scanned, met;
    private long since = System.currentTimeMillis();

    private static File file(MainActivity on) { return new File(on.getNoBackupFilesDir(), "invitation"); }

    static boolean is(MainActivity on) { return file(on).exists(); }

    static boolean drop(MainActivity on) { return file(on).delete(); }

    void keep(MainActivity on) throws Core.Problem {
        try {
            byte[] nonce = new byte[12];
            new SecureRandom().nextBytes(nonce);
            JSONObject j = new JSONObject().put("code", code).put("name", name).put("them", them).put("invitation", invitation).put("scanned", scanned)
                .put("met", met).put("since", since);
            byte[] sealed = cipher(Cipher.ENCRYPT_MODE, nonce).doFinal(j.toString().getBytes(StandardCharsets.UTF_8));
            byte[] all = Arrays.copyOf(nonce, 12 + sealed.length);
            System.arraycopy(sealed, 0, all, 12, sealed.length);
            File next = new File(file(on).getPath() + ".new");
            Files.write(next.toPath(), all);
            Files.move(next.toPath(), file(on).toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (GeneralSecurityException | IOException | JSONException e) {
            throw new Core.Problem("The invitation couldn’t be saved.");
        }
    }

    /** What is kept, or null if there is nothing that still works. */
    static Draft kept(MainActivity on) {
        try {
            byte[] all = Files.readAllBytes(file(on).toPath());
            JSONObject j = new JSONObject(new String(cipher(Cipher.DECRYPT_MODE, Arrays.copyOf(all, 12)).doFinal(all, 12, all.length - 12), StandardCharsets.UTF_8));
            Draft d = new Draft();
            d.code = j.getString("code");
            d.name = j.getString("name");
            d.them = j.getString("them");
            d.invitation = j.getBoolean("invitation");
            d.scanned = j.getBoolean("scanned");
            d.met = j.getBoolean("met");
            d.since = j.getLong("since");
            if (System.currentTimeMillis() - d.since < GOOD) return d;
        } catch (GeneralSecurityException | IOException | JSONException | Core.Problem | IllegalArgumentException e) {
            // Whatever is wrong with it, somebody can bring the invitation in again.
        }
        drop(on);
        return null;
    }

    private static Cipher cipher(int mode, byte[] nonce) throws GeneralSecurityException, Core.Problem {
        Cipher c = Cipher.getInstance("ChaCha20/Poly1305/NoPadding");
        c.init(mode, new SecretKeySpec(Core.key("invitation"), "ChaCha20"), new IvParameterSpec(nonce));
        return c;
    }

    /**
     * The letters in what somebody copied, which may be a whole message. Some apps break long letters into lines, so the first try has everything from where
     * they begin, without the gaps. The next one is for a message that goes on after them. The core says which of them is right.
     */
    static String[] letters(String all) {
        var found = Pattern.compile("(allo1[a-z0-9]+\\s*)?allohost1[a-z0-9]+|allo1[a-z0-9]+", Pattern.CASE_INSENSITIVE).matcher(all);
        String best = "";
        int first = -1;
        while (found.find()) {
            if (first < 0) first = found.start();
            if (found.group().length() > best.length()) best = found.group();
        }
        return first < 0 ? new String[] {all.trim()} : new String[] {all.substring(first).replaceAll("\\s+", ""), best.replaceAll("\\s+", "")};
    }

    private static final String PART = "Part of the code is missing or wrong. Copy the whole message and paste it again.";

    /** What the other person gets, with the link or the letters at the end. It is for somebody who has never heard of this. */
    static String message(MainActivity on, String letters) {
        String link = Link.of(on, letters, on.state().optString("name"));
        if (!link.isEmpty()) return "Let’s talk on Allodial Messages. This link gets you the app and connects us. It works once and expires in 14 days.\n\n" + link;
        return "Let’s talk on Allodial Messages. In the app, tap “I have an invitation” and paste this whole message. It works once and "
            + "expires in 14 days.\n\n" + letters;
    }

    /** An invitation has this many letters, and the code of its server comes after them. */
    private static final int INVITATION = 186;

    /** Looks for the code of a server in it, and for an invitation. What is thrown says what to do. */
    static Draft read(MainActivity on, String all) throws Core.Problem {
        Link l = Link.in(on, all);
        if (l == null) return read(all);
        Draft d = read(l.code());
        d.them = l.from();
        return d;
    }

    private static Draft read(String all) throws Core.Problem {
        if (all.isBlank()) throw new Core.Problem("Copy the code first, then paste it here.");
        boolean any = Pattern.compile("allo(host)?1[a-z0-9]", Pattern.CASE_INSENSITIVE).matcher(all).find();
        // A server can also have an address, for trying things out.
        if (!any && !all.trim().matches("[\\w.\\-\\[\\]:]+:\\d{1,5}")) throw new Core.Problem("There’s no code in this. Copy the whole "
            + "message and paste it again.");
        Core.Problem why = null;
        for (String code : letters(all)) try {
            boolean invited = Core.json("check-host", code).optBoolean("invitation");
            // Half of the letters can still be the code of a server.
            if (!invited && Pattern.compile("allo1[a-z0-9]", Pattern.CASE_INSENSITIVE).matcher(all).find())
                throw new Core.Problem(PART);
            Draft d = new Draft();
            d.code = code;
            d.invitation = invited;
            return d;
        } catch (Core.Problem e) {
            why = e;
        }
        // Only a whole invitation can come without a server. Anything else was cut off on the way, or has a wrong letter in it.
        String code = letters(all)[1 % letters(all).length].toLowerCase(java.util.Locale.ROOT);
        throw code.matches("allo1[a-z0-9]{" + (INVITATION - 5) + "}") ? why : new Core.Problem(PART);
    }

    /** The same for the camera, which reads a code as a whole or not at all, but maybe one of something else. */
    static Draft scanned(String code) throws Core.Problem {
        try {
            return read(code);
        } catch (Core.Problem e) {
            throw code.toLowerCase(java.util.Locale.ROOT).startsWith("allo1") ? e : new Core.Problem("That’s a different kind of code.");
        }
    }
}
