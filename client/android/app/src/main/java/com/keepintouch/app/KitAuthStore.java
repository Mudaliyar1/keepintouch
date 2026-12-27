package com.keepintouch.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public final class KitAuthStore {

    private static final String PREFS = "kit_native_prefs";
    private static final String KEY_ACCESS = "access_token";
    private static final String KEY_REFRESH = "refresh_token";
    private static final String KEY_USER = "user_json";
    private static final String KEY_ORIGIN = "server_origin";
    private static final String KEY_NOTIFS_ENABLED = "bg_notifs_enabled";
    private static final String KEY_OTA_VERSION = "ota_version";
    private static final String KEY_BUNDLED_VER_CODE = "bundled_version_code";
    private static final String KEY_PENDING_CALL_ACTION = "pending_call_action";
    private static final String KEY_PENDING_CALL_ID = "pending_call_id";
    private static final String KEY_PENDING_CALL_LINK = "pending_call_link";
    private static final String KEY_PENDING_CALL_AT = "pending_call_at";
    public static final String DEFAULT_ORIGIN = BuildConfig.DEFAULT_SERVER_ORIGIN != null ? BuildConfig.DEFAULT_SERVER_ORIGIN : "";
    private static final String DISCOVERY_CONFIG_URL =
        "https://raw.githubusercontent.com/Mudaliyar1/keepintouch/main/server-config.json";

    private KitAuthStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static synchronized void saveAuth(
        Context ctx,
        String accessToken,
        String refreshToken,
        String userJson,
        String serverOrigin
    ) {
        SharedPreferences.Editor ed = prefs(ctx).edit();
        if (accessToken != null && !accessToken.isEmpty()) ed.putString(KEY_ACCESS, accessToken);
        if (refreshToken != null && !refreshToken.isEmpty()) ed.putString(KEY_REFRESH, refreshToken);
        if (userJson != null && !userJson.isEmpty()) ed.putString(KEY_USER, userJson);
        if (serverOrigin != null && !serverOrigin.isEmpty()) {
            ed.putString(KEY_ORIGIN, serverOrigin.replaceAll("/+$", ""));
        }
        ed.apply();
    }

    public static synchronized void clearAuth(Context ctx) {
        prefs(ctx)
            .edit()
            .remove(KEY_ACCESS)
            .remove(KEY_REFRESH)
            .remove(KEY_USER)
            .remove(KEY_PENDING_CALL_ACTION)
            .remove(KEY_PENDING_CALL_ID)
            .remove(KEY_PENDING_CALL_LINK)
            .remove(KEY_PENDING_CALL_AT)
            .apply();
    }

    public static String getAccessToken(Context ctx) {
        return prefs(ctx).getString(KEY_ACCESS, "");
    }

    public static String getRefreshToken(Context ctx) {
        return prefs(ctx).getString(KEY_REFRESH, "");
    }

    public static String getUserJson(Context ctx) {
        return prefs(ctx).getString(KEY_USER, "");
    }

    public static String getOrigin(Context ctx) {
        String saved = prefs(ctx).getString(KEY_ORIGIN, "");
        if (saved != null && (saved.startsWith("https://") || saved.startsWith("http://"))) {
            return saved;
        }
        return DEFAULT_ORIGIN != null ? DEFAULT_ORIGIN : "";
    }

    public static synchronized void setOrigin(Context ctx, String origin) {
        String clean = origin != null ? origin.trim().replaceAll("/+$", "") : "";
        SharedPreferences.Editor ed = prefs(ctx).edit();
        if (clean.isEmpty()) ed.remove(KEY_ORIGIN);
        else ed.putString(KEY_ORIGIN, clean);
        ed.apply();
    }

    public static boolean hasSession(Context ctx) {
        String rt = getRefreshToken(ctx);
        return rt != null && !rt.isEmpty();
    }

    public static boolean isNotificationsEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_NOTIFS_ENABLED, true);
    }

    public static void setNotificationsEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_NOTIFS_ENABLED, enabled).apply();
    }

    public static String getOtaVersion(Context ctx) {
        return prefs(ctx).getString(KEY_OTA_VERSION, "");
    }

    public static void setOtaVersion(Context ctx, String version) {
        prefs(ctx).edit().putString(KEY_OTA_VERSION, version != null ? version : "").apply();
    }

    public static long getBundledVersionCode(Context ctx) {
        return prefs(ctx).getLong(KEY_BUNDLED_VER_CODE, 0L);
    }

    public static void setBundledVersionCode(Context ctx, long versionCode) {
        prefs(ctx).edit().putLong(KEY_BUNDLED_VER_CODE, versionCode).apply();
    }

    public static synchronized void setPendingCallAction(
        Context ctx,
        String action,
        String callId,
        String link
    ) {
        if (action == null || action.isEmpty() || callId == null || callId.isEmpty()) return;
        prefs(ctx)
            .edit()
            .putString(KEY_PENDING_CALL_ACTION, action)
            .putString(KEY_PENDING_CALL_ID, callId)
            .putString(KEY_PENDING_CALL_LINK, link != null ? link : "")
            .putLong(KEY_PENDING_CALL_AT, System.currentTimeMillis())
            .apply();
    }

    public static synchronized JSONObject consumePendingCallAction(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String action = p.getString(KEY_PENDING_CALL_ACTION, "");
        String callId = p.getString(KEY_PENDING_CALL_ID, "");
        String link = p.getString(KEY_PENDING_CALL_LINK, "");
        long at = p.getLong(KEY_PENDING_CALL_AT, 0L);
        p.edit()
            .remove(KEY_PENDING_CALL_ACTION)
            .remove(KEY_PENDING_CALL_ID)
            .remove(KEY_PENDING_CALL_LINK)
            .remove(KEY_PENDING_CALL_AT)
            .apply();
        if (action.isEmpty() || callId.isEmpty() || System.currentTimeMillis() - at > 50_000L) {
            return null;
        }
        JSONObject obj = new JSONObject();
        try {
            obj.put("action", action);
            obj.put("callId", callId);
            obj.put("link", link);
            obj.put("at", at);
        } catch (Exception ignored) {
            return null;
        }
        return obj;
    }

    /**
     * Refreshes access token synchronously on a background thread.
     * Returns 200 on success, 401/403 if session revoked, or -1 on network failure.
     */
    public static synchronized String resolveOriginBlocking(Context ctx) {
        String existing = getOrigin(ctx);
        if (existing != null && !existing.isEmpty()) return existing;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(DISCOVERY_CONFIG_URL + "?t=" + System.currentTimeMillis());
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            if (conn.getResponseCode() == 200) {
                StringBuilder sb = new StringBuilder();
                try (
                    BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    )
                ) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
                JSONObject json = new JSONObject(sb.toString());
                String fetched = json.optString("origin", "").trim().replaceAll("/+$", "");
                if (fetched.startsWith("https://") || fetched.startsWith("http://")) {
                    setOrigin(ctx, fetched);
                    return fetched;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return "";
    }

    public static synchronized int refreshTokenBlocking(Context ctx) {
        String refreshToken = getRefreshToken(ctx);
        if (refreshToken == null || refreshToken.isEmpty()) return 401;
        String origin = resolveOriginBlocking(ctx);
        if (origin == null || origin.isEmpty()) return -1;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(origin + "/api/auth/refresh");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(45000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            JSONObject body = new JSONObject();
            body.put("pwa", true);
            body.put("apk", true);
            body.put("refreshToken", refreshToken);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }
            int code = conn.getResponseCode();
            if (code == 200) {
                StringBuilder sb = new StringBuilder();
                try (
                    BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    )
                ) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
                JSONObject json = new JSONObject(sb.toString());
                String nextAccess = json.optString("accessToken", "");
                String nextRefresh = json.optString("refreshToken", refreshToken);
                JSONObject nextUser = json.optJSONObject("user");
                saveAuth(
                    ctx,
                    nextAccess,
                    nextRefresh,
                    nextUser != null ? nextUser.toString() : null,
                    origin
                );
                return 200;
            }
            return code;
        } catch (Exception e) {
            return -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static void postWithAuth(Context ctx, String path, JSONObject payload) {
        String origin = resolveOriginBlocking(ctx);
        if (origin == null || origin.isEmpty()) return;
        String token = getAccessToken(ctx);
        if (token == null || token.isEmpty()) {
            if (refreshTokenBlocking(ctx) == 200) token = getAccessToken(ctx);
        }
        if (token == null || token.isEmpty()) return;
        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(origin + path);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(15000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = (payload != null ? payload.toString() : "{}").getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                int code = conn.getResponseCode();
                if ((code == 401 || code == 403) && attempt == 0) {
                    conn.disconnect();
                    conn = null;
                    if (refreshTokenBlocking(ctx) == 200) {
                        token = getAccessToken(ctx);
                        continue;
                    }
                }
                break;
            } catch (Throwable ignored) {
                break;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
    }
}
