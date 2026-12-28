package org.avilalabs.allodialmessages;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/** Everybody you write with. */
final class People extends Page {
    private LinearLayout list;
    private TextView line, moves;
    private String shown = "";

    People(MainActivity on) { super(on); }

    @Override View make() {
        LinearLayout all = Look.column(on);
        LinearLayout c = Look.column(on);
        int side = Look.dp(on, 22);
        c.setPadding(side, Look.dp(on, 20), side, side);
        LinearLayout top = Look.row(on);
        Look.add(top, Look.title(on, "Messages"), 0, 0, 1);
        Look.add(top, Look.pill(on, Look.PLAIN, "More", this::more), 0, LayoutParams.WRAP_CONTENT, 0);
        Look.add(c, top, 0);
        Look.add(c, Look.text(on, "A try-out with words that everybody knows. Write nothing private.", 14, R.color.dim), 6);
        line = Look.add(c, Look.text(on, "", 14, R.color.red), 6);
        moves = Look.pill(on, Look.FULL, "", () -> on.act(() -> Core.json("move"), on::fresh));
        Look.add(c, moves, 14);
        list = Look.add(c, Look.column(on), 14);
        all.addView(Look.scroll(c), new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        LinearLayout foot = Look.row(on);
        foot.setPadding(side, Look.dp(on, 8), side, Look.dp(on, 14));
        Look.add(foot, Look.pill(on, Look.FULL, "Invite", this::invite), 0, 0, 1);
        TextView b = Look.add(foot, Look.pill(on, Look.SOFT, "Answer one", this::answer), 0, 0, 1);
        ((LinearLayout.LayoutParams) b.getLayoutParams()).leftMargin = Look.dp(on, 10);
        all.addView(foot);
        return all;
    }

    @Override void update(JSONObject s) {
        String trouble = s.optString("trouble");
        line.setVisibility(s.optBoolean("online") ? View.GONE : View.VISIBLE);
        boolean soon = trouble.equals("not connected yet");
        line.setTextColor(on.getColor(soon ? R.color.dim : R.color.red));
        line.setText(soon ? "Connecting to the host" : "No connection to the host. " + trouble);
        int m = s.optInt("moves");
        moves.setVisibility(m > 0 ? View.VISIBLE : View.GONE);
        moves.setText(m == 1 ? "Tell one contact about this phone" : "Tell " + m + " contacts about this phone");
        JSONArray all = s.optJSONArray("contacts");
        String now = String.valueOf(all);
        if (all == null || now.equals(shown)) return;
        shown = now;
        list.removeAllViews();
        if (all.length() == 0) say(list, "There is nobody here yet. Invite somebody, or answer an invitation. If you meet, one phone scans "
            + "the other, and then the other way round.", 10);
        java.util.ArrayList<JSONObject> sorted = new java.util.ArrayList<>();
        for (int i = 0; i < all.length(); i++) sorted.add(all.optJSONObject(i));
        sorted.sort((a, b) -> Long.compare(b.optLong("at"), a.optLong("at")));
        for (JSONObject p : sorted) list.addView(one(p));
    }

    static String standing(JSONObject p) {
        return switch (p.optString("standing")) {
            case "invited" -> "Invited, no answer yet";
            case "answered" -> "Waiting for their phone";
            case "used" -> "Somebody else used this invitation";
            case "expired" -> "The invitation is over";
            case "needs-device" -> "Your device has to sign first";
            case "copied" -> "Somebody else writes with your key";
            default -> p.optBoolean("second") ? "Two people answered your invitation"
                : p.optBoolean("met") ? "You have met" : p.optBoolean("compared") ? "You compared the words" : "Not compared yet";
        };
    }

    static String name(JSONObject p) {
        String n = p.optString("name");
        return n.isEmpty() ? "Somebody" : n;
    }

    private View one(JSONObject p) {
        LinearLayout r = Look.row(on);
        r.setPadding(Look.dp(on, 10), Look.dp(on, 11), Look.dp(on, 10), Look.dp(on, 11));
        TextView face = Look.weight(Look.text(on, name(p).substring(0, name(p).offsetByCodePoints(0, 1)), 19, R.color.mid), 400);
        face.setGravity(Gravity.CENTER);
        face.setBackground(Look.round(on.getColor(R.color.on), Look.dp(on, 24)));
        face.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        r.addView(face, new LinearLayout.LayoutParams(Look.dp(on, 46), Look.dp(on, 46)));
        LinearLayout c = Look.column(on);
        boolean unread = p.optInt("unread") > 0;
        TextView n = Look.weight(Look.text(on, name(p), 17, R.color.ink), unread ? 600 : 450);
        n.setSingleLine();
        n.setEllipsize(TextUtils.TruncateAt.END);
        Look.add(c, n, 0);
        boolean fine = p.optString("standing").equals("connected") && !p.optString("last").isEmpty();
        TextView last = Look.text(on, fine ? p.optString("last").replace('\n', ' ') : standing(p), 15,
            unread && fine ? R.color.ink : R.color.dim);
        last.setSingleLine();
        last.setEllipsize(TextUtils.TruncateAt.END);
        Look.add(c, last, 1);
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        w.setMargins(Look.dp(on, 14), 0, Look.dp(on, 10), 0);
        r.addView(c, w);
        if (unread) {
            TextView dot = Look.weight(Look.text(on, "" + p.optInt("unread"), 12, R.color.on_accent), 600);
            dot.setGravity(Gravity.CENTER);
            dot.setMinWidth(Look.dp(on, 22));
            dot.setBackground(Look.round(on.getColor(R.color.accent), Look.dp(on, 11)));
            r.addView(dot, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, Look.dp(on, 22)));
        } else if (p.has("at")) r.addView(Look.text(on, Talk.when(on, p.optLong("at")), 13, R.color.dim));
        Look.press(r, Look.round(0, Look.dp(on, 20)), Look.dp(on, 20), () -> open(on, p));
        return r;
    }

    static void open(MainActivity on, JSONObject p) {
        String s = p.optString("standing");
        on.push(s.equals("invited") || s.equals("expired") || s.equals("used") ? new Person(on, p.optInt("n"))
            : new Talk(on, p.optInt("n")));
    }

    private void invite() {
        Sheet s = new Sheet(on, "Invite somebody");
        EditText name = Look.add(s.in, Look.field(on, "What you call them", false), 14);
        Look.add(s.in, Look.text(on, "Your device shows this name each time it signs something for them, and they see it then too.", 14,
            R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Make the invitation", () -> on.act(() -> Core.json("invite", name.getText()), r -> {
            s.close();
            on.push(new Person(on, r.optInt("n")));
        })), 16);
    }

    private void answer() {
        Sheet s = new Sheet(on, "Answer an invitation");
        EditText name = Look.add(s.in, Look.field(on, "What you call them", false), 14);
        Look.add(s.in, Look.text(on, "Your device shows this name each time it signs something for them, and they see it then too.", 14,
            R.color.dim), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Scan their code", () -> {
            String n = name.getText().toString().trim();
            if (n.isEmpty()) {
                on.tell("Write what you call them. Your device shows that name.");
                return;
            }
            s.close();
            on.camera(() -> on.push(new Scan(on, "Point it at their phone", t -> accept(t, n))));
        }), 14);
        EditText letters = Look.add(s.in, Look.field(on, "Or paste the letters", true), 18);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Use the letters", () -> on.act(() ->
            Core.json("accept", letters.getText(), name.getText()), r -> {
                s.close();
                on.push(new Person(on, r.optInt("n")));
            })), 10);
    }

    private void accept(String letters, String name) {
        on.act(() -> Core.json("accept", letters, name, 1), r -> on.push(new Person(on, r.optInt("n"))));
    }

    private void more() {
        JSONObject s = on.state();
        Sheet h = new Sheet(on, s.optString("name"));
        int sealed = s.optInt("sealed"), shown = s.optInt("shown");
        if (shown > 0) h.line("Close the old messages", () -> on.command("close-old"));
        else if (sealed > 0) h.line("Open old messages with the device", () -> on.act(() -> Core.json("open-old"), on::fresh));
        Look.add(h.in, Look.text(on, "Set of words " + (s.optInt("person") + 1) + ". This phone was replaced " + switch (s.optInt("generation")) {
            case 0 -> "never";
            case 1 -> "once";
            default -> s.optInt("generation") + " times";
        } + " before. A new phone will ask for that.", 14, R.color.dim), 6);
        h.line("Address of the host", this::host);
        h.line("What this app doesn't do", () -> on.push(new Limits(on)));
    }

    private void host() {
        Sheet h = new Sheet(on, "Address of the host");
        EditText host = Look.add(h.in, Look.field(on, "Address", true), 14);
        host.setText(on.state().optString("host"));
        CheckBox near = Look.add(h.in, Start.near(on), 12);
        near.setChecked(on.state().optBoolean("near"));
        Look.add(h.in, Look.pill(on, Look.FULL, "Use it", () -> on.act(() ->
            Core.json("host", host.getText(), near.isChecked() ? 1 : 0), r -> h.close())), 16);
    }

    static void copy(MainActivity on, String what) {
        ClipData d = ClipData.newPlainText("", what);
        android.os.PersistableBundle b = new android.os.PersistableBundle();
        b.putBoolean("android.content.extra.IS_SENSITIVE", true);
        d.getDescription().setExtras(b);
        on.getSystemService(ClipboardManager.class).setPrimaryClip(d);
    }

    /** What nobody should have to find out by themselves. */
    static final class Limits extends Page {
        Limits(MainActivity on) { super(on); }

        @Override View make() {
            LinearLayout c = plain("What it doesn't do");
            for (String s : new String[] {
                "It runs only while it is open. When you close it, nothing arrives, and the host sees that you are away.",
                "Somebody who has broken into your phone reads what you read. Only what the device shows is safe from them.",
                "The other person can show your messages to anybody. Those that disappear too, if they take a picture first.",
                "The words behind this try-out are test words. Anybody who knows them can be you.",
                "The host doesn't learn who writes to whom, and it can see your address and when the app is open.",
                "Messages are only on the two phones. If one is lost, its messages are gone, and the words of your device don't bring them back.",
                "Nobody outside the project has reviewed any of this."})
                say(c, s, 14);
            return Look.scroll(c);
        }
    }
}
