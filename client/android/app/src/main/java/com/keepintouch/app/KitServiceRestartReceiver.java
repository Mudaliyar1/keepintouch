package com.keepintouch.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class KitServiceRestartReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        KitBackgroundService.ensureRunning(context);
    }
}
