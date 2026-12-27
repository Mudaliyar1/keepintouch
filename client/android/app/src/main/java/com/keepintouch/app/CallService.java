package com.keepintouch.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

public class CallService extends Service {

    private static final String CHANNEL_ID = "kit_active_call";
    private static final int NOTIF_ID = 4109;
    private static final String EXTRA_PEER = "peerName";
    private static final String EXTRA_TYPE = "callType";
    private static final String EXTRA_STATUS = "status";

    private static volatile boolean callActive = false;
    private static volatile boolean videoCallActive = false;

    private PowerManager.WakeLock wakeLock;

    public static boolean isCallActive() {
        return callActive;
    }

    public static boolean isVideoCallActive() {
        return callActive && videoCallActive;
    }

    public static void startCallService(
        Context context,
        String peerName,
        String callType,
        String status
    ) {
        if (context == null) return;
        callActive = true;
        videoCallActive = "video".equals(callType) && "answered".equals(status);
        try {
            Intent intent = new Intent(context, CallService.class);
            intent.putExtra(EXTRA_PEER, peerName != null ? peerName : "Your contact");
            intent.putExtra(EXTRA_TYPE, callType != null ? callType : "voice");
            intent.putExtra(EXTRA_STATUS, status != null ? status : "answered");
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ignored) {}
    }

    public static void stopCallService(Context context) {
        callActive = false;
        videoCallActive = false;
        if (context == null) return;
        try {
            context.stopService(new Intent(context, CallService.class));
        } catch (Exception ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String peerName = intent != null ? intent.getStringExtra(EXTRA_PEER) : "Your contact";
        String callType = intent != null ? intent.getStringExtra(EXTRA_TYPE) : "voice";
        String status = intent != null ? intent.getStringExtra(EXTRA_STATUS) : "answered";

        ensureChannel();
        Intent tapIntent = new Intent(this, MainActivity.class);
        tapIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String subtitle =
            "ringing".equals(status)
                ? ("video".equals(callType) ? "Incoming/Ringing video call…" : "Ringing voice call…")
                : ("video".equals(callType) ? "Video call with " + peerName : "Voice call with " + peerName);

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setContentTitle("Keep in Touch")
            .setContentText(subtitle)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(contentIntent)
            .build();

        int serviceType = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            boolean hasMic =
                ContextCompat.checkSelfPermission(this, android.Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED;
            boolean hasCam =
                ContextCompat.checkSelfPermission(this, android.Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED;
            if (hasMic) serviceType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            if ("video".equals(callType) && hasCam) {
                serviceType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
            }
        }

        try {
            ServiceCompat.startForeground(this, NOTIF_ID, notification, serviceType);
        } catch (Exception e) {
            try {
                ServiceCompat.startForeground(this, NOTIF_ID, notification, 0);
            } catch (Exception ignored) {}
        }

        if (intent == null && !callActive) {
            stopSelf();
            return START_NOT_STICKY;
        }
        acquireWakeLock();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Keep ongoing call foreground service and audio/camera wake lock alive across task swipe
        if (callActive) {
            acquireWakeLock();
        } else {
            stopSelf();
        }
    }

    private void ensureChannel() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Ongoing calls",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps voice and video calls running in the background");
            nm.createNotificationChannel(channel);
        }
    }

    private void acquireWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) return;
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KeepInTouch:CallWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        callActive = false;
        videoCallActive = false;
        releaseWakeLock();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
