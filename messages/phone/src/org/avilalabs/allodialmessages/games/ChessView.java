package org.avilalabs.allodialmessages;

import android.graphics.Canvas;

final class ChessView extends GameView {
    ChessView(MainActivity on) { super(on); }
    @Override float high() { return 1; }
    @Override void rest() { }
    @Override void go(Step s) { ended(); }
    @Override boolean tick(float dt) { return false; }
    @Override void paint(Canvas c) { }
    @Override String say() { return ""; }
}
