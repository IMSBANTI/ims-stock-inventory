# IMS Inventory Manager — Windows Desktop Installer (v2.1.0)

This folder builds a standalone Windows `.exe` installer (`IMS-Inventory-Setup-2.1.0.exe`) for **IMS IT Asset & Inventory Manager**.

## 4 Connection Modes (Switch Anytime via Top Menu → `Server Mode`)
1. **☁️ Cloud Sync Mode (Default)** — Connects to `https://ims-stock-inventory.onrender.com` (Neon Relational PostgreSQL) so PCs & phones worldwide sync live.
2. **🏢 Local Office Server Mode (Shared on Office Wi-Fi / LAN)** — Turns this Windows PC into your office local server on Port `3000`. Phones & other office PCs on the same Wi-Fi connect to this PC's LAN IP (`http://<LAN-IP>:3000`) with full Multi-User RBAC, Dispatch, and Bulk Stock persistence — zero internet required.
3. **💻 Standalone Local PC Mode (Private Offline)** — Runs 100% offline only on this computer using `%APPDATA%\IMS Inventory Manager\local-inventory-db.json`.
4. **🌐 Custom Company Server URL** — Point this PC to another office PC running Local Office Server Mode or your own Render/VPS server.

## Rebuild the Windows `.exe` Installer
From the `desktop/` directory:

```powershell
npm.cmd install
npm.cmd run build:win
```

Output installer path:
`desktop/dist/IMS-Inventory-Setup-2.1.0.exe`
