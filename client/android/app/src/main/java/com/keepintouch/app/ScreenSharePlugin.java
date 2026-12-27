package com.keepintouch.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import android.media.projection.MediaProjectionManager;

@CapacitorPlugin(name = "ScreenShare")
public class ScreenSharePlugin extends Plugin {

    public static volatile boolean requestingScreenCapture = false;

    private boolean pendingShareAudio = false;

    private final ScreenShareService.FrameListener frameListener =
        new ScreenShareService.FrameListener() {
            @Override
            public void onFrame(String dataUrl, int width, int height) {
                JSObject payload = new JSObject();
                payload.put("dataUrl", dataUrl);
                payload.put("width", width);
                payload.put("height", height);
                notifyListeners("screenFrame", payload);
            }

            @Override
            public void onAudio(String pcm16Base64, int sampleRate) {
                JSObject payload = new JSObject();
                payload.put("pcm16", pcm16Base64);
                payload.put("sampleRate", sampleRate);
                notifyListeners("screenAudio", payload);
            }

            @Override
            public void onError(String message) {
                JSObject payload = new JSObject();
                payload.put("message", message != null ? message : "Screen share error");
                notifyListeners("screenError", payload);
            }

            @Override
            public void onStopped() {
                notifyListeners("screenStopped", new JSObject());
            }
        };

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("audioSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        call.resolve(ret);
    }

    @PluginMethod
    public void start(PluginCall call) {
        pendingShareAudio = Boolean.TRUE.equals(call.getBoolean("shareAudio", false));
        MediaProjectionManager manager =
            (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("Screen capture is unavailable on this device", "UNSUPPORTED");
            return;
        }
        requestingScreenCapture = true;
        startActivityForResult(call, manager.createScreenCaptureIntent(), "handleCaptureResult");
    }

    @ActivityCallback
    private void handleCaptureResult(PluginCall call, ActivityResult result) {
        requestingScreenCapture = false;
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Screen sharing permission cancelled", "CANCELLED");
            return;
        }
        ScreenShareService.setPendingProjection(
            result.getResultCode(),
            result.getData(),
            pendingShareAudio,
            frameListener
        );
        try {
            Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
            ContextCompat.startForegroundService(getContext(), serviceIntent);
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("shareAudio", pendingShareAudio && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
            call.resolve(ret);
        } catch (Throwable e) {
            ScreenShareService.setListener(null);
            call.reject("Could not start screen sharing service", "SERVICE_ERROR");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        ScreenShareService.stopSync(getContext());
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        ScreenShareService.stopSync(getContext());
        super.handleOnDestroy();
    }
}
