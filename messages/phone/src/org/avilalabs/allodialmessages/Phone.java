package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.OutcomeReceiver;
import android.os.SystemClock;
import android.telecom.CallAttributes;
import android.telecom.CallControl;
import android.telecom.CallControlCallback;
import android.telecom.CallEndpoint;
import android.telecom.CallEventCallback;
import android.telecom.CallException;
import android.telecom.DisconnectCause;
import android.telecom.PhoneAccount;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * Tells Android that there is a call, as the phone's own dialer does. Then the buttons of a headset, a watch and a car work for it, Android moves the
 * sound between them, and an ordinary call and this one take turns. All of it stays on the phone. A headset, a watch or a car that is connected gets the
 * name that a locked phone may show.
 *
 * This is part of Android since version 14. `CallSound` does without it on older ones.
 */
@SuppressLint("NewApi") final class Phone {
    /** What others ask for: the headset, the watch, the car, or an ordinary call that begins. */
    interface Asks {
        void answer();

        void end();

        /** Another call wants the microphone, or gives it back. */
        void hold(boolean on);

        void mute(boolean on);

        /** The sound comes out somewhere else, or there are other ways for it. */
        void moved();
    }

    /** Android moves the sound by itself when something comes or goes, and this long after that it isn't somebody's choice. */
    private static final long ITSELF = 2500;

    private final Context on;
    private final Asks asks;
    private final Route route;
    private final List<CallEndpoint> ends = new ArrayList<>();
    private CallControl call;
    private CallEndpoint now;
    private long changed;
    private boolean active, over, held, incoming, video;
    private Boolean mute;
    private DisconnectCause cause;

    static boolean able() { return Build.VERSION.SDK_INT >= 34; }

    Phone(Context on, boolean incoming, String name, boolean video, Asks asks) {
        this.on = on;
        this.asks = asks;
        this.incoming = incoming;
        this.video = video;
        route = new Route(video);
        TelecomManager m = on.getSystemService(TelecomManager.class);
        PhoneAccountHandle us = new PhoneAccountHandle(new ComponentName(on, MainActivity.class), "calls");
        try {
            m.registerPhoneAccount(PhoneAccount.builder(us, on.getString(R.string.app)).setCapabilities(PhoneAccount.CAPABILITY_SUPPORTS_TRANSACTIONAL_OPERATIONS
                | PhoneAccount.CAPABILITY_SUPPORTS_VIDEO_CALLING).build());
            m.addCall(new CallAttributes.Builder(us, incoming ? CallAttributes.DIRECTION_INCOMING : CallAttributes.DIRECTION_OUTGOING, name, Uri.parse("allodial:call"))
                .setCallType(video ? CallAttributes.VIDEO_CALL : CallAttributes.AUDIO_CALL)
                .setCallCapabilities(CallAttributes.SUPPORTS_SET_INACTIVE | CallAttributes.SUPPORTS_VIDEO_CALLING).build(), Calls.MAIN::post, begun, control, events);
        } catch (RuntimeException e) {
            // A phone without it. The call goes on all the same.
            failed();
        }
    }

    /** Android didn't take the call, so `CallSound` has to do it alone. */
    boolean failed;

    private void failed() {
        failed = true;
        asks.moved();
    }

    private final OutcomeReceiver<CallControl, CallException> begun = new OutcomeReceiver<>() {
        @Override public void onResult(CallControl c) {
            call = c;
            // Things that happened before Android was ready.
            if (over) c.disconnect(cause, Calls.MAIN::post, done(null));
            else if (active) active();
            if (!over && mute != null) mute(mute);
        }

        @Override public void onError(CallException e) { if (!over) failed(); }
    };

    private OutcomeReceiver<Void, CallException> done(Runnable bad) {
        return new OutcomeReceiver<>() {
            @Override public void onResult(Void v) { }

            @Override public void onError(CallException e) { if (bad != null && !over) bad.run(); }
        };
    }

    private final CallControlCallback control = new CallControlCallback() {
        @Override public void onSetActive(Consumer<Boolean> ok) {
            ok.accept(true);
            holds(false);
        }

        @Override public void onSetInactive(Consumer<Boolean> ok) {
            ok.accept(true);
            holds(true);
        }

        @Override public void onAnswer(int kind, Consumer<Boolean> ok) {
            active = true;
            ok.accept(true);
            asks.answer();
        }

        @Override public void onDisconnect(DisconnectCause why, Consumer<Boolean> ok) {
            over = true;
            ok.accept(true);
            asks.end();
        }

        @Override public void onCallStreamingStarted(Consumer<Boolean> ok) { ok.accept(false); }
    };

    private final CallEventCallback events = new CallEventCallback() {
        @Override public void onCallEndpointChanged(CallEndpoint e) {
            now = e;
            boolean itself = SystemClock.elapsedRealtime() - changed < ITSELF;
            Route.Way w = route.now();
            // Somebody chose it on the watch or in the car.
            if (!itself && w != null && w.id() != id(e)) route.choose(id(e));
            go();
        }

        @Override public void onAvailableCallEndpointsChanged(List<CallEndpoint> all) {
            changed = SystemClock.elapsedRealtime();
            ends.clear();
            ends.addAll(all);
            List<Route.Way> ways = new ArrayList<>();
            for (CallEndpoint e : all) if (kind(e) != null) ways.add(new Route.Way(id(e), kind(e), kind(e) == Route.Kind.WIRE ? "" : String.valueOf(e.getEndpointName())));
            route.are(ways);
            go();
        }

        @Override public void onMuteStateChanged(boolean is) {
            // It says so once at the beginning, too.
            if (mute != null && mute == is) return;
            boolean first = mute == null;
            mute = is;
            if (!first || is) asks.mute(is);
        }

        @Override public void onCallStreamingFailed(int why) { }

        @Override public void onEvent(String what, Bundle more) { }
    };

    private void holds(boolean is) {
        if (held == is) return;
        held = is;
        asks.hold(is);
    }

    private static Route.Kind kind(CallEndpoint e) {
        return switch (e.getEndpointType()) {
            case CallEndpoint.TYPE_EARPIECE -> Route.Kind.EAR;
            case CallEndpoint.TYPE_SPEAKER -> Route.Kind.SPEAKER;
            case CallEndpoint.TYPE_WIRED_HEADSET -> Route.Kind.WIRE;
            case CallEndpoint.TYPE_BLUETOOTH -> Route.air(String.valueOf(e.getEndpointName()));
            default -> null;
        };
    }

    private static int id(CallEndpoint e) { return e.getIdentifier().hashCode(); }

    /** Brings the sound to where it should be. */
    private void go() {
        Route.Way w = route.now();
        if (call != null && !over && w != null && now != null && id(now) != w.id()) for (CallEndpoint e : ends) if (id(e) == w.id())
            call.requestCallEndpointChange(e, Calls.MAIN::post, done(null));
        asks.moved();
    }

    // -- what this phone does

    Route route() { return route; }

    void choose(int id) {
        if (route.choose(id)) go();
    }

    void video() {
        if (!video && call != null && Build.VERSION.SDK_INT >= 35) call.requestVideoState(CallAttributes.VIDEO_CALL, Calls.MAIN::post, done(null));
        video = true;
        if (route.video()) go();
    }

    /** The two talk now. An ordinary call that is going on is put on hold, if that goes. */
    void active() {
        active = true;
        if (call == null || over) return;
        if (incoming) call.answer(video ? CallAttributes.VIDEO_CALL : CallAttributes.AUDIO_CALL, Calls.MAIN::post, done(null));
        else call.setActive(Calls.MAIN::post, done(null));
    }

    /** This call waits, or goes on. */
    void hold(boolean is) {
        held = is;
        if (call == null || over) return;
        if (is) call.setInactive(Calls.MAIN::post, done(null));
        // The other call may not want to wait.
        else call.setActive(Calls.MAIN::post, done(() -> holds(true)));
    }

    void mute(boolean is) {
        boolean other = mute == null || mute != is;
        mute = is;
        if (other && call != null && !over && Build.VERSION.SDK_INT >= 35) call.requestMuteState(is, Calls.MAIN::post, done(null));
    }

    void end(String why, boolean caller) {
        if (over) return;
        over = true;
        cause = new DisconnectCause(switch (why) {
            case "missed", "failed" -> caller ? DisconnectCause.REMOTE : DisconnectCause.MISSED;
            case "declined" -> caller ? DisconnectCause.REMOTE : DisconnectCause.REJECTED;
            case "busy" -> DisconnectCause.REMOTE;
            default -> DisconnectCause.LOCAL;
        });
        if (call != null) call.disconnect(cause, Calls.MAIN::post, done(null));
    }
}
