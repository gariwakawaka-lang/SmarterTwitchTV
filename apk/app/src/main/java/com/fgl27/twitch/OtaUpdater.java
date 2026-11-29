package com.fgl27.twitch;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

final class OtaUpdater {
    private static final String TAG = "SPTV-OTA";
    private static final String MANIFEST_URL =
        "https://github.com/gariwakawaka-lang/SmarterTwitchTV/releases/download/ota-latest/ota-manifest.json";
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;
    private static final long MAX_APK_BYTES = 100L * 1024L * 1024L;

    interface InstallGuard {
        boolean canInstall();
    }

    private OtaUpdater() {}

    static void start(Context context, InstallGuard guard) {
        final Context app = context.getApplicationContext();
        new Thread(() -> run(app, context, guard), "SPTV-OTA").start();
    }

    private static void run(Context app, Context activity, InstallGuard guard) {
        try {
            // Ask Magisk for root permission once during bootstrap, even if no update is pending.
            boolean rootGranted = requestRoot();
            JSONObject manifest = readManifest();
            long remoteCode = manifest.getLong("versionCode");
            long localCode = installedVersion(app);
            if (remoteCode <= localCode) {
                Log.i(TAG, "No OTA update. Installed=" + localCode + ", remote=" + remoteCode);
                return;
            }

            String apkUrl = manifest.getString("apkUrl");
            String expectedHash = manifest.getString("sha256").toLowerCase(Locale.US);
            if (!apkUrl.startsWith("https://")) throw new Exception("OTA APK URL must use HTTPS");
            if (expectedHash.length() != 64) throw new Exception("Invalid OTA SHA-256");

            File apk = new File(app.getCacheDir(), "ota-update.apk");
            downloadAndVerify(apkUrl, apk, expectedHash);

            if (!guard.canInstall()) {
                showToast(activity, "Обновление скачано. Оно установится при следующем запуске без активного стрима.");
                Log.i(TAG, "Update downloaded; player is active, installation deferred");
                return;
            }

            if (rootGranted && installWithRoot(apk)) {
                Log.i(TAG, "Root OTA install completed for version " + remoteCode);
                return;
            }

            // If Magisk access was denied or unavailable, preserve the normal Android installer path.
            showToast(activity, "Не удалось установить через Magisk. Открываю системный установщик.");
            if (!Tools.installPackage(activity, apk.getAbsolutePath())) {
                showToast(activity, "Не удалось открыть установщик APK.");
            }
        } catch (Exception e) {
            Log.w(TAG, "OTA check/install failed", e);
        }
    }

    private static boolean requestRoot() {
        Process process = null;
        try {
            process = new ProcessBuilder("su", "-c", "id").redirectErrorStream(true).start();
            boolean finished = process.waitFor(20, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                return false;
            }
            return process.exitValue() == 0;
        } catch (Exception e) {
            Log.i(TAG, "Root unavailable: " + e.getMessage());
            if (process != null) process.destroy();
            return false;
        }
    }

    private static JSONObject readManifest() throws Exception {
        HttpURLConnection connection = null;
        InputStream input = null;
        try {
            connection = (HttpURLConnection) new URL(MANIFEST_URL).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("Cache-Control", "no-cache");
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) throw new Exception("OTA manifest HTTP " + status);
            input = connection.getInputStream();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > 32768) throw new Exception("OTA manifest is too large");
                output.write(buffer, 0, count);
            }
            return new JSONObject(output.toString("UTF-8"));
        } finally {
            if (input != null) try { input.close(); } catch (Exception ignored) {}
            if (connection != null) connection.disconnect();
        }
    }

    private static long installedVersion(Context context) throws PackageManager.NameNotFoundException {
        PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        //noinspection deprecation
        return info.versionCode;
    }

    private static void downloadAndVerify(String url, File destination, String expectedHash) throws Exception {
        HttpURLConnection connection = null;
        InputStream input = null;
        OutputStream output = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(true);
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new Exception("APK download HTTP " + connection.getResponseCode());
            }
            long declaredLength = connection.getContentLengthLong();
            if (declaredLength > MAX_APK_BYTES) throw new Exception("OTA APK exceeds size limit");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            input = connection.getInputStream();
            output = new FileOutputStream(destination);
            byte[] buffer = new byte[16384];
            long total = 0;
            int count;
            while ((count = input.read(buffer)) != -1) {
                total += count;
                if (total > MAX_APK_BYTES) throw new Exception("OTA APK exceeds size limit");
                digest.update(buffer, 0, count);
                output.write(buffer, 0, count);
            }
            output.flush();
            if (total == 0 || (declaredLength > 0 && total != declaredLength)) {
                throw new Exception("Incomplete OTA APK download");
            }
            StringBuilder actual = new StringBuilder();
            for (byte value : digest.digest()) actual.append(String.format(Locale.US, "%02x", value & 0xff));
            if (!actual.toString().equals(expectedHash)) {
                throw new Exception("OTA APK SHA-256 mismatch");
            }
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            destination.delete();
            throw e;
        } finally {
            if (input != null) try { input.close(); } catch (Exception ignored) {}
            if (output != null) try { output.close(); } catch (Exception ignored) {}
            if (connection != null) connection.disconnect();
        }
    }

    private static boolean installWithRoot(File apk) {
        Process process = null;
        try {
            String path = apk.getAbsolutePath().replace("'", "'\\''");
            String command = "pm install -r '" + path + "'";
            process = new ProcessBuilder("su", "-c", command).redirectErrorStream(true).start();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            InputStream input = process.getInputStream();
            byte[] buffer = new byte[1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            if (!process.waitFor(120, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                return false;
            }
            String result = output.toString("UTF-8");
            Log.i(TAG, "pm install exit=" + process.exitValue() + " output=" + result);
            return process.exitValue() == 0 && result.contains("Success");
        } catch (Exception e) {
            Log.w(TAG, "Root install failed", e);
            if (process != null) process.destroy();
            return false;
        }
    }

    private static void showToast(Context context, String message) {
        new Handler(Looper.getMainLooper()).post(
            () -> Toast.makeText(context, message, Toast.LENGTH_LONG).show()
        );
    }
}
