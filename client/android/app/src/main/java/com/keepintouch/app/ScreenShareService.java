package com.keepintouch.app;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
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
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenShareService extends Service {

    public interface FrameListener {
        void onFrame(String dataUrl, int width, int height);
        void onAudio(String pcm16Base64, int sampleRate);
        void onError(String message);
        void onStopped();
    }

    private static final String CHANNEL_ID = "kit_screen_share";
    private static final int NOTIF_ID = 4107;
    private static final String ACTION_STOP = "com.keepintouch.app.STOP_SCREEN_SHARE";
    private static final int AUDIO_SAMPLE_RATE = 22050;

    private static volatile int pendingResultCode = Activity.RESULT_CANCELED;
    private static volatile Intent pendingData = null;
    private static volatile boolean pendingAudio = false;
    private static volatile FrameListener listener = null;
    private static volatile boolean serviceActive = false;
    private static volatile ScreenShareService activeInstance = null;
    private static volatile long currentGeneration = 0L;

    public static boolean isActive() {
        return serviceActive;
    }

    private MediaProjection mediaProjection;
    private MediaProjection.Callback projectionCallback;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private AudioRecord audioRecord;
    private Thread audioThread;
    private volatile boolean capturing = false;
    private int captureW = 720;
    private final ByteArrayOutputStream jpegOut = new ByteArrayOutputStream(32768);
    private int captureH = 1280;
    private long lastFrameMs = 0L;

    public static void setPendingProjection(
        int resultCode,
        Intent data,
        boolean shareAudio,
        FrameListener frameListener
    ) {
        pendingResultCode = resultCode;
        pendingData = data;
        pendingAudio = shareAudio;
        listener = frameListener;
    }

    public static void setListener(FrameListener frameListener) {
        listener = frameListener;
    }

    public static void stopCapture(Context context) {
        stopSync(context);
    }

    public static void stopSync(Context context) {
        currentGeneration++;
        listener = null;
        ScreenShareService inst = activeInstance;
        if (inst != null) {
            try {
                inst.tearDown(false);
            } catch (Throwable ignored) {}
        }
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
        activeInstance = this;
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

        try {
            int fgsType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                : 0;
            ServiceCompat.startForeground(this, NOTIF_ID, notification, fgsType);
        } catch (Throwable e) {
            FrameListener l = listener;
            if (l != null) l.onError("Screen capture permission failed: " + e.getClass().getSimpleName());
            notifyStopped();
            stopSelf();
            return START_NOT_STICKY;
        }

        int code = pendingResultCode;
        Intent data = pendingData;
        boolean shareAudio = pendingAudio;
        pendingResultCode = Activity.RESULT_CANCELED;
        pendingData = null;
        pendingAudio = false;

        if (code == Activity.RESULT_OK && data != null) {
            try {
                serviceActive = true;
                startProjection(code, data, shareAudio);
            } catch (Throwable e) {
                FrameListener l = listener;
                if (l != null) l.onError("Screen projection failed: " + e.getClass().getSimpleName());
                tearDown(true);
                stopSelf();
            }
        } else if (mediaProjection == null) {
            tearDown(true);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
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

    private void startProjection(int resultCode, Intent data, boolean shareAudio) {
        tearDown(false);
        final long myGen = ++currentGeneration;
        serviceActive = true;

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

        capturing = true;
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
        float scale = maxDim > 720 ? (720f / maxDim) : 1f;
        captureW = Math.max(2, (Math.round(screenW * scale) / 2) * 2);
        captureH = Math.max(2, (Math.round(screenH * scale) / 2) * 2);

        projectionCallback = new MediaProjection.Callback() {
            @Override
            public void onStop() {
                if (myGen != currentGeneration) return;
                tearDown(true);
                stopSelf();
            }
        };
        mediaProjection.registerCallback(projectionCallback, captureHandler);

        imageReader = ImageReader.newInstance(captureW, captureH, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(reader -> {
            Bitmap raw = null;
            Bitmap cropped = null;
            try (Image image = reader.acquireLatestImage()) {
                if (image == null || !capturing) return;
                long now = System.currentTimeMillis();
                if (now - lastFrameMs < 66L) return;
                lastFrameMs = now;

                int imgW = image.getWidth();
                int imgH = image.getHeight();
                if (imgW <= 0 || imgH <= 0) return;

                Image.Plane[] planes = image.getPlanes();
                if (planes == null || planes.length == 0) return;
                ByteBuffer buffer = planes[0].getBuffer();
                if (buffer == null) return;
                int pixelStride = planes[0].getPixelStride();
                int rowStride = planes[0].getRowStride();
                if (pixelStride <= 0 || rowStride <= 0) return;

                int rowPadding = Math.max(0, rowStride - pixelStride * imgW);
                int stridePixels = imgW + (rowPadding / pixelStride);
                if (stridePixels <= 0) return;

                raw = Bitmap.createBitmap(stridePixels, imgH, Bitmap.Config.ARGB_8888);
                raw.copyPixelsFromBuffer(buffer);
                cropped = (stridePixels != imgW)
                    ? Bitmap.createBitmap(raw, 0, 0, imgW, imgH)
                    : raw;

                jpegOut.reset();
                cropped.compress(Bitmap.CompressFormat.JPEG, 56, jpegOut);
                String b64 = Base64.encodeToString(jpegOut.toByteArray(), Base64.NO_WRAP);
                FrameListener l = listener;
                if (l != null) {
                    l.onFrame("data:image/jpeg;base64," + b64, imgW, imgH);
                }
            } catch (Throwable ignored) {
            } finally {
                if (cropped != null && cropped != raw && !cropped.isRecycled()) {
                    cropped.recycle();
                }
                if (raw != null && !raw.isRecycled()) {
                    raw.recycle();
                }
            }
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

        if (shareAudio && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startAudioCapture();
        }
    }

    private void startAudioCapture() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || mediaProjection == null) return;
        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED
        ) {
            return;
        }
        try {
            AudioPlaybackCaptureConfiguration config =
                new AudioPlaybackCaptureConfiguration.Builder(mediaProjection)
                    .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                    .addMatchingUsage(AudioAttributes.USAGE_GAME)
                    .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                    .build();

            int minBuf = AudioRecord.getMinBufferSize(
                AUDIO_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            int bufSize = Math.max(minBuf * 2, AUDIO_SAMPLE_RATE / 5 * 2);
            AudioRecord rec = new AudioRecord.Builder()
                .setAudioFormat(
                    new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(AUDIO_SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                        .build()
                )
                .setBufferSizeInBytes(bufSize)
                .setAudioPlaybackCaptureConfig(config)
                .build();

            if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                rec.release();
                return;
            }
            audioRecord = rec;
            rec.startRecording();

            audioThread = new Thread(() -> {
                byte[] chunk = new byte[4410];
                while (capturing && audioRecord == rec) {
                    try {
                        int read = rec.read(chunk, 0, chunk.length);
                        if (read > 0) {
                            String b64 = Base64.encodeToString(chunk, 0, read, Base64.NO_WRAP);
                            FrameListener l = listener;
                            if (l != null) l.onAudio(b64, AUDIO_SAMPLE_RATE);
                        }
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "KitScreenAudio");
            audioThread.setDaemon(true);
            audioThread.start();
        } catch (Throwable ignored) {
            audioRecord = null;
        }
    }

    private void notifyStopped() {
        FrameListener l = listener;
        if (l != null) l.onStopped();
    }

    private void tearDown(boolean notify) {
        capturing = false;
        serviceActive = false;
        if (audioRecord != null) {
            try { audioRecord.stop(); } catch (Throwable ignored) {}
            try { audioRecord.release(); } catch (Throwable ignored) {}
            audioRecord = null;
        }
        if (audioThread != null) {
            audioThread.interrupt();
            audioThread = null;
        }
        if (virtualDisplay != null) {
            try { virtualDisplay.release(); } catch (Throwable ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try { imageReader.setOnImageAvailableListener(null, null); imageReader.close(); } catch (Throwable ignored) {}
            imageReader = null;
        }
        if (mediaProjection != null) {
            if (projectionCallback != null) {
                try { mediaProjection.unregisterCallback(projectionCallback); } catch (Throwable ignored) {}
                projectionCallback = null;
            }
            try { mediaProjection.stop(); } catch (Throwable ignored) {}
            mediaProjection = null;
        }
        if (captureThread != null) {
            try { captureThread.quitSafely(); } catch (Throwable ignored) {}
            captureThread = null;
            captureHandler = null;
        }
        if (notify) notifyStopped();
    }

    @Override
    public void onDestroy() {
        activeInstance = null;
        tearDown(false);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Keep screen projection & audio capture alive while sharing screen
    }
}
