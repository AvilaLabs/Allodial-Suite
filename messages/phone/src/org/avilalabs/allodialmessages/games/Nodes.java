package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.view.accessibility.AccessibilityNodeProvider;
import java.util.ArrayList;
import java.util.function.Consumer;

/** What a screen reader finds on a board that draws itself. */
final class Nodes extends AccessibilityNodeProvider {
    /** Where it is, what it is, and what a tap does, if it does anything. */
    record Node(RectF at, String says, Runnable tap) { }

    private final GameView of;
    private final Consumer<ArrayList<Node>> fill;
    private final ArrayList<Node> all = new ArrayList<>();
    private int focus = -1, hovered = -1;

    Nodes(GameView of, Consumer<ArrayList<Node>> fill) {
        this.of = of;
        this.fill = fill;
    }

    static boolean reader(Context on) {
        AccessibilityManager m = on.getSystemService(AccessibilityManager.class);
        return m != null && m.isTouchExplorationEnabled();
    }

    private void look() {
        all.clear();
        fill.accept(all);
    }

    /** The finger of somebody who listens. False if there is nothing to find here. */
    boolean hover(MotionEvent m) {
        if (!reader(of.on)) return false;
        look();
        if (all.isEmpty()) return false;
        int to = -1;
        if (m.getActionMasked() != MotionEvent.ACTION_HOVER_EXIT)
            for (int i = 0; i < all.size(); i++) if (all.get(i).at.contains(m.getX(), m.getY())) to = i;
        if (to != hovered) {
            if (to >= 0) event(to, AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
            if (hovered >= 0) event(hovered, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
            hovered = to;
        }
        return true;
    }

    private void event(int i, int type) {
        AccessibilityEvent v = new AccessibilityEvent(type);
        v.setPackageName(of.on.getPackageName());
        v.setClassName("android.widget.Button");
        v.setSource(of, i);
        if (i < all.size()) v.setContentDescription(all.get(i).says);
        if (of.getParent() != null) of.getParent().requestSendAccessibilityEvent(of, v);
    }

    @Override public AccessibilityNodeInfo createAccessibilityNodeInfo(int id) {
        look();
        if (id == HOST_VIEW_ID) {
            AccessibilityNodeInfo n = new AccessibilityNodeInfo(of);
            of.onInitializeAccessibilityNodeInfo(n);
            for (int i = 0; i < all.size(); i++) n.addChild(of, i);
            return n;
        }
        if (id < 0 || id >= all.size()) return null;
        Node x = all.get(id);
        AccessibilityNodeInfo n = new AccessibilityNodeInfo(of, id);
        n.setPackageName(of.on.getPackageName());
        n.setClassName(x.tap == null ? "android.view.View" : "android.widget.Button");
        n.setParent(of);
        n.setContentDescription(x.says);
        int[] o = new int[2];
        of.getLocationOnScreen(o);
        Rect r = new Rect();
        x.at.round(r);
        r.offset(o[0], o[1]);
        n.setBoundsInScreen(r);
        n.setEnabled(true);
        n.setVisibleToUser(true);
        if (x.tap != null) {
            n.setClickable(true);
            n.addAction(AccessibilityAction.ACTION_CLICK);
        }
        n.setAccessibilityFocused(focus == id);
        n.addAction(focus == id ? AccessibilityAction.ACTION_CLEAR_ACCESSIBILITY_FOCUS : AccessibilityAction.ACTION_ACCESSIBILITY_FOCUS);
        return n;
    }

    @Override public boolean performAction(int id, int action, Bundle args) {
        if (id == HOST_VIEW_ID) return of.performAccessibilityAction(action, args);
        look();
        if (id < 0 || id >= all.size()) return false;
        switch (action) {
            case AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS -> {
                focus = id;
                event(id, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
            }
            case AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS -> {
                focus = -1;
                event(id, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
            }
            case AccessibilityNodeInfo.ACTION_CLICK -> {
                if (all.get(id).tap == null) return false;
                all.get(id).tap.run();
                event(id, AccessibilityEvent.TYPE_VIEW_CLICKED);
            }
            default -> { return false; }
        }
        of.wake();
        return true;
    }
}
