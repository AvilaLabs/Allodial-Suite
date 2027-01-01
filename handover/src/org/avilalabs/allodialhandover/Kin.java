package org.avilalabs.allodialhandover;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Which apps are from the maker of this one. Such an app has one of the names here, and it is signed with the same certificate as the app
 * that asks. So no certificate has to be written down, and test builds only know other test builds that have their key.
 */
public final class Kin {
    public static final String DRIVE = "org.avilalabs.allodialsuite", MESSAGES = "org.avilalabs.allodialmessages", PAY = "org.avilalabs.allodialpay";
    /** Allodial Key, which gets no part of a key from anybody. It is asked for what a signing device has. */
    public static final String KEY = "org.avilalabs.allodialkey";
    static final List<String> ALL = List.of(DRIVE, MESSAGES, PAY);

    private Kin() { }

    /** What people call it. */
    public static String called(String name) { return name.equals(DRIVE) ? "Drive" : name.equals(PAY) ? "Pay" : "Messages"; }

    public static boolean is(Context c, String name) {
        return name != null && ALL.contains(name) && !name.equals(c.getPackageName()) && same(c, name);
    }

    /** Whether an app is signed with exactly the certificates of this one. */
    public static boolean same(Context c, String name) {
        Set<ByteBuffer> ours = signers(c, c.getPackageName());
        return !ours.isEmpty() && ours.equals(signers(c, name));
    }

    /** Who has signed what is installed now. Certificates that were replaced don't count. */
    private static Set<ByteBuffer> signers(Context c, String name) {
        Set<ByteBuffer> all = new HashSet<>();
        try {
            PackageInfo i = c.getPackageManager().getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES);
            SigningInfo s = i.signingInfo;
            if (s == null) return all;
            for (Signature one : s.getApkContentsSigners()) all.add(ByteBuffer.wrap(MessageDigest.getInstance("SHA-256").digest(one.toByteArray())));
        } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException e) {
            all.clear();
        }
        return all;
    }
}
