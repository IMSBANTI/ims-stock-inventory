# IMS Inventory Manager — Windows Desktop Installer

This folder builds a standalone Windows `.exe` installer (`IMS-Inventory-Setup-2.0.0.exe`) for **IMS IT Asset & Inventory Manager**.

## Modes Supported Inside the Installed App
Switch anytime from the top menu bar → **Server Mode**:
1. **☁️ Cloud Sync Mode (Default)** — Connects to `https://ims-stock-inventory.onrender.com` so Windows PCs and phones share the live Neon PostgreSQL database in real time.
2. **💻 Standalone Local PC Mode (Offline)** — Runs 100% offline using a built-in local database saved inside `%APPDATA%\IMS Inventory Manager\local-inventory-db.json` (no internet or cloud account required).
3. **🌐 Custom Company Server URL** — Point the desktop app to any self-hosted Render, office LAN, or VPS URL.

## Rebuild the Windows `.exe` Installer
From the `desktop/` directory:

```powershell
npm.cmd install
npm.cmd run build:win
```

Output installer path:
`desktop/dist/IMS-Inventory-Setup-2.0.0.exe`
