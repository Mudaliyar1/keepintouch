package com.keepintouch.app;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    public static final String EXTRA_KIT_LINK = "kit_link";
    public static final String EXTRA_CALL_ACTION = "kit_call_action";
    public static final String EXTRA_CALL_ID = "kit_call_id";

    private static volatile boolean appForeground = false;

    public static boolean isAppForeground() {
        return appForeground;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenSharePlugin.class);
        registerPlugin(CallBridgePlugin.class);
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }

        configureSystemBarsAndInsets();
        configureWebViewCookies();
        ensureStartupPermissions();

        if (KitAuthStore.hasSession(this) && KitAuthStore.isNotificationsEnabled(this)) {
            KitBackgroundService.ensureRunning(this);
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){if(typeof window.__kitHandleBack==='function'){return window.__kitHandleBack()||'minimize';}return 'minimize';})()",
                    value -> {
                        if ("\"handled\"".equals(value)) return;
                        if (
                            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                            (CallService.isVideoCallActive() || ScreenShareService.isActive())
                        ) {
                            try {
                                PictureInPictureParams params = new PictureInPictureParams.Builder()
                                    .setAspectRatio(new Rational(9, 16))
                                    .build();
                                enterPictureInPictureMode(params);
                                return;
                            } catch (Exception ignored) {}
                        }
                        moveTaskToBack(true);
                    }
                );
            }
        });

        dispatchIntentExtras(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        appForeground = true;
        ScreenSharePlugin.requestingScreenCapture = false;
        KitBackgroundService.dismissIncomingCall(this);
        CookieManager.getInstance().flush();
        if (KitAuthStore.hasSession(this) && KitAuthStore.isNotificationsEnabled(this)) {
            KitBackgroundService.ensureRunning(this);
        }
    }

    @Override
    public void onPause() {
        appForeground = false;
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchIntentExtras(intent);
    }

    private void configureWebViewCookies() {
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                cm.setAcceptThirdPartyCookies(webView, true);
                WebSettings ws = webView.getSettings();
                ws.setDomStorageEnabled(true);
                ws.setMediaPlaybackRequiresUserGesture(false);
                long lastCode = KitAuthStore.getBundledVersionCode(this);
                long curCode = BuildConfig.VERSION_CODE;
                if (lastCode != curCode) {
                    webView.clearCache(true);
                    KitAuthStore.setBundledVersionCode(this, curCode);
                }
            }
        } catch (Throwable ignored) {}
    }

    private void configureSystemBarsAndInsets() {
        int barColor = Color.parseColor("#110b09");
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            getWindow().setStatusBarColor(barColor);
            getWindow().setNavigationBarColor(barColor);
        }
        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(
            getWindow(),
            getWindow().getDecorView()
        );
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(barColor);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                if (isInPictureInPictureMode()) {
                    v.setPadding(0, 0, 0, 0);
                    return WindowInsetsCompat.CONSUMED;
                }
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return windowInsets.inset(bars.left, bars.top, bars.right, bars.bottom);
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    private void dispatchIntentExtras(Intent intent) {
        if (intent == null) return;
        String link = intent.getStringExtra(EXTRA_KIT_LINK);
        String callAction = intent.getStringExtra(EXTRA_CALL_ACTION);
        String callId = intent.getStringExtra(EXTRA_CALL_ID);
        if (link != null) intent.removeExtra(EXTRA_KIT_LINK);
        if (callAction != null) intent.removeExtra(EXTRA_CALL_ACTION);
        if (callId != null) intent.removeExtra(EXTRA_CALL_ID);

        if (callAction != null && !callAction.isEmpty() && callId != null && !callId.isEmpty()) {
            KitBackgroundService.dismissIncomingCall(this);
            KitAuthStore.setPendingCallAction(this, callAction, callId, link);
            if ("answer".equalsIgnoreCase(callAction) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                    if (km != null && km.isKeyguardLocked()) {
                        km.requestDismissKeyguard(this, null);
                    }
                } catch (Throwable ignored) {}
            }
        }

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;

        if (link != null && !link.isEmpty()) {
            String jsonLink = JSONObject.quote(link);
            webView.postDelayed(() ->
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('kit-navigate',{detail:" + jsonLink + "}));",
                    null
                ),
                350
            );
        }
        if (callAction != null && !callAction.isEmpty() && callId != null && !callId.isEmpty()) {
            try {
                JSONObject payload = new JSONObject();
                payload.put("action", callAction);
                payload.put("callId", callId);
                String json = payload.toString();
                webView.postDelayed(() ->
                    webView.evaluateJavascript(
                        "window.__kitPendingCallAction=" + json +
                        ";window.dispatchEvent(new CustomEvent('kit-call-action',{detail:" + json + "}));",
                        null
                    ),
                    400
                );
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (ScreenSharePlugin.requestingScreenCapture) return;
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            (CallService.isVideoCallActive() || ScreenShareService.isActive())
        ) {
            try {
                PictureInPictureParams params = new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(9, 16))
                    .build();
                enterPictureInPictureMode(params);
            } catch (Exception ignored) {}
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.requestApplyInsets(contentView);
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() ->
                webView.evaluateJavascript(
                    "document.documentElement.classList.toggle('is-native-pip'," + isInPictureInPictureMode + ");",
                    null
                )
            );
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (KitAuthStore.hasSession(this) && KitAuthStore.isNotificationsEnabled(this)) {
            KitBackgroundService.ensureRunning(this);
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() ->
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('kit-native-permissions-updated'));",
                    null
                )
            );
        }
    }

    private void ensureStartupPermissions() {
        List<String> missing = new ArrayList<>();
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.CAMERA);
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.RECORD_AUDIO);
        }
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                != PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.BLUETOOTH_CONNECT);
        }
        if (!missing.isEmpty()) {
            ActivityCompat.requestPermissions(this, missing.toArray(new String[0]), 4108);
        }
    }
}
