package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Build;
import android.os.SystemClock;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Twenty sentences to type, with this keyboard or with the one that somebody has used so far. With this one, it is known for every touch what
 * it was meant for, and so where the thumbs really land.
 */
final class Practice {
    /** Written for this page. They have every letter in different places, and nothing that is hard to remember. */
    private static final String[] SENTENCES = {
        "the bus was late again so I walked home", "can you pick up some milk and bread", "my sister moves to a new flat next week",
        "we should have dinner together on Friday", "please send me the photos from last night", "I left my jacket at your place yesterday",
        "the quiz was harder than anybody expected", "let me know when you get to the station", "it is going to rain all afternoon",
        "her dog runs along the beach every morning", "do you want to watch the game with us", "the kitchen window does not close properly",
        "I will call you back in five minutes", "they fixed the lazy elevator just in time", "how much does the blue one cost",
        "my phone was almost empty before lunch", "nobody knows where the extra keys are", "thanks for helping me with the boxes",
        "we could meet at the big square tomorrow", "good night and see you on Monday"};

    private final MainActivity on;
    private final FrameLayout all;
    private final StringBuilder notes = new StringBuilder();
    private final List<List<float[]>> words = new ArrayList<>();
    private final List<Float> dots = new ArrayList<>();
    private final List<double[]> done = new ArrayList<>();
    private boolean ours;
    private int at;
    private long first, last;
    private String wrote = "";

    Practice(MainActivity on) {
        this.on = on;
        all = new FrameLayout(on);
    }

    View make() {
        LinearLayout c = page("Twenty sentences");
        Look.add(c, Look.text(on, "Type each sentence the way you always write, fast and without looking back too much. Leave mistakes that the keyboard "
            + "corrects by itself.", 16, R.color.mid), 12);
        Look.add(c, Look.text(on, "Do it with this keyboard first. It learns where your thumbs land, and shows what that changes. Then you can do the same with "
            + "the keyboard you know, and compare.", 16, R.color.mid), 10);
        Look.add(c, Look.pill(on, Look.FULL, "With this keyboard", () -> begin(true)), 22);
        Look.add(c, Look.pill(on, Look.SOFT, "With the one I have chosen in Android", () -> begin(false)), 10);
        String old = before();
        if (!old.isEmpty()) {
            Look.heading(c, "Before", 26);
            LinearLayout k = Look.card(c, 0);
            for (String l : old.split("\n")) {
                String[] t = l.split("\t");
                Look.line(k, 0, t[0], t[1], null, null);
            }
        }
        show(Look.scroll(c));
        return all;
    }

    private LinearLayout page(String title) {
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, Look.dp(on, 4), side, Look.dp(on, 28));
        View b = Look.button(on, R.drawable.i_back, on.getColor(R.color.ink), "Back", () -> on.show(MainActivity.HOME));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48));
        p.leftMargin = -Look.dp(on, 14);
        c.addView(b, p);
        Look.add(c, Look.title(on, title), 4);
        return c;
    }

    private void show(View v) {
        all.removeAllViews();
        all.addView(v, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
    }

    private void begin(boolean ours) {
        this.ours = ours;
        at = 0;
        notes.setLength(0);
        done.clear();
        dots.clear();
        next();
    }

    private void next() {
        if (at == SENTENCES.length) {
            result();
            return;
        }
        words.clear();
        words.add(new ArrayList<>());
        first = last = 0;
        wrote = "";
        String s = SENTENCES[at];
        LinearLayout frame = Look.column(on), c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, Look.dp(on, 18), side, Look.dp(on, 18));
        LinearLayout top = Look.row(on);
        Look.add(top, Look.text(on, (at + 1) + " of " + SENTENCES.length, 14, R.color.dim), 0, 0, 1);
        Look.add(top, Look.pill(on, Look.PLAIN, "Stop", () -> on.show(MainActivity.TRY)), 0, LayoutParams.WRAP_CONTENT, 0);
        c.addView(top);
        TextView ask = Look.add(c, Look.text(on, s, 24, R.color.ink), 14);
        ask.setMinLines(2);
        EditText e = Look.field(on, "", false);
        e.setTextSize(18);
        e.setSingleLine();
        e.setImeOptions(EditorInfo.IME_ACTION_NEXT | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        e.setInputType(InputType.TYPE_CLASS_TEXT);
        Look.add(c, e, 18);
        Look.add(c, Look.text(on, "Press the green key when you are done.", 14, R.color.dim), 10);
        e.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence t, int a, int b, int n) { }

            @Override public void onTextChanged(CharSequence t, int a, int b, int n) { }

            @Override public void afterTextChanged(Editable t) {
                long now = SystemClock.uptimeMillis();
                if (first == 0) first = now;
                last = now;
                wrote = t.toString();
            }
        });
        e.setOnEditorActionListener((v, action, key) -> {
            // Once the last word is there too
            v.post(() -> end(s));
            return true;
        });
        frame.addView(Look.scroll(c), new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        show(frame);
        e.requestFocus();
        if (ours) {
            Panel p = on.panel(frame, e);
            p.keys.heard = new Keys.Heard() {
                @Override public void letter(char drawn, float x, float y, long t) { words.get(words.size() - 1).add(new float[] {x, y, t - first}); }

                @Override public void other(int code, long t) {
                    if (code == ' ') {
                        if (!words.get(words.size() - 1).isEmpty()) words.add(new ArrayList<>());
                    } else if (code == Plan.DELETE) {
                        // What was taken back was not what somebody wanted, and what comes next is.
                        if (words.get(words.size() - 1).isEmpty() && words.size() > 1) words.remove(words.size() - 1);
                        else if (!words.get(words.size() - 1).isEmpty()) words.get(words.size() - 1).remove(words.get(words.size() - 1).size() - 1);
                    }
                }
            };
            EditorInfo i = new EditorInfo();
            InputConnection to = e.onCreateInputConnection(i);
            if (Build.VERSION.SDK_INT >= 30) i.setInitialSurroundingText("");
            p.start(to, i, false);
            all.requestApplyInsets();
        } else {
            e.post(() -> on.getSystemService(InputMethodManager.class).showSoftInput(e, 0));
        }
    }

    private void end(String s) {
        if (first == 0 || wrote.trim().length() < s.length() / 2) return;
        String got = wrote.trim();
        done.add(new double[] {got.length() / 5.0 / Math.max(.02, (last - first) / 60_000.0), off(s, got), s.length()});
        notes.append("s ").append(s).append('\n').append("got ").append(got).append(' ').append(last - first).append(" ms\n");
        if (ours) {
            for (int i = 0; i < words.size(); i++) {
                if (i > 0) notes.append("w\n");
                for (float[] p : words.get(i)) {
                    notes.append(String.format(Locale.ROOT, "t %.3f %.3f %d%n", p[0], p[1], (long) p[2]));
                    dots.add(p[0]);
                    dots.add(p[1]);
                }
            }
        }
        if (ours) on.keySize();
        at++;
        next();
    }

    /** How many letters have to change to make one of the other. */
    private static int off(String a, String b) {
        a = a.toLowerCase(Locale.ROOT);
        b = b.toLowerCase(Locale.ROOT);
        int[] row = new int[b.length() + 1];
        for (int j = 0; j < row.length; j++) row[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            int corner = row[0];
            row[0] = i;
            for (int j = 1; j < row.length; j++) {
                int was = row[j];
                row[j] = Math.min(Math.min(row[j] + 1, row[j - 1] + 1), corner + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
                corner = was;
            }
        }
        return row[b.length()];
    }

    private String before() { return Set.all(on).getString("practice", ""); }

    private void result() {
        double fast = 0, off = 0, letters = 0;
        for (double[] d : done) {
            fast += d[0];
            off += d[1];
            letters += d[2];
        }
        String said = String.format(Locale.US, "%.0f words a minute, %.1f %% of the letters wrong in the end", fast / done.size(), 100 * off / letters);
        LinearLayout c = page(ours ? "With this keyboard" : "With the other one");
        Look.add(c, Look.text(on, said + ".", 17, R.color.ink), 14);
        String name = ours ? "This keyboard" : "The other one";
        if (ours) {
            int[] n = on.core.study(notes.toString());
            Store.write(on, on.core);
            Look.add(c, new Dots(on, dots), 20, LayoutParams.MATCH_PARENT, 0);
            Look.add(c, Look.text(on, String.format(Locale.US, "Each dot is a touch, and each ring is where it now expects your touches for that letter. %.1f %% of them "
                + "were outside of the key you meant.", 100.0 * n[1] / Math.max(1, n[0])), 15, R.color.mid), 12);
            Look.add(c, Look.text(on, "Your last ten sentences had " + n[2] + " words. " + n[3] + " of them would be wrong without any correction, " + n[4]
                + " with the one for everybody, and " + n[5] + " with what the first ten sentences taught it about your thumbs.", 15, R.color.mid), 10);
            Look.add(c, Look.text(on, "You can save the touches to a file, for example to send it to somebody who works on the keyboard. It has the twenty sentences, "
                + "what you wrote for them, where each finger came down and when. It has nothing else you ever typed.", 14, R.color.dim), 24);
            String file = "allodial keyboard practice\nkey width, row height and pixels an inch: " + on.keySize() + "\n" + said + "\n" + notes;
            Look.add(c, Look.pill(on, Look.SOFT, "Save the touches to a file", () -> on.save("keyboard-practice.txt", file)), 10);
        }
        String[] old = before().split("\n");
        StringBuilder keep = new StringBuilder(name + "\t" + said);
        for (int i = 0; i < Math.min(5, old.length); i++) if (!old[i].isEmpty()) keep.append('\n').append(old[i]);
        Set.all(on).edit().putString("practice", keep.toString()).apply();
        Look.add(c, Look.pill(on, Look.FULL, "Done", () -> on.show(MainActivity.TRY)), 22);
        show(Look.scroll(c));
    }

    /** The letters, where the fingers came down, and where they are expected from now on. */
    private final class Dots extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final List<Float> dots;
        private final Plan plan = new Plan(Plan.LETTERS, false, 0);

        Dots(Context c, List<Float> dots) {
            super(c);
            this.dots = new ArrayList<>(dots);
            p.setTypeface(getResources().getFont(R.font.inter));
            p.setTextAlign(Paint.Align.CENTER);
            setContentDescription("A picture of the keys and of your touches");
        }

        @Override protected void onMeasure(int w, int h) {
            int full = MeasureSpec.getSize(w);
            setMeasuredDimension(full, Math.round(full / 10f * 1.32f * 3));
        }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth() / 10f, h = w * 1.32f, dp = getResources().getDisplayMetrics().density;
            float[] cloud = new float[4];
            for (Plan.Key k : plan.keys) {
                if (!k.letter()) continue;
                p.setStyle(Paint.Style.FILL);
                p.setColor(on.getColor(R.color.on));
                c.drawRoundRect(k.x * w + 2 * dp, k.y * h + 3 * dp, (k.x + 1) * w - 2 * dp, (k.y + 1) * h - 3 * dp, 5 * dp, 5 * dp, p);
                p.setColor(on.getColor(R.color.dim));
                p.setTextSize(w * .42f);
                c.drawText(k.label, (k.x + .5f) * w, (k.y + .5f) * h + w * .14f, p);
            }
            p.setColor(on.getColor(R.color.accent));
            p.setAlpha(110);
            for (int i = 0; i + 1 < dots.size(); i += 2) c.drawCircle(dots.get(i) * w, dots.get(i + 1) * h, 1.7f * dp, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(1.3f * dp);
            p.setAlpha(230);
            for (int l = 0; l < 26; l++) {
                on.core.cloud(l, cloud);
                c.drawOval((cloud[0] - cloud[2]) * w, (cloud[1] - cloud[3]) * h, (cloud[0] + cloud[2]) * w, (cloud[1] + cloud[3]) * h, p);
            }
        }
    }
}
