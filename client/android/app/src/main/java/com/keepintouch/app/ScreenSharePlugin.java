package com.keepintouch.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ScreenShare")
public class ScreenSharePlugin extends Plugin {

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
            public void onStopped() {
                notifyListeners("screenStopped", new JSObject());
            }
        };

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void start(PluginCall call) {
        MediaProjectionManager manager =
            (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("Screen capture is unavailable on this device", "UNSUPPORTED");
            return;
        }
        startActivityForResult(call, manager.createScreenCaptureIntent(), "handleCaptureResult");
    }

    @ActivityCallback
    private void handleCaptureResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Screen sharing permission cancelled", "CANCELLED");
            return;
        }
        ScreenShareService.setPendingProjection(
            result.getResultCode(),
            result.getData(),
            frameListener
        );
        Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
        ContextCompat.startForegroundService(getContext(), serviceIntent);

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        ScreenShareService.setListener(null);
        ScreenShareService.stopCapture(getContext());
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        ScreenShareService.setListener(null);
        ScreenShareService.stopCapture(getContext());
        super.handleOnDestroy();
    }
}
