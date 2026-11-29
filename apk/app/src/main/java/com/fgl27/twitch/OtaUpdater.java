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
import java.io.FileInputStream;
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
    private static final String MAIN_APP_MANIFEST_URL =
        "https://github.com/gariwakawaka-lang/SmarterTwitchTV/releases/download/ota-latest/main-app-manifest.json";
    private static final String MAIN_APP_PACKAGE = "com.gariwakawaka.smarterpurpletv";
    private static final int CONNECT_TIMEOUT_MS = 30000;
    private static final int READ_TIMEOUT_MS = 180000;
    private static final int APK_DOWNLOAD_ATTEMPTS = 3;
    private static final long MAX_APK_BYTES = 100L * 1024L * 1024L;
    private static final long INSTALL_TIMEOUT_SECONDS = 120L;

    interface InstallGuard {
        boolean canInstall();
    }

    private OtaUpdater() {}

    static void start(Context context, InstallGuard guard) {
        final Context app = context.getApplicationContext();
        new Thread(() -> run(app, context, guard), "SPTV-OTA").start();
    }

    private static void run(Context app, Context activity, InstallGuard guard) {
        String stage = "startup";
        try {
            Log.i(TAG, "OTA check started; package=" + app.getPackageName()
                + ", sdk=" + Build.VERSION.SDK_INT);
            stage = "root-permission";
            boolean rootGranted = requestRoot(app);
            Log.i(TAG, "Root permission result=" + rootGranted);

            stage = "manifest";
            JSONObject manifest = readManifest();
            long remoteCode = manifest.getLong("versionCode");
            long localCode = installedVersion(app);
            Log.i(TAG, "Versions: installed=" + localCode + ", remote=" + remoteCode);
            if (remoteCode <= localCode) {
                Log.i(TAG, "OTA updater is current; checking the main SmarterPurpleTV app");
                updateMainApp(app, activity, guard, rootGranted);
                return;
            }

            String apkUrl = manifest.getString("apkUrl");
            String expectedHash = manifest.getString("sha256").toLowerCase(Locale.US);
            if (!apkUrl.startsWith("https://")) throw new Exception("APK URL must use HTTPS");
            if (!expectedHash.matches("[0-9a-f]{64}")) throw new Exception("Invalid SHA-256 in manifest");

            stage = "download-and-verify";
            File apk = new File(app.getCacheDir(), "ota-update.apk");
            long downloadedBytes = downloadAndVerify(apkUrl, apk, expectedHash);
            Log.i(TAG, "APK verified: bytes=" + downloadedBytes + ", sha256=" + expectedHash);

            stage = "install-guard";
            if (!guard.canInstall()) {
                Log.i(TAG, "Install deferred: player is active");
                showToast(activity, "Обновление скачано. Оно установится при следующем запуске без активного стрима.");
                return;
            }

            stage = "root-install";
            if (rootGranted && installWithRoot(app, apk)) {
                Log.i(TAG, "Root installation succeeded; target version=" + remoteCode);
                return;
            }

            Log.w(TAG, "Root installation unavailable or failed; using the Android package installer");
            if (!rootGranted) {
                showToast(activity, "Magisk не предоставил root-доступ. Открываю системный установщик APK.");
            } else {
                showToast(activity, "Root-установка не прошла. Открываю системный установщик APK.");
            }
            stage = "system-installer";
            if (!Tools.installPackage(activity, apk.getAbsolutePath())) {
                Log.e(TAG, "System installer could not be opened");
                showToast(activity, "Не удалось открыть установщик APK.");
            }
        } catch (Exception e) {
            Log.e(TAG, "OTA failed at stage=" + stage + ": " + e.getMessage(), e);
            showToast(activity, "Ошибка OTA на этапе " + stage + ". Подробности: журнал SPTV-OTA.");
        }
    }

    private static void updateMainApp(Context app, Context activity, InstallGuard guard, boolean rootGranted) throws Exception {
        JSONObject manifest = readManifest(MAIN_APP_MANIFEST_URL);
        String packageName = manifest.getString("packageName");
        if (!MAIN_APP_PACKAGE.equals(packageName)) {
            throw new Exception("Unexpected main-app package: " + packageName);
        }

        long remoteCode = manifest.getLong("versionCode");
        long localCode;
        try {
            localCode = installedVersion(app, packageName);
        } catch (PackageManager.NameNotFoundException missing) {
            localCode = 0;
        }
        Log.i(TAG, "Main app versions: installed=" + localCode + ", remote=" + remoteCode);
        if (remoteCode <= localCode) {
            Log.i(TAG, "Main SmarterPurpleTV app is current");
            return;
        }

        String apkUrl = manifest.getString("apkUrl");
        String expectedHash = manifest.getString("sha256").toLowerCase(Locale.US);
        if (!apkUrl.startsWith("https://")) throw new Exception("Main APK URL must use HTTPS");
        if (!expectedHash.matches("[0-9a-f]{64}")) throw new Exception("Invalid main-app SHA-256 in manifest");

        File apk = new File(app.getCacheDir(), "main-app-update.apk");
        long downloadedBytes = downloadAndVerify(apkUrl, apk, expectedHash);
        Log.i(TAG, "Main APK verified: bytes=" + downloadedBytes + ", sha256=" + expectedHash);

        if (!guard.canInstall()) {
            Log.i(TAG, "Main-app install deferred: player is active");
            showToast(activity, "Обновление SmarterPurpleTV скачано. Установится при следующем запуске без активного стрима.");
            return;
        }

        if (rootGranted && installWithRoot(app, apk)) {
            Log.i(TAG, "Main SmarterPurpleTV installation succeeded; target version=" + remoteCode);
            showToast(activity, "SmarterPurpleTV обновлено до версии 3.0." + remoteCode);
            return;
        }

        Log.w(TAG, "Main-app root installation unavailable or failed; using Android package installer");
        if (!rootGranted) {
            showToast(activity, "Magisk не предоставил root-доступ. Открываю установщик SmarterPurpleTV.");
        } else {
            showToast(activity, "Root-установка SmarterPurpleTV не прошла. Открываю системный установщик.");
        }
        if (!Tools.installPackage(activity, apk.getAbsolutePath())) {
            throw new Exception("Could not open installer for main SmarterPurpleTV APK");
        }
    }

    private static long installedVersion(Context context, String packageName) throws PackageManager.NameNotFoundException {
        PackageInfo info = context.getPackageManager().getPackageInfo(packageName, 0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        //noinspection deprecation
        return info.versionCode;
    }

    private static boolean requestRoot(Context context) {
        File output = new File(context.getCacheDir(), "ota-root-check.log");
        Process process = null;
        try {
            process = new ProcessBuilder("su", "-c", "id")
                .redirectErrorStream(true).redirectOutput(output).start();
            if (!process.waitFor(20, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                process.waitFor(5, TimeUnit.SECONDS);
                Log.e(TAG, "Root request timed out after 20 seconds");
                return false;
            }
            String result = readText(output);
            Log.i(TAG, "Root check exit=" + process.exitValue() + ", output=" + result.trim());
            return process.exitValue() == 0;
        } catch (Exception e) {
            Log.w(TAG, "Root unavailable: " + e.getMessage());
            if (process != null) process.destroyForcibly();
            return false;
        }
    }

    private static JSONObject readManifest() throws Exception {
        return readManifest(MANIFEST_URL);
    }

    private static JSONObject readManifest(String manifestUrl) throws Exception {
        HttpURLConnection connection = null;
        InputStream input = null;
        try {
            Log.i(TAG, "Fetching manifest: " + manifestUrl);
            connection = (HttpURLConnection) new URL(manifestUrl).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("User-Agent", "SmarterPurpleTV-OTA/1.0");
            connection.setRequestProperty("Accept", "application/json, */*");
            connection.setRequestProperty("Accept-Encoding", "identity");
            int status = connection.getResponseCode();
            Log.i(TAG, "Manifest HTTP status=" + status);
            if (status != HttpURLConnection.HTTP_OK) throw new Exception("Manifest HTTP " + status);
            input = connection.getInputStream();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > 32768) throw new Exception("Manifest exceeds 32 KiB");
                output.write(buffer, 0, count);
            }
            JSONObject json = new JSONObject(output.toString("UTF-8"));
            Log.i(TAG, "Manifest parsed successfully");
            return json;
        } finally {
            if (input != null) try { input.close(); } catch (Exception ignored) {}
            if (connection != null) connection.disconnect();
        }
    }

    private static long installedVersion(Context context) throws PackageManager.NameNotFoundException {
        return installedVersion(context, context.getPackageName());
    }

    private static long installedVersion(Context context, String packageName) throws PackageManager.NameNotFoundException {
        PackageInfo info = context.getPackageManager().getPackageInfo(packageName, 0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        //noinspection deprecation
        return info.versionCode;
    }

    private static long downloadAndVerify(String url, File destination, String expectedHash) throws Exception {
        Exception lastError = null;
        for (int attempt = 1; attempt <= APK_DOWNLOAD_ATTEMPTS; attempt++) {
            try {
                Log.i(TAG, "APK download attempt " + attempt + "/" + APK_DOWNLOAD_ATTEMPTS);
                return downloadAndVerifyOnce(url, destination, expectedHash);
            } catch (Exception e) {
                lastError = e;
                Log.w(TAG, "APK download attempt " + attempt + " failed: " + e.getMessage());
                if (attempt < APK_DOWNLOAD_ATTEMPTS) {
                    try {
                        Thread.sleep(attempt * 3000L);
                    } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                        throw interrupted;
                    }
                }
            }
        }
        throw new Exception("APK download failed after " + APK_DOWNLOAD_ATTEMPTS + " attempts: "
            + (lastError == null ? "unknown error" : lastError.getMessage()), lastError);
    }

    private static long downloadAndVerifyOnce(String url, File destination, String expectedHash) throws Exception {
        HttpURLConnection connection = null;
        InputStream input = null;
        OutputStream output = null;
        try {
            Log.i(TAG, "Downloading APK from " + url);
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "SmarterPurpleTV-OTA/1.0");
            connection.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("Cache-Control", "no-cache");
            int status = connection.getResponseCode();
            Log.i(TAG, "APK HTTP status=" + status + ", finalUrl=" + connection.getURL());
            if (status != HttpURLConnection.HTTP_OK) throw new Exception("APK download HTTP " + status);
            int declaredLength = connection.getContentLength();
            if (declaredLength > MAX_APK_BYTES) throw new Exception("APK exceeds 100 MiB limit");

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            input = connection.getInputStream();
            output = new FileOutputStream(destination);
            byte[] buffer = new byte[16384];
            long total = 0;
            int count;
            while ((count = input.read(buffer)) != -1) {
                total += count;
                if (total > MAX_APK_BYTES) throw new Exception("APK exceeds 100 MiB limit");
                digest.update(buffer, 0, count);
                output.write(buffer, 0, count);
            }
            output.flush();
            if (total == 0 || (declaredLength > 0 && total != declaredLength)) {
                throw new Exception("Incomplete APK: received=" + total + ", expected=" + declaredLength);
            }
            StringBuilder actual = new StringBuilder();
            for (byte value : digest.digest()) actual.append(String.format(Locale.US, "%02x", value & 0xff));
            if (!actual.toString().equals(expectedHash)) {
                throw new Exception("SHA-256 mismatch; actual=" + actual);
            }
            return total;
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

    private static boolean installWithRoot(Context context, File apk) {
        Process process = null;
        File output = new File(context.getCacheDir(), "ota-install.log");
        try {
            String path = apk.getAbsolutePath().replace("'", "'\\''");
            String command = "pm install -r '" + path + "'";
            Log.i(TAG, "Starting root install; timeout=" + INSTALL_TIMEOUT_SECONDS + "s");
            process = new ProcessBuilder("su", "-c", command)
                .redirectErrorStream(true).redirectOutput(output).start();

            // Output is redirected to a file, so a verbose/hung child cannot block this thread
            // while we wait for the process timeout.
            boolean finished = process.waitFor(INSTALL_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                Log.e(TAG, "Root install timed out; terminating process");
                process.destroyForcibly();
                boolean stopped = process.waitFor(5, TimeUnit.SECONDS);
                Log.e(TAG, "Timed-out installer terminated=" + stopped
                    + ", output=" + readText(output).trim());
                return false;
            }

            String result = readText(output).trim();
            int exitCode = process.exitValue();
            Log.i(TAG, "pm install exit=" + exitCode + ", output=" + result);
            return exitCode == 0 && result.contains("Success");
        } catch (Exception e) {
            Log.e(TAG, "Root install exception: " + e.getMessage(), e);
            if (process != null) process.destroyForcibly();
            return false;
        }
    }

    private static String readText(File file) {
        if (file == null || !file.isFile()) return "";
        FileInputStream input = null;
        try {
            input = new FileInputStream(file);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[2048];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toString("UTF-8");
        } catch (Exception e) {
            Log.w(TAG, "Could not read diagnostic output: " + e.getMessage());
            return "";
        } finally {
            if (input != null) try { input.close(); } catch (Exception ignored) {}
        }
    }

    private static void showToast(Context context, String message) {
        new Handler(Looper.getMainLooper()).post(
            () -> Toast.makeText(context, message, Toast.LENGTH_LONG).show()
        );
    }
}
