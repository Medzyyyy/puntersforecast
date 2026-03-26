# PuntersForecast — Android App Build Guide

This guide explains how to build the PuntersForecast Android app from the `android/` folder that has already been generated in this project. You do not need to write any code — just follow the steps below.

---

## What you need on your computer

- **Android Studio** (free download): https://developer.android.com/studio
- **Java 17 or later** (Android Studio includes this — you don't need to install it separately)

---

## Step 1: Download the project

Download or clone this Replit project to your computer. You only actually need the `android/` folder, but downloading the whole project is easiest.

---

## Step 2: Open the Android project in Android Studio

1. Launch **Android Studio**
2. Click **"Open"** (not "New Project")
3. Navigate to the `android/` folder inside your downloaded project
4. Select the `android/` folder and click **OK**
5. Android Studio will sync the Gradle files — this takes a few minutes the first time

---

## Step 3: Update the backend URL (important)

The app needs to know your production backend URL so it can fetch predictions, scores, and user data. This URL is baked into the web assets at build time via the `PRODUCTION_URL` environment variable — it is **not** controlled by the `capacitor.config.json` server block.

Run the following from the project root (requires Node.js) to rebuild with your live URL:

```bash
PRODUCTION_URL=https://your-app-name.replit.app npm run build:mobile
```

Or equivalently:

```bash
PRODUCTION_URL=https://your-app-name.replit.app bash build-mobile.sh
```

Replace `your-app-name` with your actual Replit app domain. This sets `VITE_API_BASE_URL` and `VITE_WS_URL` at build time — all API calls and WebSocket connections will go to your production server.

After running this command, re-download the `android/` folder before building the APK so it contains the updated web assets.

---

## Step 4: Create a signing keystore (first time only)

Google Play requires apps to be signed. You create a keystore file once and keep it safe forever.

In Android Studio:
1. Go to **Build → Generate Signed Bundle / APK**
2. Choose **APK** (or AAB for Google Play)
3. Click **"Create new..."** to create a keystore
4. Fill in the details (any values work — but remember the passwords and alias)
5. Save the `.jks` file somewhere safe — **you need this file for every future update**

---

## Step 5: Build the APK

1. In Android Studio, go to **Build → Generate Signed Bundle / APK**
2. Select **APK**
3. Choose your keystore file and enter the passwords
4. Select **release** build variant
5. Click **Finish**

The APK file will be saved to:
```
android/app/release/app-release.apk
```

---

## Step 6: Upload to Google Play

1. Go to https://play.google.com/console
2. Create a new app (one-time setup)
3. Under **"Production"**, click **"Create new release"**
4. Upload your `app-release.apk` file
5. Fill in the store listing (title, description, screenshots)
6. Submit for review

Google Play review typically takes 1–7 days for the first submission.

---

## Updating the app after code changes

Whenever you make changes to the web app and want to push an update:

1. Run `bash build-mobile.sh` from the project root to rebuild and sync
2. Download the updated `android/` folder
3. Open it in Android Studio
4. Increment the version code in `android/app/build.gradle`:
   - Find `versionCode 1` and change it to `2` (increment by 1 each release)
5. Build a new signed APK
6. Upload the new APK to Google Play as a new release

---

## App details

| Field | Value |
|-------|-------|
| App name | PuntersForecast |
| Package ID | com.puntersforecast.app |
| Min Android version | Android 7.0 (API 24) |
| Target Android version | Android 14 (API 34) |

---

## App icons

The current app uses a placeholder icon. To use a custom icon:

1. Create a 1024×1024 PNG of your logo
2. Go to https://icon.kitchen and generate Android icons
3. Replace the files in `android/app/src/main/res/mipmap-*/` folders

---

## Troubleshooting

**"Gradle sync failed"** — Make sure you have a working internet connection when you first open the project. Android Studio downloads dependencies automatically.

**"API calls are not working in the app"** — Double-check that you built with the correct production URL using `build-mobile.sh`. The app cannot reach `localhost` — it must use your live Replit URL.

**"Login doesn't work"** — Sessions use cookies. Make sure the production server has `Access-Control-Allow-Credentials: true` set, which is already configured.

**"Build failed: SDK not found"** — In Android Studio go to **SDK Manager** and install **Android SDK Platform 34**.
