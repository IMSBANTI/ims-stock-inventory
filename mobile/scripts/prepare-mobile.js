const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..', '..');
const wwwDir = path.resolve(__dirname, '..', 'www');

fs.rmSync(wwwDir, { recursive: true, force: true });
fs.mkdirSync(path.join(wwwDir, 'image'), { recursive: true });

const logoSrc = path.join(rootDir, 'image', 'IMS-Logo-C.png');
if (fs.existsSync(logoSrc)) {
    fs.copyFileSync(logoSrc, path.join(wwwDir, 'image', 'IMS-Logo-C.png'));
}

// Mobile launcher screen that supports both Cloud Server & Local Office Wi-Fi LAN Server
const launcherHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>IMS Inventory Mobile</title>
<style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        background: radial-gradient(circle at top right, #1e293b 0%, #0b1120 70%);
        color: #f8fafc;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
    }
    .card {
        width: 100%;
        max-width: 400px;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(255,255,255,0.12);
        border-radius: 18px;
        padding: 28px 22px;
        text-align: center;
        box-shadow: 0 20px 50px rgba(0,0,0,0.45);
    }
    .logo {
        width: 68px; height: 68px; object-fit: contain;
        background: #fff; border-radius: 16px; padding: 8px;
        margin-bottom: 14px;
    }
    h1 { font-size: 20px; font-weight: 700; }
    .sub { font-size: 12.5px; color: #94a3b8; margin-top: 4px; margin-bottom: 20px; }
    .btn {
        width: 100%; padding: 13px 16px; border-radius: 10px;
        font-size: 14px; font-weight: 600; cursor: pointer;
        border: 1px solid rgba(255,255,255,0.14);
        background: rgba(255,255,255,0.08); color: #fff;
        margin-bottom: 10px;
    }
    .btn-primary { background: #ec2028; border-color: #ec2028; }
    .divider { font-size: 11px; color: #64748b; margin: 12px 0; text-transform: uppercase; letter-spacing: 0.8px; }
    input {
        width: 100%; padding: 11px 12px; border-radius: 8px;
        border: 1px solid rgba(255,255,255,0.18); background: #020617;
        color: #fff; font-size: 13.5px; margin-bottom: 10px;
    }
    .status { font-size: 12px; color: #94a3b8; margin-top: 8px; min-height: 18px; }
</style>
</head>
<body>
    <div class="card">
        <img src="image/IMS-Logo-C.png" alt="Logo" class="logo">
        <h1>IMS Inventory Mobile</h1>
        <p class="sub">QR Scanner • Storage Dispatch • Live Sync</p>

        <button class="btn btn-primary" id="btn-cloud">☁️ Connect to Cloud Server</button>

        <div class="divider">or connect to Local Office Wi-Fi Server</div>
        <input type="url" id="lan-url" placeholder="http://192.168.1.50:3000">
        <button class="btn" id="btn-lan">🏢 Connect to Local / Custom Server</button>
        <div class="status" id="status"></div>
    </div>

    <script>
        const DEFAULT_CLOUD = 'https://ims-stock-inventory.onrender.com';
        const statusEl = document.getElementById('status');
        const lanInput = document.getElementById('lan-url');

        const savedUrl = localStorage.getItem('ims_mobile_server_url') || '';
        if (savedUrl && savedUrl !== DEFAULT_CLOUD) lanInput.value = savedUrl;

        function go(url) {
            const clean = url.trim().replace(/\\/+$/, '');
            if (!/^https?:\\/\\/.+/i.test(clean)) {
                statusEl.textContent = 'Enter a valid http:// or https:// server address.';
                return;
            }
            localStorage.setItem('ims_mobile_server_url', clean);
            statusEl.textContent = 'Connecting to ' + clean + '...';
            window.location.href = clean;
        }

        document.getElementById('btn-cloud').addEventListener('click', () => go(DEFAULT_CLOUD));
        document.getElementById('btn-lan').addEventListener('click', () => go(lanInput.value));
    </script>
</body>
</html>`;

fs.writeFileSync(path.join(wwwDir, 'index.html'), launcherHtml, 'utf8');
console.log('[prepare-mobile] Built mobile/www launcher successfully.');
