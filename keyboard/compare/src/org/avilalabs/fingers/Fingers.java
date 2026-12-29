package org.avilalabs.fingers;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.inputmethod.InputMethodManager;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileWriter;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;

/**
 * Does what a file says, with touches that come from outside of the app like real ones. The lines are
 *
 *   tap X Y [MS]      a finger comes down, stays so long, and leaves
 *   down ID X Y       and   move ID X Y   and   up ID, for more than one finger
 *   wait MS
 *   text              writes what is in the field to the answers
 *   clear             empties the field
 *   field TYPE OPTIONS   another kind of field, numbers as in EditorInfo
 *   shot NAME         a picture of the screen, NAME.png beside the answers
 *   explore           from here on a finger only looks for things, as with TalkBack
 *   heard             writes the names of what the finger came over to the answers
 *   shell COMMAND     what adb shell would do, to open another app
 *   say WORDS         writes these words to the answers
 */
public final class Fingers extends Instrumentation {
    private Bundle args;
    private UiAutomation touch;
    private long began, at;
    private boolean explore;
    private final StringBuffer heard = new StringBuffer();
    private final List<float[]> down = new ArrayList<>();

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        args = b;
        start();
    }

    @Override public void onStart() {
        super.onStart();
        Bundle out = new Bundle();
        try {
            touch = getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
            Intent i = new Intent(getTargetContext(), Field.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            Field f = (Field) startActivitySync(i);
            Thread.sleep(2500);
            File answers = new File(getTargetContext().getExternalFilesDir(null), "answers.txt");
            try (BufferedReader r = new BufferedReader(new InputStreamReader(
                    new ParcelFileDescriptor.AutoCloseInputStream(touch.executeShellCommand("cat " + args.getString("file")))));
                 FileWriter w = new FileWriter(answers)) {
                List<String> lines = new ArrayList<>();
                for (String l; (l = r.readLine()) != null;) lines.add(l);
                at = SystemClock.uptimeMillis();
                for (String l : lines) one(f, l.split(" "), l, w);
            }
            out.putString("answers", answers.getPath());
        } catch (Exception e) {
            out.putString("failed", String.valueOf(e));
        }
        finish(Activity.RESULT_OK, out);
    }

    private void one(Field f, String[] t, String line, FileWriter w) throws Exception {
        switch (t[0]) {
            case "tap" -> {
                send(MotionEvent.ACTION_DOWN, 0, n(t[1]), n(t[2]));
                pause(t.length > 3 ? Long.parseLong(t[3]) : 40);
                send(MotionEvent.ACTION_UP, 0, n(t[1]), n(t[2]));
            }
            case "down" -> send(MotionEvent.ACTION_DOWN, (int) n(t[1]), n(t[2]), n(t[3]));
            case "move" -> send(MotionEvent.ACTION_MOVE, (int) n(t[1]), n(t[2]), n(t[3]));
            case "up" -> send(MotionEvent.ACTION_UP, (int) n(t[1]), 0, 0);
            case "wait" -> pause(Long.parseLong(t[1]));
            case "say" -> w.write(line.substring(4) + "\n");
            case "text" -> {
                String[] s = new String[1];
                runOnMainSync(() -> {
                    s[0] = f.field.getText().toString().replace("\n", "\\n") + "\t" + f.action;
                    f.action = "";
                });
                w.write(s[0] + "\n");
                w.flush();
                at = SystemClock.uptimeMillis();
            }
            case "explore" -> {
                android.accessibilityservice.AccessibilityServiceInfo i = touch.getServiceInfo();
                i.flags |= android.accessibilityservice.AccessibilityServiceInfo.FLAG_REQUEST_TOUCH_EXPLORATION_MODE;
                touch.setServiceInfo(i);
                explore = true;
                touch.setOnAccessibilityEventListener(e -> {
                    if (e.getEventType() == android.view.accessibility.AccessibilityEvent.TYPE_VIEW_HOVER_ENTER) heard.append(e.getText()).append(' ');
                });
            }
            case "shell" -> {
                touch.executeShellCommand(line.substring(6)).close();
                at = SystemClock.uptimeMillis();
            }
            case "heard" -> {
                w.write(heard + "\n");
                heard.setLength(0);
            }
            case "shot" -> {
                android.graphics.Bitmap b = touch.takeScreenshot();
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(new File(f.getExternalFilesDir(null), t[1] + ".png"))) {
                    b.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, o);
                }
                at = SystemClock.uptimeMillis();
            }
            case "clear" -> {
                runOnMainSync(() -> {
                    f.field.setText("");
                    f.getSystemService(InputMethodManager.class).restartInput(f.field);
                });
                at = SystemClock.uptimeMillis();
            }
            case "field" -> {
                runOnMainSync(() -> {
                    f.type(Integer.decode(t[1]), Integer.decode(t[2]));
                    f.getSystemService(InputMethodManager.class).restartInput(f.field);
                });
                at = SystemClock.uptimeMillis();
            }
            default -> { }
        }
    }

    private static float n(String s) { return Float.parseFloat(s); }

    /** Waits until so long after the last one was due, so that what is slow in here doesn't make the typing slower. */
    private void pause(long ms) {
        at += ms;
        long rest = at - SystemClock.uptimeMillis();
        if (rest > 0) SystemClock.sleep(rest);
        else at = SystemClock.uptimeMillis();
    }

    private void send(int action, int id, float x, float y) {
        int i = 0;
        while (i < down.size() && down.get(i)[0] != id) i++;
        if (action == MotionEvent.ACTION_DOWN) {
            down.add(new float[] {id, x, y});
        } else if (i == down.size()) {
            return;
        } else if (action == MotionEvent.ACTION_MOVE) {
            down.get(i)[1] = x;
            down.get(i)[2] = y;
        }
        int n = down.size();
        long now = SystemClock.uptimeMillis();
        if (n == 1 && action == MotionEvent.ACTION_DOWN) began = now;
        MotionEvent.PointerProperties[] p = new MotionEvent.PointerProperties[n];
        MotionEvent.PointerCoords[] c = new MotionEvent.PointerCoords[n];
        for (int k = 0; k < n; k++) {
            p[k] = new MotionEvent.PointerProperties();
            p[k].id = (int) down.get(k)[0];
            p[k].toolType = MotionEvent.TOOL_TYPE_FINGER;
            c[k] = new MotionEvent.PointerCoords();
            c[k].x = down.get(k)[1];
            c[k].y = down.get(k)[2];
            c[k].pressure = 1;
            c[k].size = 1;
        }
        int a = action == MotionEvent.ACTION_MOVE || n == 1 ? action
            : (action == MotionEvent.ACTION_DOWN ? MotionEvent.ACTION_POINTER_DOWN : MotionEvent.ACTION_POINTER_UP) | i << MotionEvent.ACTION_POINTER_INDEX_SHIFT;
        // What Android makes of a single finger while things are explored by touch
        if (explore) a = a == MotionEvent.ACTION_DOWN ? MotionEvent.ACTION_HOVER_ENTER : a == MotionEvent.ACTION_UP ? MotionEvent.ACTION_HOVER_EXIT
            : MotionEvent.ACTION_HOVER_MOVE;
        MotionEvent e = MotionEvent.obtain(began, now, a, n, p, c, 0, 0, 1, 1, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        touch.injectInputEvent(e, false);
        e.recycle();
        if (action == MotionEvent.ACTION_UP) down.remove(i);
    }
}
