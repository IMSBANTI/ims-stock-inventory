const fs = require('fs');
const path = require('path');

const manifestPath = path.resolve(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
    console.log('[patch-android] AndroidManifest.xml not generated yet (run npx cap add android first).');
    process.exit(0);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

// Ensure CAMERA permission for QR / Barcode scanning
if (!xml.includes('android.permission.CAMERA')) {
    xml = xml.replace(
        '<uses-permission android:name="android.permission.INTERNET" />',
        '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />'
    );
}

// Enable cleartext HTTP so Android phones can connect to Local Office Wi-Fi LAN Servers (http://192.168.x.x:3000)
if (!xml.includes('android:usesCleartextTraffic="true"')) {
    xml = xml.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
}

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('[patch-android] Patched AndroidManifest.xml with CAMERA permission and Local LAN cleartext HTTP support.');
