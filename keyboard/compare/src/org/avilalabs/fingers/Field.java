package org.avilalabs.fingers;

import android.app.Activity;
import android.os.Bundle;
import android.text.InputType;
import android.view.WindowInsets;
import android.widget.EditText;
import android.widget.LinearLayout;

/** One field to write in. */
public final class Field extends Activity {
    static Field now;
    EditText field;
    String action = "";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        now = this;
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setOnApplyWindowInsetsListener((v, in) -> {
            l.setPadding(0, in.getInsets(WindowInsets.Type.statusBars()).top, 0, 0);
            return in;
        });
        field = new EditText(this);
        l.addView(field);
        setContentView(l);
        type(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_AUTO_CORRECT | InputType.TYPE_TEXT_FLAG_MULTI_LINE, 0);
        field.setOnEditorActionListener((v, a, e) -> {
            action = "action " + a;
            return true;
        });
    }

    void type(int input, int options) {
        field.setText("");
        field.setInputType(input);
        field.setImeOptions(options);
        field.requestFocus();
        getWindow().getInsetsController().show(WindowInsets.Type.ime());
    }
}
