package com.keepintouch.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

public final class OtaManager {

    private static final String OTA_DIR = "kit_ota";
    private static final String ACTIVE_DIR = "active";
    private static final String STAGING_DIR = "staging";
    private static final String READY_MARKER = ".kit_ready";

    private OtaManager() {}

    public static long getInstalledVersionCode(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception e) {
            return 1L;
        }
    }

    public static String getInstalledVersionName(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0";
        } catch (Exception e) {
            return "1.0";
        }
    }

    public static File getActiveDirIfValid(Context ctx) {
        long installedCode = getInstalledVersionCode(ctx);
        long savedBundled = KitAuthStore.getBundledVersionCode(ctx);
        if (savedBundled > 0 && installedCode > savedBundled) {
            deleteRecursively(new File(ctx.getFilesDir(), OTA_DIR));
            KitAuthStore.setOtaVersion(ctx, "");
        }
        if (installedCode != savedBundled) {
            KitAuthStore.setBundledVersionCode(ctx, installedCode);
        }
        File active = new File(new File(ctx.getFilesDir(), OTA_DIR), ACTIVE_DIR);
        File index = new File(active, "index.html");
        File marker = new File(active, READY_MARKER);
        if (index.isFile() && index.length() > 100 && marker.isFile()) {
            return active;
        }
        return null;
    }

    public static JSONObject syncWebBundleBlocking(Context ctx) {
        JSONObject result = new JSONObject();
        try {
            String origin = KitAuthStore.getOrigin(ctx);
            URL manifestUrl = new URL(origin + "/api/public/client-manifest");
            HttpURLConnection conn = (HttpURLConnection) manifestUrl.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            if (conn.getResponseCode() != 200) {
                conn.disconnect();
                result.put("updated", false);
                return result;
            }
            StringBuilder sb = new StringBuilder();
            try (
                BufferedReader br = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                )
            ) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            conn.disconnect();

            JSONObject manifest = new JSONObject(sb.toString());
            if (!manifest.optBoolean("available", false)) {
                result.put("updated", false);
                return result;
            }
            String version = manifest.optString("version", "");
            if (version.isEmpty()) {
                result.put("updated", false);
                return result;
            }
            String currentVersion = KitAuthStore.getOtaVersion(ctx);
            File active = getActiveDirIfValid(ctx);
            if (version.equals(currentVersion) && active != null) {
                result.put("updated", false);
                result.put("version", version);
                return result;
            }

            JSONArray files = manifest.optJSONArray("files");
            if (files == null || files.length() == 0) {
                result.put("updated", false);
                return result;
            }

            File otaRoot = new File(ctx.getFilesDir(), OTA_DIR);
            File staging = new File(otaRoot, STAGING_DIR);
            deleteRecursively(staging);
            if (!staging.mkdirs()) {
                result.put("updated", false);
                return result;
            }

            String stagingCanonical = staging.getCanonicalPath() + File.separator;
            boolean hasIndex = false;
            for (int i = 0; i < files.length(); i++) {
                JSONObject f = files.getJSONObject(i);
                String rel = f.optString("path", "").replace("\\", "/");
                if (rel.isEmpty() || rel.startsWith("/") || rel.contains("..")) continue;
                File target = new File(staging, rel);
                if (!target.getCanonicalPath().startsWith(stagingCanonical)) {
                    throw new SecurityException("Invalid OTA path: " + rel);
                }
                File parent = target.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();

                downloadFile(origin + "/" + rel, target);
                if (!target.isFile() || target.length() == 0) {
                    throw new IllegalStateException("Empty OTA file: " + rel);
                }
                if ("index.html".equals(rel)) hasIndex = true;
            }

            if (!hasIndex) {
                deleteRecursively(staging);
                result.put("updated", false);
                return result;
            }

            new FileOutputStream(new File(staging, READY_MARKER)).close();

            File activeTarget = new File(otaRoot, ACTIVE_DIR);
            File backup = new File(otaRoot, "backup");
            deleteRecursively(backup);
            if (activeTarget.exists()) {
                activeTarget.renameTo(backup);
            }
            if (!staging.renameTo(activeTarget)) {
                if (backup.exists()) backup.renameTo(activeTarget);
                deleteRecursively(staging);
                result.put("updated", false);
                return result;
            }
            deleteRecursively(backup);
            KitAuthStore.setOtaVersion(ctx, version);

            result.put("updated", true);
            result.put("version", version);
            return result;
        } catch (Exception e) {
            try {
                result.put("updated", false);
            } catch (Exception ignored) {}
            return result;
        }
    }

    private static void downloadFile(String urlStr, File dest) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(30000);
        conn.setInstanceFollowRedirects(true);
        try {
            if (conn.getResponseCode() != 200) {
                throw new IllegalStateException("HTTP " + conn.getResponseCode() + " for " + urlStr);
            }
            byte[] buf = new byte[8192];
            try (
                InputStream in = new BufferedInputStream(conn.getInputStream());
                FileOutputStream out = new FileOutputStream(dest)
            ) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    out.write(buf, 0, read);
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursively(child);
            }
        }
        file.delete();
    }
}
