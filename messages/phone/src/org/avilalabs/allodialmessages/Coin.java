package org.avilalabs.allodialmessages;

import android.text.Editable;
import android.text.TextWatcher;

/** Two dollar signs in a row become a bitcoin sign. A backspace right after that brings the two back, and then they stay. */
final class Coin implements TextWatcher {
    private static final char SIGN = '\u20bf';
    /** Where a sign was made with the last key, and where two dollar signs are wanted. */
    private int made = -1, kept = -1;
    private int end = -1;
    private boolean back, own;

    @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {
        if (own) return;
        back = made >= 0 && count - after == 1 && start + after == made && start + count <= s.length() && s.charAt(made) == SIGN;
    }

    @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
        if (!own) end = count > before ? start + count : -1;
    }

    @Override public void afterTextChanged(Editable s) {
        if (own) return;
        own = true;
        int was = made;
        made = -1;
        if (back) {
            s.insert(was, "$$");
            kept = was;
        } else if (end >= 2 && end <= s.length() && s.charAt(end - 1) == '$' && s.charAt(end - 2) == '$') {
            if (kept < 0 || end - 2 != kept && end - 2 != kept + 1) {
                s.replace(end - 2, end, String.valueOf(SIGN));
                made = end - 2;
                kept = -1;
            }
        } else if (end >= 0) kept = -1;
        back = false;
        own = false;
    }
}
