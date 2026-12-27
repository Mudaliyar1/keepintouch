package com.keepintouch.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String act = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(act) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(act) ||
            "android.intent.action.QUICKBOOT_POWERON".equals(act) ||
            "com.keepintouch.app.RESTART_BG".equals(act)
        ) {
            KitBackgroundService.ensureRunning(context);
        }
    }
}
