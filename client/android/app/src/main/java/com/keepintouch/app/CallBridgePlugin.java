package com.keepintouch.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import android.provider.Settings;
import android.util.Rational;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(
    name = "CallBridge",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        )
    }
)
public class CallBridgePlugin extends Plugin {

    private static final String MSG_CHANNEL_ID = "kit_messages";
    private static final AtomicInteger NOTIF_SEQ = new AtomicInteger(5000);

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

    @PluginMethod
    public void getNotificationStatus(PluginCall call) {
        call.resolve(buildNotificationStatus());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (isNotificationsGranted()) {
            call.resolve(buildNotificationStatus());
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PermissionState state = getPermissionState("notifications");
            if (state != PermissionState.DENIED) {
                requestPermissionForAlias("notifications", call, "notificationsCallback");
                return;
            }
        }
        JSObject status = buildNotificationStatus();
        status.put("blocked", true);
        call.resolve(status);
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject status = buildNotificationStatus();
        if (!status.optBoolean("granted", false)) {
            PermissionState state = getPermissionState("notifications");
            status.put("blocked", state == PermissionState.DENIED);
        }
        call.resolve(status);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception e) {
            call.resolve(new JSObject().put("opened", false));
        }
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        if (!isNotificationsGranted()) {
            call.resolve(new JSObject().put("shown", false));
            return;
        }
        String title = call.getString("title", "Keep in Touch");
        String body = call.getString("body", "");
        String tag = call.getString("tag", "");
        String link = call.getString("link", "/app/chats");
        try {
            ensureMessageChannel();
            Intent tapIntent = new Intent(getContext(), MainActivity.class);
            tapIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (link != null && !link.isEmpty()) {
                tapIntent.putExtra(MainActivity.EXTRA_KIT_LINK, link);
            }
            int id = (tag != null && !tag.isEmpty()) ? tag.hashCode() : NOTIF_SEQ.incrementAndGet();
            PendingIntent pendingIntent = PendingIntent.getActivity(
                getContext(),
                id,
                tapIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), MSG_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setContentIntent(pendingIntent);
            NotificationManagerCompat.from(getContext()).notify(id, builder.build());
            call.resolve(new JSObject().put("shown", true));
        } catch (Exception e) {
            call.resolve(new JSObject().put("shown", false));
        }
    }

    private boolean isNotificationsGranted() {
        boolean runtimeGranted =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        return runtimeGranted && NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    private JSObject buildNotificationStatus() {
        boolean granted = isNotificationsGranted();
        boolean systemEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        PermissionState state = getPermissionState("notifications");
        return new JSObject()
            .put("supported", true)
            .put("granted", granted)
            .put("systemEnabled", systemEnabled)
            .put("blocked", !granted && (!systemEnabled || state == PermissionState.DENIED))
            .put("state", state != null ? state.toString() : (granted ? "granted" : "prompt"));
    }

    private void ensureMessageChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.getNotificationChannel(MSG_CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                MSG_CHANNEL_ID,
                "Messages & alerts",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Incoming messages and activity alerts");
            channel.enableVibration(true);
            nm.createNotificationChannel(channel);
        }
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
