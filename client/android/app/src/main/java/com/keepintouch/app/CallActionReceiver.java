package com.keepintouch.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONObject;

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

        if (ACTION_ANSWER.equals(action) && callId != null && !callId.isEmpty()) {
            KitAuthStore.setPendingCallAction(context, "answer", callId, link);
            Intent open = new Intent(context, MainActivity.class);
            open.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            if (link != null && !link.isEmpty()) open.putExtra(MainActivity.EXTRA_KIT_LINK, link);
            open.putExtra(MainActivity.EXTRA_CALL_ACTION, "answer");
            open.putExtra(MainActivity.EXTRA_CALL_ID, callId);
            context.startActivity(open);
            return;
        }

        if (ACTION_DECLINE.equals(action) && callId != null && !callId.isEmpty()) {
            KitAuthStore.setPendingCallAction(context, "decline", callId, link);
            PendingResult pending = goAsync();
            new Thread(() -> {
                try {
                    KitAuthStore.postWithAuth(
                        context,
                        "/api/calls/" + callId + "/reject",
                        new JSONObject()
                    );
                } finally {
                    pending.finish();
                }
            }).start();
        }
    }
}
