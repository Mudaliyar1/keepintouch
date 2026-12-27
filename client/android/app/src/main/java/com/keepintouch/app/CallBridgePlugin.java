package com.keepintouch.app;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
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
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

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

    private volatile String desiredRoute = "earpiece";
    private volatile boolean callAudioActive = false;
    private final Handler audioHandler = new Handler(Looper.getMainLooper());
    private Object commDeviceListener = null;
    private Object audioDeviceCallback = null;
    private Object voiceFocusRequest = null;
    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {};
    private final Runnable enforceAudioRunnable = () -> {
        if (callAudioActive) {
            setAudioRouteInternal(desiredRoute, AudioManager.MODE_IN_COMMUNICATION);
        }
    };

    @PluginMethod
    public void startCall(PluginCall call) {
        String peerName = call.getString("peerName", "Your contact");
        String callType = call.getString("callType", "voice");
        String status = call.getString("status", "answered");
        KitBackgroundService.dismissIncomingCall(getContext());
        CallService.startCallService(getContext(), peerName, callType, status);
        if (!callAudioActive) {
            desiredRoute = "video".equals(callType) ? "speaker" : "earpiece";
        }
        callAudioActive = true;
        requestVoiceCallFocus();
        setVolumeStreamVoiceCall(true);
        registerCommDeviceListener();
        registerAudioDeviceCallback();
        setAudioRouteInternal(desiredRoute, AudioManager.MODE_IN_COMMUNICATION);
        scheduleAudioEnforce();
        call.resolve(new JSObject().put("active", true));
    }

    @PluginMethod
    public void stopCall(PluginCall call) {
        callAudioActive = false;
        desiredRoute = "earpiece";
        audioHandler.removeCallbacksAndMessages(null);
        unregisterCommDeviceListener();
        unregisterAudioDeviceCallback();
        abandonVoiceCallFocus();
        setVolumeStreamVoiceCall(false);
        CallService.stopCallService(getContext());
        setAudioRouteInternal("earpiece", AudioManager.MODE_NORMAL);
        call.resolve(new JSObject().put("active", false));
    }

    @PluginMethod
    public void dismissIncomingCall(PluginCall call) {
        KitBackgroundService.dismissIncomingCall(getContext());
        call.resolve(new JSObject().put("dismissed", true));
    }

    @PluginMethod
    public void consumePendingCallAction(PluginCall call) {
        JSONObject pending = KitAuthStore.consumePendingCallAction(getContext());
        JSObject ret = new JSObject();
        if (pending != null) {
            ret.put("action", pending.optString("action", ""));
            ret.put("callId", pending.optString("callId", ""));
            ret.put("link", pending.optString("link", ""));
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getAudioRoutes(PluginCall call) {
        call.resolve(buildAudioRoutesSnapshot());
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        boolean speaker = Boolean.TRUE.equals(call.getBoolean("speaker", false));
        String route = call.getString("route", speaker ? "speaker" : "earpiece");
        desiredRoute = route;
        callAudioActive = true;
        requestVoiceCallFocus();
        setVolumeStreamVoiceCall(true);
        registerCommDeviceListener();
        registerAudioDeviceCallback();
        setAudioRouteInternal(route, AudioManager.MODE_IN_COMMUNICATION);
        scheduleAudioEnforce();
        call.resolve(new JSObject().put("speaker", "speaker".equals(route)).put("route", route));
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
    public void saveAuth(PluginCall call) {
        String accessToken = call.getString("accessToken", "");
        String refreshToken = call.getString("refreshToken", "");
        String userJson = call.getString("userJson", "");
        String serverOrigin = call.getString("serverOrigin", "");
        KitAuthStore.saveAuth(getContext(), accessToken, refreshToken, userJson, serverOrigin);
        if (KitAuthStore.hasSession(getContext()) && KitAuthStore.isNotificationsEnabled(getContext())) {
            KitBackgroundService.ensureRunning(getContext());
        }
        call.resolve(new JSObject().put("saved", true));
    }

    @PluginMethod
    public void loadAuth(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("accessToken", KitAuthStore.getAccessToken(getContext()));
        ret.put("refreshToken", KitAuthStore.getRefreshToken(getContext()));
        ret.put("userJson", KitAuthStore.getUserJson(getContext()));
        ret.put("serverOrigin", KitAuthStore.getOrigin(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void clearAuth(PluginCall call) {
        KitAuthStore.clearAuth(getContext());
        KitBackgroundService.stop(getContext());
        call.resolve(new JSObject().put("cleared", true));
    }

    @PluginMethod
    public void setNotificationsEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        KitAuthStore.setNotificationsEnabled(getContext(), enabled);
        if (enabled && KitAuthStore.hasSession(getContext())) {
            KitBackgroundService.ensureRunning(getContext());
        } else {
            KitBackgroundService.stop(getContext());
        }
        call.resolve(new JSObject().put("enabled", enabled));
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        long versionCode = 1L;
        String versionName = "1.0";
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(
                getContext().getPackageName(),
                0
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                versionCode = info.getLongVersionCode();
            } else {
                versionCode = info.versionCode;
            }
            if (info.versionName != null) versionName = info.versionName;
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("versionCode", versionCode);
        ret.put("versionName", versionName);
        call.resolve(ret);
    }

    @PluginMethod
    public void setServerOrigin(PluginCall call) {
        String origin = call.getString("origin", "");
        KitAuthStore.setOrigin(getContext(), origin);
        if (KitAuthStore.hasSession(getContext()) && KitAuthStore.isNotificationsEnabled(getContext())) {
            KitBackgroundService.ensureRunning(getContext());
        }
        call.resolve(new JSObject().put("origin", KitAuthStore.getOrigin(getContext())));
    }

    @PluginMethod
    public void openUpdatePage(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String baseOrigin = KitAuthStore.getOrigin(getContext());
        String targetUrl = (rawUrl != null && (rawUrl.startsWith("https://") || rawUrl.startsWith("http://")))
            ? rawUrl
            : (!baseOrigin.isEmpty() ? (baseOrigin + "/api/public/apk") : "");
        if (targetUrl.isEmpty()) {
            call.resolve(new JSObject().put("opened", false));
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception e) {
            call.resolve(new JSObject().put("opened", false));
        }
    }

    @PluginMethod
    public void getNotificationStatus(PluginCall call) {
        call.resolve(buildNotificationStatus());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        KitAuthStore.setNotificationsEnabled(getContext(), true);
        if (isNotificationsGranted()) {
            KitBackgroundService.ensureRunning(getContext());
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
        if (status.optBoolean("granted", false)) {
            KitAuthStore.setNotificationsEnabled(getContext(), true);
            KitBackgroundService.ensureRunning(getContext());
        } else {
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
        if (!isNotificationsGranted() || !KitAuthStore.isNotificationsEnabled(getContext())) {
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
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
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
            .put("enabled", granted && KitAuthStore.isNotificationsEnabled(getContext()))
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

    private void setVolumeStreamVoiceCall(boolean active) {
        Activity activity = getActivity();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            try {
                activity.setVolumeControlStream(
                    active
                        ? AudioManager.STREAM_VOICE_CALL
                        : AudioManager.USE_DEFAULT_STREAM_TYPE
                );
            } catch (Exception ignored) {}
        });
    }

    private void registerCommDeviceListener() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || commDeviceListener != null) return;
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            AudioManager.OnCommunicationDeviceChangedListener listener = device -> {
                if (!callAudioActive || device == null) return;
                int type = device.getType();
                if (!"speaker".equals(desiredRoute) && type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                    audioHandler.removeCallbacks(enforceAudioRunnable);
                    audioHandler.postDelayed(enforceAudioRunnable, 60);
                }
            };
            am.addOnCommunicationDeviceChangedListener(
                ContextCompat.getMainExecutor(getContext()),
                listener
            );
            commDeviceListener = listener;
        } catch (Exception ignored) {}
    }

    private void unregisterCommDeviceListener() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || commDeviceListener == null) return;
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                am.removeOnCommunicationDeviceChangedListener(
                    (AudioManager.OnCommunicationDeviceChangedListener) commDeviceListener
                );
            }
        } catch (Exception ignored) {
        } finally {
            commDeviceListener = null;
        }
    }

    private void scheduleAudioEnforce() {
        audioHandler.removeCallbacksAndMessages(null);
        audioHandler.postDelayed(enforceAudioRunnable, 200);
        audioHandler.postDelayed(enforceAudioRunnable, 650);
        audioHandler.postDelayed(enforceAudioRunnable, 1400);
        audioHandler.postDelayed(enforceAudioRunnable, 2500);
    }

    private void requestVoiceCallFocus() {
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (voiceFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                    voiceFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setAcceptsDelayedFocusGain(true)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
                }
                am.requestAudioFocus((AudioFocusRequest) voiceFocusRequest);
            } else {
                am.requestAudioFocus(
                    focusChangeListener,
                    AudioManager.STREAM_VOICE_CALL,
                    AudioManager.AUDIOFOCUS_GAIN
                );
            }
        } catch (Exception ignored) {}
    }

    private void abandonVoiceCallFocus() {
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && voiceFocusRequest != null) {
                am.abandonAudioFocusRequest((AudioFocusRequest) voiceFocusRequest);
            } else {
                am.abandonAudioFocus(focusChangeListener);
            }
        } catch (Exception ignored) {
        } finally {
            voiceFocusRequest = null;
        }
    }

    private void setAudioRouteInternal(String route, int mode) {
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (am.getMode() != mode) {
                am.setMode(mode);
            }
            if (mode == AudioManager.MODE_NORMAL) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    am.clearCommunicationDevice();
                } else {
                    am.setBluetoothScoOn(false);
                    am.stopBluetoothSco();
                    am.setSpeakerphoneOn(false);
                }
                return;
            }

            boolean wantsSpeaker = "speaker".equals(route);
            boolean wantsEarpiece = "earpiece".equals(route);
            boolean wantsHeadphones = "headphones".equals(route);
            boolean wantsBt = !wantsSpeaker && !wantsEarpiece && !wantsHeadphones;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // On Android 12+, never mix setSpeakerphoneOn() with setCommunicationDevice(),
                // because setSpeakerphoneOn(false) cancels the selected communication device.
                List<AudioDeviceInfo> devices = am.getAvailableCommunicationDevices();
                AudioDeviceInfo chosen = null;
                if (wantsSpeaker) {
                    chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
                } else if (wantsHeadphones) {
                    chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_WIRED_HEADSET);
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_WIRED_HEADPHONES);
                    if (chosen == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_USB_HEADSET);
                    }
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE);
                } else if (wantsBt) {
                    chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_BLE_HEADSET);
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_BLUETOOTH_SCO);
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_WIRED_HEADSET);
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_WIRED_HEADPHONES);
                } else {
                    chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE);
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_WIRED_HEADSET);
                    if (chosen == null) chosen = findDeviceByType(devices, AudioDeviceInfo.TYPE_WIRED_HEADPHONES);
                }
                if (chosen != null) {
                    am.setCommunicationDevice(chosen);
                } else {
                    am.clearCommunicationDevice();
                }
            } else {
                if (wantsBt) {
                    am.setSpeakerphoneOn(false);
                    am.startBluetoothSco();
                    am.setBluetoothScoOn(true);
                } else {
                    am.setBluetoothScoOn(false);
                    am.stopBluetoothSco();
                    am.setSpeakerphoneOn(wantsSpeaker);
                }
            }
        } catch (Exception ignored) {}
    }

    private JSObject buildAudioRoutesSnapshot() {
        JSObject ret = new JSObject();
        boolean headphones = false;
        String headphonesName = "";
        boolean bluetooth = false;
        String bluetoothName = "";
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                AudioDeviceInfo[] outputs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
                if (outputs != null) {
                    for (AudioDeviceInfo d : outputs) {
                        int type = d.getType();
                        CharSequence pName = d.getProductName();
                        String label = pName != null ? pName.toString().trim() : "";
                        if (
                            type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                            type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && type == AudioDeviceInfo.TYPE_USB_HEADSET)
                        ) {
                            headphones = true;
                            if (headphonesName.isEmpty() && !label.isEmpty()) {
                                headphonesName = label;
                            }
                        } else if (
                            type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                            type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                                (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER))
                        ) {
                            bluetooth = true;
                            if (bluetoothName.isEmpty() && !label.isEmpty()) {
                                bluetoothName = label;
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
        ret.put("headphones", headphones);
        ret.put("headphonesName", headphonesName.isEmpty() ? "Headphones" : headphonesName);
        ret.put("bluetooth", bluetooth);
        ret.put("bluetoothName", bluetoothName.isEmpty() ? "Bluetooth" : bluetoothName);
        return ret;
    }

    private void registerAudioDeviceCallback() {
        if (audioDeviceCallback != null) return;
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            AudioDeviceCallback cb = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                    notifyListeners("audioDevicesChanged", buildAudioRoutesSnapshot());
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                    notifyListeners("audioDevicesChanged", buildAudioRoutesSnapshot());
                }
            };
            am.registerAudioDeviceCallback(cb, audioHandler);
            audioDeviceCallback = cb;
        } catch (Exception ignored) {}
    }

    private void unregisterAudioDeviceCallback() {
        if (audioDeviceCallback == null) return;
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                am.unregisterAudioDeviceCallback((AudioDeviceCallback) audioDeviceCallback);
            }
        } catch (Exception ignored) {
        } finally {
            audioDeviceCallback = null;
        }
    }

    private AudioDeviceInfo findDeviceByType(List<AudioDeviceInfo> devices, int targetType) {
        if (devices == null) return null;
        for (AudioDeviceInfo d : devices) {
            if (d.getType() == targetType) return d;
        }
        return null;
    }

    @Override
    protected void handleOnDestroy() {
        audioHandler.removeCallbacksAndMessages(null);
        unregisterCommDeviceListener();
        unregisterAudioDeviceCallback();
        if (!CallService.isCallActive()) {
            callAudioActive = false;
            desiredRoute = "earpiece";
            abandonVoiceCallFocus();
            setAudioRouteInternal("earpiece", AudioManager.MODE_NORMAL);
        }
        super.handleOnDestroy();
    }
}
