package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.os.Build;

/** The colors of the keys. All of them come from two, the ground and the stones, and those take a little of a tint if somebody wants one. */
final class Tone {
    static final int PLAIN = 0, MOSS = 1, MIST = 2, DUSK = 3, PHONE = 4;
    private static final int[] DAY = {0, 0xff4f7a6c, 0xff56718c, 0xff7a6684}, NIGHT = {0, 0xff3f8f78, 0xff5b7fa6, 0xff8a74a0};

    final boolean light;
    final int ground, ink, mid, dim, accent, onAccent;
    /** A stone from its top to its foot, the same when it is lifted, and the big key when it does something. */
    final int top, foot, liftedTop, liftedFoot, greenTop, greenFoot;
    /** The light on its upper edge, the shade right under it, the one of a lifted stone, and what lies under a finger that writes nothing. */
    final int edge, under, shade, soft;

    private Tone(Context c, int kind) {
        light = Look.light(c);
        ink = c.getColor(R.color.ink);
        mid = c.getColor(R.color.mid);
        dim = c.getColor(R.color.dim);
        accent = c.getColor(R.color.accent);
        onAccent = c.getColor(R.color.on_accent);
        int g = light ? 0xffffffff : 0xff1c1c1c, s = light ? 0xffececec : 0xff101010;
        if (kind == PHONE && Build.VERSION.SDK_INT >= 31) {
            g = c.getColor(light ? android.R.color.system_neutral1_50 : android.R.color.system_neutral1_900);
            s = light ? c.getColor(android.R.color.system_neutral2_100) : Look.mix(g, 0xff000000, .45f);
        } else if (kind > PLAIN && kind < PHONE) {
            g = Look.mix(g, light ? DAY[kind] : NIGHT[kind], light ? .08f : .12f);
            s = Look.mix(s, light ? DAY[kind] : NIGHT[kind], light ? .14f : .07f);
        }
        ground = g;
        int white = 0xffffffff, black = 0xff000000;
        // By day the stones are a little darker than the ground, and by night they lie deeper than it. A lifted one comes into the light.
        top = Look.mix(s, white, light ? .32f : .035f);
        foot = Look.mix(s, black, light ? .02f : .3f);
        liftedTop = light ? Look.mix(s, white, .62f) : Look.mix(g, white, .15f);
        liftedFoot = light ? Look.mix(s, white, .18f) : Look.mix(g, white, .09f);
        greenTop = Look.mix(accent, white, light ? .09f : .12f);
        greenFoot = Look.mix(accent, black, .05f);
        edge = light ? 0xe6ffffff : 0x24ffffff;
        under = light ? 0x14000000 : 0x40000000;
        shade = light ? 0x52000000 : 0xb0000000;
        soft = Look.mix(g, light ? black : white, light ? .1f : .15f);
    }

    static Tone of(Context c) { return new Tone(c, Set.tint(c)); }

    /** What can be chosen here. Older phones have no colors of their own. */
    static String[] names() {
        return Build.VERSION.SDK_INT >= 31 ? new String[] {"Plain", "Moss", "Mist", "Dusk", "The phone’s own colors"}
            : new String[] {"Plain", "Moss", "Mist", "Dusk"};
    }
}
