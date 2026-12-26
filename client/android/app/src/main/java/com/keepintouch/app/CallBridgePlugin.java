package com.keepintouch.app;

import android.app.PictureInPictureParams;
import android.content.Context;
import android.media.AudioManager;
import android.os.Build;
import android.util.Rational;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CallBridge")
public class CallBridgePlugin extends Plugin {

    @PluginMethod
    public void startCall(PluginCall call) {
        String peerName = call.getString("peerName", "Your contact");
        String callType = call.getString("callType", "voice");
        String status = call.getString("status", "answered");
        CallService.startCallService(getContext(), peerName, callType, status);
        call.resolve(new JSObject().put("active", true));
    }

    @PluginMethod
    public void stopCall(PluginCall call) {
        CallService.stopCallService(getContext());
        setAudioSpeaker(false, AudioManager.MODE_NORMAL);
        call.resolve(new JSObject().put("active", false));
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        boolean speaker = Boolean.TRUE.equals(call.getBoolean("speaker", false));
        setAudioSpeaker(speaker, AudioManager.MODE_IN_COMMUNICATION);
        call.resolve(new JSObject().put("speaker", speaker));
    }

    @PluginMethod
    public void enterPip(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                try {
                    PictureInPictureParams params = new PictureInPictureParams.Builder()
                        .setAspectRatio(new Rational(9, 16))
                        .build();
                    getActivity().enterPictureInPictureMode(params);
                    call.resolve(new JSObject().put("entered", true));
                } catch (Exception e) {
                    call.resolve(new JSObject().put("entered", false));
                }
            });
            return;
        }
        call.resolve(new JSObject().put("entered", false));
    }

    private void setAudioSpeaker(boolean speaker, int mode) {
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            am.setMode(mode);
            am.setSpeakerphoneOn(speaker);
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        CallService.stopCallService(getContext());
        setAudioSpeaker(false, AudioManager.MODE_NORMAL);
        super.handleOnDestroy();
    }
}
