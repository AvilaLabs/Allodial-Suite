package org.avilalabs.allodialmessages;

import java.util.ArrayList;
import java.util.List;

/**
 * The drawing of an Allodial Key as numbers: a piece of land with four corner stones and two fields, on a square of 100. The same key has the same one in
 * every app, so this keeps to the numbers in web/keymark.js. docs/WELCOME.md has the rules, and what the drawing can't do.
 */
final class Land {
    /** x and y of each, and the corners go round clockwise from the one at the top left. */
    final double[][] corners, cut;
    final double[][][] fields;
    final double[] ways = new double[2];

    Land(byte[] of) {
        int[] v = new int[16];
        for (int i = 0; i < 16; i++) v[i] = of[i] & 255;
        double[][] c = corners = new double[][] {to(v, 17, 19, 0), to(v, 83, 17, 2), to(v, 84, 83, 4), to(v, 16, 82, 6)};
        double s = .36 + v[9] / 255. * .28, e = .36 + v[10] / 255. * .28;
        boolean side = (v[8] & 1) == 1;
        cut = side ? new double[][] {mix(c[0], c[3], s), mix(c[1], c[2], e)} : new double[][] {mix(c[0], c[1], s), mix(c[3], c[2], e)};
        fields = side ? new double[][][] {{c[0], c[1], cut[1], cut[0]}, {cut[0], cut[1], c[2], c[3]}}
            : new double[][][] {{c[0], cut[0], cut[1], c[3]}, {cut[0], c[1], c[2], cut[1]}};
        int first = v[11] % 6;
        ways[0] = first * Math.PI / 6;
        ways[1] = (first + 1 + v[12] % 5) % 6 * Math.PI / 6;
    }

    static byte[] read(String hex) {
        byte[] b = new byte[16];
        for (int i = 0; i < 16; i++) b[i] = (byte) Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16);
        return b;
    }

    private static double[] to(int[] v, double x, double y, int i) { return new double[] {x + (v[i] / 255. - .5) * 17, y + (v[i + 1] / 255. - .5) * 17}; }

    static double[] mix(double[] a, double[] b, double t) { return new double[] {a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t}; }

    /** The rows of a field, `gap` from each other. Each is a line that is cut off where it comes near a border. */
    List<double[][]> rows(int field, double gap, double edge) {
        double[][] f = fields[field];
        double ux = Math.cos(ways[field]), uy = Math.sin(ways[field]), mx = 0, my = 0;
        for (double[] p : f) {
            mx += p[0] / 4;
            my += p[1] / 4;
        }
        List<double[][]> all = new ArrayList<>();
        for (int r = (int) -Math.ceil(75 / gap); r * gap <= 75; r++) {
            double ox = mx - uy * r * gap, oy = my + ux * r * gap, from = -150, to = 150;
            for (int i = 0; i < 4; i++) {
                double[] a = f[i], b = f[(i + 1) % 4];
                double len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
                double now = dx * (oy - a[1]) - dy * (ox - a[0]) - edge, grows = dx * uy - dy * ux;
                if (Math.abs(grows) < 1e-9) {
                    if (now < 0) to = -151;
                } else if (grows > 0) from = Math.max(from, -now / grows);
                else to = Math.min(to, -now / grows);
            }
            if (to - from > 3) all.add(new double[][] {{ox + ux * from, oy + uy * from}, {ox + ux * to, oy + uy * to}});
        }
        return all;
    }
}
