package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** A new poll. What one looks like in the conversation is a `Card`. */
final class Poll extends Page {
    private static final int MOST = 12;

    private final int n;
    private final List<EditText> answers = new ArrayList<>();
    private LinearLayout fields;
    private EditText question;
    private TextView send;
    private boolean several, sent;

    Poll(MainActivity on, int n) {
        super(on);
        this.n = n;
    }

    @Override View make() {
        LinearLayout c = plain("New poll");
        question = field("Question");
        Look.add(c, question, 18);
        Look.heading(c, "Answers", 22);
        fields = Look.column(on);
        Look.add(c, fields, 0);
        answer();
        answer();
        LinearLayout k = Look.card(c, 16);
        Toggle.line(k, 0, "People may choose several", null, several, is -> several = is);
        TextView t = say(c, "Everybody sees who chose what. A poll can't be changed once it is sent.", 14);
        t.setTextSize(13.5f);
        t.setTextColor(on.getColor(R.color.dim));
        send = Look.pill(on, Look.FULL, "Send", this::send);
        Look.add(c, send, 18);
        ready();
        return Look.scroll(c);
    }

    private EditText field(String hint) {
        EditText e = Look.field(on, hint, false);
        e.setSingleLine();
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        e.setFilters(new android.text.InputFilter[] {new android.text.InputFilter.LengthFilter(100)});
        e.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence x, int a, int b, int d) { }
            @Override public void onTextChanged(CharSequence x, int a, int b, int d) { }
            @Override public void afterTextChanged(Editable x) {
                // A new empty one appears once the last one is filled.
                if (!answers.isEmpty() && answers.size() < MOST && !answers.get(answers.size() - 1).getText().toString().isBlank()) Look.rise(answer(), 8);
                if (send != null) ready();
            }
        });
        return e;
    }

    private EditText answer() {
        EditText e = field(answers.size() < 2 ? "Answer " + (answers.size() + 1) : "Add another one");
        answers.add(e);
        Look.add(fields, e, answers.size() == 1 ? 0 : 8);
        return e;
    }

    private List<String> filled() {
        List<String> all = new ArrayList<>();
        for (EditText e : answers) if (!e.getText().toString().isBlank()) all.add(e.getText().toString().trim());
        return all;
    }

    private void ready() {
        boolean is = !question.getText().toString().isBlank() && filled().size() >= 2;
        send.setEnabled(is);
        send.setAlpha(is ? 1 : .4f);
    }

    private void send() {
        if (sent) return;
        sent = true;
        List<Object> all = new ArrayList<>(java.util.List.of("poll", n, question.getText().toString().trim(), several ? 1 : 0));
        all.addAll(filled());
        on.hideKeys();
        on.act(() -> Core.run(all.toArray()), r -> on.back(), why -> {
            sent = false;
            on.tell(why);
        });
    }

    // -- in the conversation

    /** The question, the answers with how many chose them, and what there is to do. */
    static final class Card extends LinearLayout {
        private final Talk talk;
        private final MainActivity on;
        final String id;
        private Note note;
        private final TextView question, how, voted, end;
        private final LinearLayout list;
        private final List<Answer> rows = new ArrayList<>();

        Card(Talk talk, String id) {
            super(talk.on);
            this.talk = talk;
            this.id = id;
            on = talk.on;
            setOrientation(VERTICAL);
            setPadding(dp(14), dp(13), dp(14), dp(8));
            GradientDrawable d = Look.round(on.getColor(R.color.side), dp(20));
            d.setStroke(dp(1), on.getColor(R.color.line));
            setBackground(d);
            question = Look.weight(Look.text(on, "", 16.5f, R.color.ink), 580);
            Look.add(this, question, 0);
            how = Look.text(on, "", 12.5f, R.color.dim);
            Look.add(this, how, 2);
            list = Look.column(on);
            Look.add(this, list, 6);
            voted = link(v -> who());
            end = link(v -> ask());
            end.setText("End the poll");
        }

        private int dp(float v) { return Look.dp(on, v); }

        private TextView link(OnClickListener tap) {
            TextView t = Look.weight(Look.text(on, "", 14, R.color.accent), 550);
            t.setGravity(android.view.Gravity.CENTER_VERTICAL);
            t.setMinHeight(dp(36));
            t.setOnClickListener(tap);
            t.setAccessibilityDelegate(Look.BUTTON);
            Look.add(this, t, 0);
            return t;
        }

        void set(Note x) {
            boolean moving = note != null;
            note = x;
            boolean ended = x.e.has("ended_by");
            question.setText(x.text);
            how.setText(ended ? "Ended" : x.e.optBoolean("several") ? "Choose as many as you like" : "Choose one");
            JSONArray all = x.e.optJSONArray("answers");
            int voters = x.e.optInt("voters"), k = all == null ? 0 : all.length();
            if (rows.size() != k) {
                list.removeAllViews();
                rows.clear();
                for (int i = 0; i < k; i++) rows.add(new Answer(i));
                moving = false;
            }
            for (int i = 0; i < k; i++) {
                JSONObject a = all.optJSONObject(i);
                rows.get(i).set(a.optString("text"), a.optInt("count"), a.optInt("count") / (float) Math.max(1, voters), a.optBoolean("mine"), ended, moving);
            }
            voted.setText(voters == 0 ? "Nobody has voted yet" : voters == 1 ? "1 person voted" : voters + " people voted");
            voted.setEnabled(voters > 0);
            voted.setTextColor(on.getColor(voters > 0 ? R.color.accent : R.color.dim));
            end.setVisibility(x.e.optBoolean("may_end") ? VISIBLE : GONE);
        }

        @Override protected void onMeasure(int w, int h) {
            int wide = Math.min(MeasureSpec.getSize(w), dp(290));
            super.onMeasure(MeasureSpec.makeMeasureSpec(wide, MeasureSpec.EXACTLY), h);
        }

        /** A tap chooses an answer, and a tap on one's own takes it back. */
        private void choose(int i) {
            if (note.e.has("ended_by")) return;
            Look.tick(this);
            boolean was = rows.get(i).mine;
            if (!note.e.optBoolean("several")) for (Answer a : rows) a.chosen(false);
            rows.get(i).chosen(!was);
            StringBuilder picks = new StringBuilder();
            for (int j = 0; j < rows.size(); j++) if (rows.get(j).mine) picks.append(picks.length() == 0 ? "" : ",").append(j);
            on.command("vote", talk.n, id, picks.toString());
        }

        private void who() {
            Sheet s = new Sheet(on, voted.getText().toString());
            JSONArray all = note.e.optJSONArray("answers");
            for (int i = 0; all != null && i < all.length(); i++) {
                JSONObject a = all.optJSONObject(i);
                JSONArray who = a.optJSONArray("who");
                Look.heading(s.in, a.optString("text"), 18);
                if (who == null || who.length() == 0) {
                    Look.add(s.in, Look.text(on, "Nobody", 14.5f, R.color.dim), 2).setPadding(dp(4), 0, 0, 0);
                    continue;
                }
                LinearLayout k = Look.card(s.in, 0);
                for (int j = 0; j < who.length(); j++) {
                    JSONObject m = who.optJSONObject(j), known = m.has("n") ? Person.find(on.state(), m.optInt("n")) : null;
                    GroupNew.person(k, known != null ? known : m, m.optString("name"), null, null, null);
                }
            }
        }

        private void ask() {
            Sheet s = new Sheet(on, "End the poll?");
            Look.add(s.in, Look.text(on, "Nobody can vote after that, and it can't be opened again.", 16, R.color.mid), 10);
            Look.add(s.in, Look.pill(on, Look.FULL, "End the poll", () -> {
                s.close();
                on.command("poll-end", talk.n, id);
            }), 18);
            Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
        }

        /** A circle, the words, how many, and under them a bar that grows. */
        private final class Answer extends LinearLayout {
            private final GroupNew.Check check;
            private final TextView words, count;
            private final Bar bar;
            boolean mine;

            Answer(int i) {
                super(Card.this.on);
                setOrientation(HORIZONTAL);
                setPadding(0, dp(7), 0, dp(7));
                setMinimumHeight(dp(48));
                check = new GroupNew.Check(on);
                LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
                q.rightMargin = dp(10);
                addView(check, q);
                LinearLayout c = Look.column(on), r = Look.row(on);
                words = Look.text(on, "", 15, R.color.ink);
                r.addView(words, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
                count = Look.text(on, "", 14, R.color.mid);
                count.setPadding(dp(8), 0, 0, 0);
                r.addView(count);
                Look.add(c, r, 0);
                bar = new Bar(on);
                c.addView(bar, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(4)));
                ((LinearLayout.LayoutParams) bar.getLayoutParams()).topMargin = dp(6);
                addView(c, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
                setOnClickListener(v -> choose(i));
                setAccessibilityDelegate(new AccessibilityDelegate() {
                    @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo info) {
                        super.onInitializeAccessibilityNodeInfo(v, info);
                        info.setClassName("android.widget.CheckBox");
                        info.setCheckable(true);
                        info.setChecked(mine);
                    }
                });
                list.addView(this);
            }

            void set(String text, int k, float part, boolean is, boolean ended, boolean moving) {
                words.setText(text);
                count.setText(String.valueOf(k));
                bar.go(part, moving);
                if (is != mine) check.set(is, moving);
                mine = is;
                check.setAlpha(ended && !is ? .35f : 1);
                setEnabled(!ended);
                setContentDescription(text + ", " + (k == 1 ? "1 vote" : k + " votes"));
            }

            void chosen(boolean is) {
                if (is != mine) check.set(is, true);
                mine = is;
            }
        }
    }

    /** How large a part of those who voted chose an answer. */
    private static final class Bar extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Spring at = new Spring(0, .001f, v -> invalidate());

        Bar(MainActivity on) {
            super(on);
            at.like(.45f, .9f);
        }

        void go(float part, boolean moving) {
            if (moving && Look.moves()) at.go(part);
            else at.set(part);
            invalidate();
        }

        @Override protected void onDraw(Canvas c) {
            float h = getHeight(), w = getWidth() * Look.clamp(at.now(), 0, 1);
            p.setColor(getContext().getColor(R.color.on));
            c.drawRoundRect(0, 0, getWidth(), h, h / 2, h / 2, p);
            p.setColor(getContext().getColor(R.color.accent));
            if (w > 0) c.drawRoundRect(0, 0, Math.max(w, h), h, h / 2, h / 2, p);
        }
    }
}
