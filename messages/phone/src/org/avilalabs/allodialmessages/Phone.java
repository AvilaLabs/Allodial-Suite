package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.OutcomeReceiver;
import android.os.SystemClock;
import android.telecom.CallEndpoint;
import android.telecom.CallEndpointException;
import android.telecom.Connection;
import android.telecom.ConnectionRequest;
import android.telecom.ConnectionService;
import android.telecom.DisconnectCause;
import android.telecom.PhoneAccount;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.telecom.VideoProfile;
import java.util.ArrayList;
import java.util.List;

/**
 * Tells Android that there is a call, as the phone's own dialer does. Then the buttons of a headset, a watch and a car work for it, Android moves the
 * sound between them, and an ordinary call and this one take turns. All of it stays on the phone. A headset, a watch or a car that is connected gets the
 * name that a locked phone may show.
 *
 * Android has a newer way for this, but with that one the volume keys do nothing while it rings: Android keeps them for itself and tells nobody.
 * What moves the sound here exists since version 14. `CallSound` does without all of it on older ones.
 */
@SuppressLint({"NewApi", "MissingPermission"}) final class Phone {
    /** What others ask for: the headset, the watch, the car, or an ordinary call that begins. */
    interface Asks {
        void answer();

        void end();

        /** Another call wants the microphone, or gives it back. */
        void hold(boolean on);

        void mute(boolean on);

        /** Somebody pressed a key for the volume while it rings. */
        void silence();

        /** The sound comes out somewhere else, or there are other ways for it. */
        void moved();
    }

    /** Android moves the sound by itself when something comes or goes, and this long after that it isn't somebody's choice. */
    private static final long ITSELF = 2500;

    private final Context on;
    private final Asks asks;
    private final Route route;
    private final List<CallEndpoint> ends = new ArrayList<>();
    private final String name;
    /** Android asks for it a moment after it was told of the call. */
    private Line call;
    private static Phone waits;
    private CallEndpoint now;
    private long changed;
    private boolean active, over, held, incoming, video;
    private Boolean mute;

    static boolean able() { return Build.VERSION.SDK_INT >= 34; }

    Phone(Context on, boolean incoming, String name, boolean video, Asks asks) {
        this.on = on;
        this.asks = asks;
        this.incoming = incoming;
        this.video = video;
        route = new Route(video);
        this.name = name;
        TelecomManager m = on.getSystemService(TelecomManager.class);
        PhoneAccountHandle us = new PhoneAccountHandle(new ComponentName(on, Lines.class), "line");
        Uri who = Uri.fromParts("allodial", "call", null);
        int kind = video ? VideoProfile.STATE_BIDIRECTIONAL : VideoProfile.STATE_AUDIO_ONLY;
        Bundle b = new Bundle();
        waits = this;
        try {
            m.registerPhoneAccount(PhoneAccount.builder(us, on.getString(R.string.app)).setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED
                | PhoneAccount.CAPABILITY_SUPPORTS_VIDEO_CALLING).addSupportedUriScheme("allodial").build());
            if (incoming) {
                b.putParcelable(TelecomManager.EXTRA_INCOMING_CALL_ADDRESS, who);
                b.putInt(TelecomManager.EXTRA_INCOMING_VIDEO_STATE, kind);
                m.addNewIncomingCall(us, b);
            } else {
                b.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, us);
                b.putInt(TelecomManager.EXTRA_START_CALL_WITH_VIDEO_STATE, kind);
                m.placeCall(who, b);
            }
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

    /** Only Android can use it. */
    public static final class Lines extends ConnectionService {
        @Override public Connection onCreateIncomingConnection(PhoneAccountHandle us, ConnectionRequest r) { return line(); }

        @Override public Connection onCreateOutgoingConnection(PhoneAccountHandle us, ConnectionRequest r) { return line(); }

        @Override public void onCreateIncomingConnectionFailed(PhoneAccountHandle us, ConnectionRequest r) { fails(); }

        @Override public void onCreateOutgoingConnectionFailed(PhoneAccountHandle us, ConnectionRequest r) { fails(); }

        private static Connection line() {
            Phone p = waits;
            waits = null;
            // It was over before Android asked.
            if (p == null || p.over) return Connection.createCanceledConnection();
            return p.begun();
        }

        private static void fails() {
            Phone p = waits;
            waits = null;
            if (p != null && !p.over) p.failed();
        }
    }

    private Line begun() {
        call = new Line();
        call.setConnectionProperties(Connection.PROPERTY_SELF_MANAGED);
        call.setConnectionCapabilities(Connection.CAPABILITY_HOLD | Connection.CAPABILITY_SUPPORT_HOLD | Connection.CAPABILITY_MUTE);
        call.setAudioModeIsVoip(true);
        call.setCallerDisplayName(name, TelecomManager.PRESENTATION_ALLOWED);
        call.setVideoState(video ? VideoProfile.STATE_BIDIRECTIONAL : VideoProfile.STATE_AUDIO_ONLY);
        // The two may have been talking already.
        if (active) call.setActive();
        else if (incoming) call.setRinging();
        else call.setDialing();
        return call;
    }

    private final class Line extends Connection {
        @Override public void onShowIncomingCallUi() { }

        @Override public void onSilence() { asks.silence(); }

        @Override public void onAnswer(int kind) {
            active = true;
            setActive();
            asks.answer();
        }

        @Override public void onReject() { gone(DisconnectCause.REJECTED); }

        @Override public void onDisconnect() { gone(DisconnectCause.LOCAL); }

        @Override public void onAbort() { gone(DisconnectCause.LOCAL); }

        private void gone(int why) {
            boolean was = over;
            over = true;
            setDisconnected(new DisconnectCause(why));
            destroy();
            if (!was) asks.end();
        }

        @Override public void onHold() {
            setOnHold();
            holds(true);
        }

        @Override public void onUnhold() {
            setActive();
            holds(false);
        }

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

        /** From the button of a headset or a car. Android has a state of its own for this, which doesn't know what was tapped on the screen. */
        @Override public void onMuteStateChanged(boolean is) {
            boolean first = mute == null;
            mute = is;
            // It says so once at the beginning, too.
            if (!first || is) asks.mute(is);
        }
    }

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
            call.requestCallEndpointChange(e, Calls.MAIN::post, new OutcomeReceiver<>() {
                @Override public void onResult(Void v) { }

                // It stays where it is, and Android says where that is.
                @Override public void onError(CallEndpointException x) { }
            });
        asks.moved();
    }

    // -- what this phone does

    Route route() { return route; }

    boolean isOver() { return over; }

    void choose(int id) {
        if (route.choose(id)) go();
    }

    void video() {
        if (!video && call != null) call.setVideoState(VideoProfile.STATE_BIDIRECTIONAL);
        video = true;
        if (route.video()) go();
    }

    /** The two talk now. An ordinary call that is going on is put on hold, if that goes. */
    void active() {
        active = true;
        if (call != null && !over) call.setActive();
    }

    /** This call waits, or goes on. */
    void hold(boolean is) {
        if (held == is) return;
        held = is;
        if (call == null || over) return;
        if (is) call.setOnHold();
        else call.setActive();
    }

    /** After the button of a headset Android keeps the microphone off for everybody, also when it is turned on again on the screen. */
    void loose() {
        if (!Boolean.TRUE.equals(mute) || over) return;
        mute = false;
        on.getSystemService(android.media.AudioManager.class).setMicrophoneMute(false);
    }

    void end(String why, boolean caller) {
        if (over) return;
        over = true;
        DisconnectCause cause = new DisconnectCause(switch (why) {
            case "missed", "failed" -> caller ? DisconnectCause.REMOTE : DisconnectCause.MISSED;
            case "declined" -> caller ? DisconnectCause.REMOTE : DisconnectCause.REJECTED;
            case "busy" -> DisconnectCause.REMOTE;
            default -> DisconnectCause.LOCAL;
        });
        if (waits == this) waits = null;
        if (call == null) return;
        call.setDisconnected(cause);
        call.destroy();
    }
}
