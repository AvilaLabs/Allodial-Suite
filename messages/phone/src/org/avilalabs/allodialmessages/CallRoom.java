package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.Context;
import android.view.MotionEvent;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;

/** Who it is and what there is to decide, between the top of the screen and the buttons. If large letters need the room, first the gap above gives way,
 * then the picture of the person. What still doesn't fit can be scrolled, so that no button is ever under another one. */
@SuppressLint("ViewConstructor")
final class CallRoom extends ScrollView {
    private final LinearLayout in;
    private final View face;
    private int gap, size;

    CallRoom(Context c, LinearLayout in, View face) {
        super(c);
        this.in = in;
        this.face = face;
        addView(in, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
    }

    /** The gap above and the picture as they are if there is enough room. */
    void wants(int gap, int size) {
        if (this.gap == gap && this.size == size) return;
        this.gap = gap;
        this.size = size;
        requestLayout();
    }

    @Override protected void onMeasure(int w, int h) {
        int room = MeasureSpec.getMode(h) == MeasureSpec.UNSPECIFIED ? Integer.MAX_VALUE : MeasureSpec.getSize(h);
        for (int s : new int[] {size, size * 5 / 8, 0}) {
            face.getLayoutParams().width = face.getLayoutParams().height = s;
            in.setPadding(0, 0, 0, 0);
            again(w, h);
            if (in.getMeasuredHeight() <= room) break;
        }
        int above = Math.max(0, Math.min(gap, room - in.getMeasuredHeight()));
        if (above == 0) return;
        in.setPadding(0, above, 0, 0);
        again(w, h);
    }

    private void again(int w, int h) {
        face.forceLayout();
        in.forceLayout();
        super.onMeasure(w, h);
    }

    /** Without anything to scroll, a tap is for what lies behind it. */
    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent e) { return (canScrollVertically(1) || canScrollVertically(-1)) && super.onTouchEvent(e); }
}
