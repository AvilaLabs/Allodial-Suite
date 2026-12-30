package org.avilalabs.allodialmessages;

import android.view.View;

/** Making a group: who should be in it, and then its name. */
final class GroupNew extends Page {
    GroupNew(MainActivity on) { super(on); }

    @Override View make() { return Look.scroll(plain("Who should be in it?")); }
}
