package com.keepintouch.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public class CallActionReceiver extends BroadcastReceiver {

    public static final String ACTION_ANSWER = "com.keepintouch.app.ACTION_ANSWER_CALL";
    public static final String ACTION_DECLINE = "com.keepintouch.app.ACTION_DECLINE_CALL";
    public static final String EXTRA_CALL_ID = "callId";
    public static final String EXTRA_LINK = "link";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String callId = intent.getStringExtra(EXTRA_CALL_ID);
        String link = intent.getStringExtra(EXTRA_LINK);

        KitBackgroundService.dismissIncomingCall(context);

        if (ACTION_ANSWER.equals(action)) {
            Intent open = new Intent(context, MainActivity.class);
            open.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            if (link != null && !link.isEmpty()) {
                open.putExtra(MainActivity.EXTRA_KIT_LINK, link);
            }
            if (callId != null && !callId.isEmpty()) {
                open.putExtra(MainActivity.EXTRA_CALL_ACTION, "answer");
                open.putExtra(MainActivity.EXTRA_CALL_ID, callId);
            }
            context.startActivity(open);
            return;
        }

        if (ACTION_DECLINE.equals(action) && callId != null && !callId.isEmpty()) {
            PendingResult pending = goAsync();
            new Thread(() -> {
                try {
                    postReject(context, callId, false);
                } finally {
                    pending.finish();
                }
            }).start();
        }
    }

    private void postReject(Context ctx, String callId, boolean retried) {
        String token = KitAuthStore.getAccessToken(ctx);
        if ((token == null || token.isEmpty()) && !retried) {
            if (KitAuthStore.refreshTokenBlocking(ctx) == 200) {
                token = KitAuthStore.getAccessToken(ctx);
            }
        }
        if (token == null || token.isEmpty()) return;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(KitAuthStore.getOrigin(ctx) + "/api/calls/" + callId + "/reject");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = conn.getOutputStream()) {
                os.write("{}".getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            if ((code == 401 || code == 403) && !retried) {
                conn.disconnect();
                conn = null;
                if (KitAuthStore.refreshTokenBlocking(ctx) == 200) {
                    postReject(ctx, callId, true);
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
