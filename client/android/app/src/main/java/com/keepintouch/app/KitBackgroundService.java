package com.keepintouch.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

public class KitBackgroundService extends Service {

    private static final String SYNC_CHANNEL_ID = "kit_bg_sync";
    private static final String MSG_CHANNEL_ID = "kit_messages";
    private static final String CALL_CHANNEL_ID = "kit_incoming_call";
    private static final int SYNC_NOTIF_ID = 4110;
    public static final int INCOMING_CALL_NOTIF_ID = 4111;
    private static final AtomicInteger MSG_SEQ = new AtomicInteger(5200);

    private static volatile boolean running = false;
    private static volatile Ringtone activeRingtone = null;
    private static volatile Vibrator activeVibrator = null;
    private static volatile String ringingCallId = "";

    private volatile boolean stopped = false;
    private Thread workerThread;
    private volatile HttpURLConnection activeConn;
    private ConnectivityManager.NetworkCallback networkCallback;

    public static void ensureRunning(Context ctx) {
        if (ctx == null) return;
        if (!KitAuthStore.hasSession(ctx) || !KitAuthStore.isNotificationsEnabled(ctx)) {
            stop(ctx);
            return;
        }
        try {
            Intent intent = new Intent(ctx.getApplicationContext(), KitBackgroundService.class);
            ContextCompat.startForegroundService(ctx.getApplicationContext(), intent);
        } catch (Throwable ignored) {}
    }

    public static void stop(Context ctx) {
        if (ctx == null) return;
        dismissIncomingCall(ctx);
        try {
            ctx.getApplicationContext().stopService(
                new Intent(ctx.getApplicationContext(), KitBackgroundService.class)
            );
        } catch (Throwable ignored) {}
    }

    public static synchronized void dismissIncomingCall(Context ctx) {
        ringingCallId = "";
        try {
            if (activeRingtone != null) {
                activeRingtone.stop();
                activeRingtone = null;
            }
        } catch (Throwable ignored) {}
        try {
            if (activeVibrator != null) {
                activeVibrator.cancel();
                activeVibrator = null;
            }
        } catch (Throwable ignored) {}
        if (ctx != null) {
            try {
                NotificationManagerCompat.from(ctx.getApplicationContext()).cancel(INCOMING_CALL_NOTIF_ID);
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!KitAuthStore.hasSession(this) || !KitAuthStore.isNotificationsEnabled(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        ensureChannels();
        registerNetworkWatcher();

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tapIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification persistent = new NotificationCompat.Builder(this, SYNC_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("Keep in Touch")
            .setContentText("Connected for messages and calls")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setContentIntent(tapIntent)
            .build();

        try {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
                : 0;
            ServiceCompat.startForeground(this, SYNC_NOTIF_ID, persistent, type);
        } catch (Throwable e) {
            try {
                ServiceCompat.startForeground(this, SYNC_NOTIF_ID, persistent, 0);
            } catch (Throwable ignored) {}
        }

        if (!running) {
            running = true;
            stopped = false;
            workerThread = new Thread(this::streamLoop, "KitSseLoop");
            workerThread.setDaemon(true);
            workerThread.start();
        }
        return START_STICKY;
    }

    private void registerNetworkWatcher() {
        if (networkCallback != null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    Thread t = workerThread;
                    if (t != null && activeConn == null) {
                        t.interrupt();
                    }
                }
            };
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (Throwable ignored) {}
    }

    private void streamLoop() {
        int backoffMs = 1500;
        while (!stopped && KitAuthStore.hasSession(this) && KitAuthStore.isNotificationsEnabled(this)) {
            try {
                String token = KitAuthStore.getAccessToken(this);
                if (token == null || token.isEmpty()) {
                    int refreshed = KitAuthStore.refreshTokenBlocking(this);
                    if (refreshed == 401 || refreshed == 403) {
                        KitAuthStore.clearAuth(this);
                        break;
                    }
                    token = KitAuthStore.getAccessToken(this);
                }
                if (token == null || token.isEmpty()) {
                    try {
                        Thread.sleep(backoffMs);
                    } catch (InterruptedException ie) {
                        if (stopped) break;
                    }
                    backoffMs = Math.min(25000, backoffMs * 2);
                    continue;
                }

                String origin = KitAuthStore.resolveOriginBlocking(this);
                if (origin == null || origin.isEmpty()) {
                    try {
                        Thread.sleep(backoffMs);
                    } catch (InterruptedException ie) {
                        if (stopped) break;
                    }
                    continue;
                }
                URL url = new URL(origin + "/api/users/stream");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                activeConn = conn;
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(65000);
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("Accept", "text/event-stream");

                int code = conn.getResponseCode();
                if (code == 401 || code == 403) {
                    conn.disconnect();
                    activeConn = null;
                    int refreshed = KitAuthStore.refreshTokenBlocking(this);
                    if (refreshed == 401 || refreshed == 403) {
                        KitAuthStore.clearAuth(this);
                        break;
                    }
                    continue;
                }
                if (code != 200) {
                    conn.disconnect();
                    activeConn = null;
                    try {
                        Thread.sleep(backoffMs);
                    } catch (InterruptedException ie) {
                        if (stopped) break;
                    }
                    backoffMs = Math.min(25000, backoffMs * 2);
                    continue;
                }

                backoffMs = 1500;
                try (
                    BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    )
                ) {
                    String currentEvent = "message";
                    StringBuilder dataBuf = new StringBuilder();
                    String line;
                    while (!stopped && (line = reader.readLine()) != null) {
                        if (line.isEmpty()) {
                            if (dataBuf.length() > 0) {
                                handleSseEvent(currentEvent, dataBuf.toString());
                                dataBuf.setLength(0);
                            }
                            currentEvent = "message";
                        } else if (line.startsWith("event:")) {
                            currentEvent = line.substring(6).trim();
                        } else if (line.startsWith("data:")) {
                            if (dataBuf.length() > 0) dataBuf.append('\n');
                            dataBuf.append(line.substring(5).trim());
                        }
                    }
                } finally {
                    conn.disconnect();
                    activeConn = null;
                }
            } catch (Throwable ignored) {
                try {
                    Thread.sleep(backoffMs);
                } catch (InterruptedException ie) {
                    if (stopped) break;
                }
                backoffMs = Math.min(25000, backoffMs * 2);
            }
        }
        running = false;
        stopSelf();
    }

    private void handleSseEvent(String eventName, String rawJson) {
        try {
            JSONObject data = rawJson.startsWith("{") ? new JSONObject(rawJson) : null;
            if ("session:revoked".equals(eventName)) {
                KitAuthStore.clearAuth(this);
                dismissIncomingCall(this);
                stopped = true;
                stopSelf();
                return;
            }
            if (
                "call:end".equals(eventName) ||
                "call:accepted".equals(eventName) ||
                "call:other-device".equals(eventName)
            ) {
                String endedId = data != null ? data.optString("_id", data.optString("id", "")) : "";
                if (endedId.isEmpty() || endedId.equals(ringingCallId)) {
                    dismissIncomingCall(this);
                }
                return;
            }
            if ("call:incoming".equals(eventName) && data != null) {
                if (MainActivity.isAppForeground()) return;
                if (CallService.isCallActive()) return;
                showIncomingCallNotification(data);
                return;
            }
            if ("notification".equals(eventName) && data != null) {
                String kind = data.optString("kind", "");
                String link = data.optString("link", "/app/chats");
                if ("personal".equals(kind) || "group".equals(kind)) {
                    String convoId = extractChatId(link);
                    if (!convoId.isEmpty()) {
                        new Thread(() -> {
                            try {
                                JSONObject ack = new JSONObject();
                                ack.put("conversationId", convoId);
                                KitAuthStore.postWithAuth(this, "/api/users/delivered", ack);
                            } catch (Throwable ignored) {}
                        }, "KitAckDelivered").start();
                    }
                }
                if (MainActivity.isAppForeground()) return;
                if ("calls".equals(kind)) {
                    String title = data.optString("title", "");
                    if (title.toLowerCase().contains("missed")) {
                        dismissIncomingCall(this);
                        showMessageNotification(
                            title,
                            data.optString("body", "Missed call"),
                            data.optString("link", "/app/calls"),
                            "kit-missed-call"
                        );
                    }
                    return;
                }
                showMessageNotification(
                    data.optString("title", "Keep in Touch"),
                    data.optString("body", "New message"),
                    link,
                    link
                );
            }
        } catch (Throwable ignored) {}
    }

    private String extractChatId(String link) {
        if (link == null) return "";
        String prefix = "/app/chats/";
        int idx = link.indexOf(prefix);
        if (idx < 0) return "";
        String rest = link.substring(idx + prefix.length());
        int end = rest.indexOf('?');
        if (end >= 0) rest = rest.substring(0, end);
        int slash = rest.indexOf('/');
        if (slash >= 0) rest = rest.substring(0, slash);
        return rest.trim();
    }

    private boolean canPostNotifications() {
        boolean permOk =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        return permOk && NotificationManagerCompat.from(this).areNotificationsEnabled();
    }

    private void showMessageNotification(String title, String body, String link, String tag) {
        if (!canPostNotifications()) return;
        ensureChannels();
        Intent tap = new Intent(this, MainActivity.class);
        tap.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (link != null && !link.isEmpty()) tap.putExtra(MainActivity.EXTRA_KIT_LINK, link);
        int id = (tag != null && !tag.isEmpty()) ? tag.hashCode() : MSG_SEQ.incrementAndGet();
        PendingIntent pi = PendingIntent.getActivity(
            this,
            id,
            tap,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification n = new NotificationCompat.Builder(this, MSG_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Keep in Touch")
            .setContentText(body != null ? body : "")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(pi)
            .build();
        NotificationManagerCompat.from(this).notify(id, n);
    }

    private void showIncomingCallNotification(JSONObject call) {
        if (!canPostNotifications()) return;
        ensureChannels();
        String callId = call.optString("_id", call.optString("id", ""));
        if (callId.isEmpty()) return;
        ringingCallId = callId;
        String callType = call.optString("type", "voice");
        boolean isVideo = "video".equals(callType);
        JSONObject peer = call.optJSONObject("peer");
        String callerName = peer != null ? peer.optString("name", "") : "";
        if (callerName.isEmpty()) {
            callerName = call.optString("conversationName", "Your contact");
        }
        String convoId = call.optString("conversation", "");
        String link = convoId.isEmpty() ? "/app/calls" : "/app/chats/" + convoId;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openIntent.putExtra(MainActivity.EXTRA_KIT_LINK, link);
        PendingIntent fullScreenPi = PendingIntent.getActivity(
            this,
            4111,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        // Answer action uses direct Activity PendingIntent (required on Android 12+ to avoid trampoline block)
        Intent answerIntent = new Intent(this, MainActivity.class);
        answerIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        answerIntent.putExtra(MainActivity.EXTRA_KIT_LINK, link);
        answerIntent.putExtra(MainActivity.EXTRA_CALL_ACTION, "answer");
        answerIntent.putExtra(MainActivity.EXTRA_CALL_ID, callId);
        PendingIntent answerPi = PendingIntent.getActivity(
            this,
            4112,
            answerIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent declineIntent = new Intent(this, CallActionReceiver.class);
        declineIntent.setAction(CallActionReceiver.ACTION_DECLINE);
        declineIntent.putExtra(CallActionReceiver.EXTRA_CALL_ID, callId);
        declineIntent.putExtra(CallActionReceiver.EXTRA_LINK, link);
        PendingIntent declinePi = PendingIntent.getBroadcast(
            this,
            4113,
            declineIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(this, CALL_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setContentTitle(callerName)
            .setContentText(isVideo ? "Incoming video call" : "Incoming voice call")
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(42000)
            .setFullScreenIntent(fullScreenPi, true)
            .setContentIntent(fullScreenPi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", declinePi)
            .addAction(android.R.drawable.sym_action_call, "Answer", answerPi)
            .build();

        NotificationManagerCompat.from(this).notify(INCOMING_CALL_NOTIF_ID, notification);
        startRingingFeedback();
    }

    private synchronized void startRingingFeedback() {
        try {
            if (activeRingtone != null) activeRingtone.stop();
            Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (ringUri != null) {
                Ringtone r = RingtoneManager.getRingtone(getApplicationContext(), ringUri);
                if (r != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        r.setLooping(true);
                    }
                    r.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    );
                    r.play();
                    activeRingtone = r;
                }
            }
        } catch (Throwable ignored) {}
        try {
            Vibrator vib = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vib != null && vib.hasVibrator()) {
                long[] pattern = new long[] { 0, 700, 500, 700, 500 };
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vib.vibrate(pattern, 0);
                }
                activeVibrator = vib;
            }
        } catch (Throwable ignored) {}
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (nm.getNotificationChannel(SYNC_CHANNEL_ID) == null) {
            NotificationChannel sync = new NotificationChannel(
                SYNC_CHANNEL_ID,
                "Background connection",
                NotificationManager.IMPORTANCE_MIN
            );
            sync.setDescription("Keeps Keep in Touch ready for incoming calls and messages");
            sync.setShowBadge(false);
            nm.createNotificationChannel(sync);
        }

        if (nm.getNotificationChannel(MSG_CHANNEL_ID) == null) {
            NotificationChannel msg = new NotificationChannel(
                MSG_CHANNEL_ID,
                "Messages & alerts",
                NotificationManager.IMPORTANCE_HIGH
            );
            msg.setDescription("Incoming messages and chat alerts");
            msg.enableVibration(true);
            nm.createNotificationChannel(msg);
        }

        if (nm.getNotificationChannel(CALL_CHANNEL_ID) == null) {
            NotificationChannel call = new NotificationChannel(
                CALL_CHANNEL_ID,
                "Incoming calls",
                NotificationManager.IMPORTANCE_HIGH
            );
            call.setDescription("Incoming voice and video call rings");
            call.enableVibration(true);
            call.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(call);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (KitAuthStore.hasSession(this) && KitAuthStore.isNotificationsEnabled(this)) {
            try {
                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                Intent restart = new Intent(getApplicationContext(), BootReceiver.class);
                restart.setAction("com.keepintouch.app.RESTART_BG");
                PendingIntent pi = PendingIntent.getBroadcast(
                    getApplicationContext(),
                    4119,
                    restart,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                if (am != null) {
                    am.setAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        System.currentTimeMillis() + 3000L,
                        pi
                    );
                }
            } catch (Throwable ignored) {}
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        stopped = true;
        running = false;
        dismissIncomingCall(this);
        if (networkCallback != null) {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) cm.unregisterNetworkCallback(networkCallback);
            } catch (Throwable ignored) {}
            networkCallback = null;
        }
        if (activeConn != null) {
            try {
                activeConn.disconnect();
            } catch (Throwable ignored) {}
            activeConn = null;
        }
        if (workerThread != null) {
            workerThread.interrupt();
            workerThread = null;
        }
        super.onDestroy();
    }
}
