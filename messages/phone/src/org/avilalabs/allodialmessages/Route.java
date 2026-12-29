package org.avilalabs.allodialmessages;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Where the sound of a call comes out. Android says what is connected and does what is decided here, and isn't needed for deciding, so this can be tried
 * on a computer.
 *
 * What was just put on is used right away. What somebody chooses stays until it is gone or something new is put on. When headphones go away, the sound
 * moves to the ear and not to the loudspeaker, since everybody around would hear the rest of it.
 */
final class Route {
    enum Kind { EAR, SPEAKER, WIRE, AIR, AID, CAR, WATCH }

    /** One way out. `id` is Android's number for it. */
    record Way(int id, Kind kind, String name) {
        /** Only the person who wears it hears it, and it is taken by itself. A watch is loud, and most people wear it all day. */
        boolean worn() { return kind == Kind.WIRE || kind == Kind.AIR || kind == Kind.AID || kind == Kind.CAR; }

        String title() {
            return switch (kind) {
                case EAR -> "Phone";
                case SPEAKER -> "Speaker";
                case WIRE -> name.isEmpty() ? "Headphones" : name;
                case AID -> name.isEmpty() ? "Hearing aid" : name;
                case CAR -> name.isEmpty() ? "Car" : name;
                case WATCH -> name.isEmpty() ? "Watch" : name;
                case AIR -> name.isEmpty() ? "Bluetooth" : name;
            };
        }
    }

    private final List<Way> all = new ArrayList<>();
    private Way now, chosen;
    private boolean video, lost;

    Route(boolean video) { this.video = video; }

    /** What Android calls a watch or a car is only in its name, unless the app may look at the Bluetooth devices. */
    static Kind air(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.contains("watch")) return Kind.WATCH;
        return n.startsWith("car ") || n.endsWith(" car") || n.contains("carplay") || n.contains("handsfree") || n.contains("hands-free") ? Kind.CAR : Kind.AIR;
    }

    /** All that is connected now. True if the sound has to go somewhere else. */
    boolean are(List<Way> ways) {
        List<Way> fresh = new ArrayList<>(ways);
        fresh.removeIf(w -> has(all, w.id));
        all.clear();
        all.addAll(ways);
        if (chosen != null && !has(all, chosen.id)) chosen = null;
        Way worn = null;
        for (Way w : fresh) if (w.worn()) worn = w;
        if (worn != null) {
            chosen = null;
            lost = false;
            return to(worn);
        }
        if (now != null && has(all, now.id)) return to(get(now.id));
        if (now != null && now.worn()) lost = true;
        return to(usual());
    }

    /** The person has chosen one. */
    boolean choose(int id) {
        Way w = get(id);
        if (w == null) return false;
        chosen = w;
        lost = false;
        return to(w);
    }

    /** There are pictures now, so nobody holds the phone to the ear. */
    boolean video() {
        if (video) return false;
        video = true;
        return now != null && now.kind == Kind.EAR && chosen == null && to(usual());
    }

    private Way usual() {
        if (chosen != null) return chosen;
        Way best = null;
        for (Way w : all) if (w.worn()) best = w;
        if (best != null) return best;
        Way ear = of(Kind.EAR), loud = of(Kind.SPEAKER);
        // Headphones that ran out of power in a train.
        if (ear != null && (!video || lost)) return ear;
        return loud != null ? loud : ear != null ? ear : all.isEmpty() ? null : all.get(0);
    }

    private boolean to(Way w) {
        boolean other = w != null && (now == null || now.id != w.id);
        now = w;
        return other;
    }

    /** The next one, for a button that only switches between two. */
    Way other() {
        for (Way w : all) if (now == null || w.id != now.id) return w;
        return now;
    }

    Way now() { return now; }

    List<Way> all() { return List.copyOf(all); }

    /** The person took the headphones off without wanting the speaker, and hears nothing unless the phone is at the ear. */
    boolean lost() { return lost && now != null && now.kind == Kind.EAR; }

    private Way of(Kind k) {
        for (Way w : all) if (w.kind == k) return w;
        return null;
    }

    private Way get(int id) {
        for (Way w : all) if (w.id == id) return w;
        return null;
    }

    private static boolean has(List<Way> in, int id) {
        for (Way w : in) if (w.id == id) return true;
        return false;
    }
}
