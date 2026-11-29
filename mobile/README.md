# IMS Inventory — Native Android App (`.apk`)

Wraps the IMS Inventory & Storage Dispatch system in a native Android app using **Capacitor**, supporting:
- **☁️ Cloud Mode** (`https://ims-stock-inventory.onrender.com`)
- **🏢 Local Office Wi-Fi Server Mode** (`http://192.168.x.x:3000` with cleartext HTTP enabled)
- **📷 Native Camera Permission** for QR/barcode scanning

## Option 1: Free Automatic Cloud APK Build (No Android Studio Needed)
1. Open your GitHub repository → **Actions** tab.
2. Select **Build Android APK & Windows EXE** → click **Run workflow**.
3. Download **`IMS-Inventory-Android.apk`** from the completed workflow artifacts and install it on any Android phone!

## Option 2: Build Locally (Requires Java 21 + Android SDK)
```powershell
cd mobile
npm.cmd install
npm.cmd run prepare:www
npx cap add android
npm.cmd run patch:android
cd android
.\gradlew.bat assembleDebug
```
APK output: `mobile/android/app/build/outputs/apk/debug/app-debug.apk`
