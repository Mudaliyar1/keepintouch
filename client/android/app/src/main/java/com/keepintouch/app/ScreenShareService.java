package com.keepintouch.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.WindowMetrics;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenShareService extends Service {

    public interface FrameListener {
        void onFrame(String dataUrl, int width, int height);
        void onStopped();
    }

    private static final String CHANNEL_ID = "kit_screen_share";
    private static final int NOTIF_ID = 4107;
    private static final String ACTION_STOP = "com.keepintouch.app.STOP_SCREEN_SHARE";

    private static volatile int pendingResultCode = Activity.RESULT_CANCELED;
    private static volatile Intent pendingData = null;
    private static volatile FrameListener listener = null;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private int captureW = 720;
    private int captureH = 1280;
    private long lastFrameMs = 0L;

    public static void setPendingProjection(int resultCode, Intent data, FrameListener frameListener) {
        pendingResultCode = resultCode;
        pendingData = data;
        listener = frameListener;
    }

    public static void setListener(FrameListener frameListener) {
        listener = frameListener;
    }

    public static void stopCapture(Context context) {
        if (context == null) return;
        try {
            Intent stopIntent = new Intent(context, ScreenShareService.class);
            stopIntent.setAction(ACTION_STOP);
            context.stopService(stopIntent);
        } catch (Exception ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            tearDown(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        ensureNotificationChannel();
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_share)
            .setContentTitle("Keep in Touch")
            .setContentText("Sharing your screen in a call")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();

        ServiceCompat.startForeground(
            this,
            NOTIF_ID,
            notification,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                : 0
        );

        int code = pendingResultCode;
        Intent data = pendingData;
        pendingResultCode = Activity.RESULT_CANCELED;
        pendingData = null;

        if (code == Activity.RESULT_OK && data != null) {
            startProjection(code, data);
        } else if (mediaProjection == null) {
            tearDown(true);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void ensureNotificationChannel() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Screen sharing",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Active while sharing your screen in a call");
            nm.createNotificationChannel(channel);
        }
    }

    private void startProjection(int resultCode, Intent data) {
        tearDown(false);

        MediaProjectionManager manager =
            (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            notifyStopped();
            stopSelf();
            return;
        }

        mediaProjection = manager.getMediaProjection(resultCode, data);
        if (mediaProjection == null) {
            notifyStopped();
            stopSelf();
            return;
        }

        captureThread = new HandlerThread("KitScreenCapture");
        captureThread.start();
        captureHandler = new Handler(captureThread.getLooper());

        int screenW = 720;
        int screenH = 1280;
        int densityDpi = getResources().getDisplayMetrics().densityDpi;

        WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (wm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowMetrics metrics = wm.getCurrentWindowMetrics();
                screenW = Math.max(1, metrics.getBounds().width());
                screenH = Math.max(1, metrics.getBounds().height());
            } else {
                DisplayMetrics dm = getResources().getDisplayMetrics();
                screenW = Math.max(1, dm.widthPixels);
                screenH = Math.max(1, dm.heightPixels);
            }
        }

        int maxDim = Math.max(screenW, screenH);
        float scale = maxDim > 960 ? (960f / maxDim) : 1f;
        captureW = Math.max(2, (Math.round(screenW * scale) / 2) * 2);
        captureH = Math.max(2, (Math.round(screenH * scale) / 2) * 2);

        mediaProjection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                tearDown(true);
                stopSelf();
            }
        }, captureHandler);

        imageReader = ImageReader.newInstance(captureW, captureH, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(reader -> {
            try (Image image = reader.acquireLatestImage()) {
                if (image == null) return;
                long now = System.currentTimeMillis();
                if (now - lastFrameMs < 75L) return;
                lastFrameMs = now;

                Image.Plane[] planes = image.getPlanes();
                if (planes == null || planes.length == 0) return;
                ByteBuffer buffer = planes[0].getBuffer();
                int pixelStride = planes[0].getPixelStride();
                int rowStride = planes[0].getRowStride();
                int rowPadding = rowStride - pixelStride * captureW;

                Bitmap raw = Bitmap.createBitmap(
                    captureW + (rowPadding / pixelStride),
                    captureH,
                    Bitmap.Config.ARGB_8888
                );
                raw.copyPixelsFromBuffer(buffer);
                Bitmap cropped = rowPadding > 0
                    ? Bitmap.createBitmap(raw, 0, 0, captureW, captureH)
                    : raw;

                ByteArrayOutputStream out = new ByteArrayOutputStream();
                cropped.compress(Bitmap.CompressFormat.JPEG, 68, out);
                if (cropped != raw) cropped.recycle();
                raw.recycle();

                String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                FrameListener l = listener;
                if (l != null) {
                    l.onFrame("data:image/jpeg;base64," + b64, captureW, captureH);
                }
            } catch (Exception ignored) {}
        }, captureHandler);

        virtualDisplay = mediaProjection.createVirtualDisplay(
            "KitScreenShare",
            captureW,
            captureH,
            densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(),
            null,
            captureHandler
        );
    }

    private void notifyStopped() {
        FrameListener l = listener;
        if (l != null) l.onStopped();
    }

    private void tearDown(boolean notify) {
        if (virtualDisplay != null) {
            try { virtualDisplay.release(); } catch (Exception ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try { imageReader.setOnImageAvailableListener(null, null); imageReader.close(); } catch (Exception ignored) {}
            imageReader = null;
        }
        if (mediaProjection != null) {
            try { mediaProjection.stop(); } catch (Exception ignored) {}
            mediaProjection = null;
        }
        if (captureThread != null) {
            try { captureThread.quitSafely(); } catch (Exception ignored) {}
            captureThread = null;
            captureHandler = null;
        }
        if (notify) notifyStopped();
    }

    @Override
    public void onDestroy() {
        tearDown(true);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
