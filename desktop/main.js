const { app, BrowserWindow, Menu, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const DEFAULT_CLOUD_URL = 'https://ims-stock-inventory.onrender.com';
const ALLOWED_STATE_KEYS = [
    'assets',
    'logs',
    'maintenance',
    'vendors',
    'categories',
    'departments',
    'dispatches',
    'customLogo',
    'theme'
];

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.csv': 'text/csv; charset=utf-8'
};

let mainWindow = null;
let settingsWindow = null;
let localServer = null;
let localServerPort = null;
let activeTargetUrl = '';
const localTokenSecret = crypto.randomBytes(32).toString('hex');

// ================= SINGLE INSTANCE LOCK =================
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });
}

// ================= PERSISTENT DESKTOP CONFIG =================
function getConfigPath() {
    return path.join(app.getPath('userData'), 'ims-desktop-config.json');
}

function getLocalDbPath() {
    return path.join(app.getPath('userData'), 'local-inventory-db.json');
}

function readConfig() {
    const defaults = { mode: 'cloud', cloudUrl: DEFAULT_CLOUD_URL, customUrl: '' };
    try {
        const raw = fs.readFileSync(getConfigPath(), 'utf8');
        return { ...defaults, ...JSON.parse(raw) };
    } catch (_e) {
        return defaults;
    }
}

function writeConfig(cfg) {
    const merged = { ...readConfig(), ...cfg };
    fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
    fs.writeFileSync(getConfigPath(), JSON.stringify(merged, null, 2), 'utf8');
    return merged;
}

// ================= BUILT-IN LOCAL OFFLINE SERVER =================
function readLocalDb() {
    try {
        const raw = fs.readFileSync(getLocalDbPath(), 'utf8');
        return JSON.parse(raw);
    } catch (_e) {
        return {};
    }
}

function writeLocalDb(dbObj) {
    fs.mkdirSync(path.dirname(getLocalDbPath()), { recursive: true });
    fs.writeFileSync(getLocalDbPath(), JSON.stringify(dbObj, null, 2), 'utf8');
}

function getLocalPasswords(db) {
    const stored = db.passwords || {};
    return {
        admin: stored.admin || 'queenbee',
        staff: stored.staff || 'ims'
    };
}

function signLocalToken(role) {
    const payload = Buffer.from(JSON.stringify({
        role,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    })).toString('base64url');
    const sig = crypto.createHmac('sha256', localTokenSecret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
}

function verifyLocalToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', localTokenSecret).update(payload).digest('base64url');
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!data.exp || Date.now() > data.exp) return null;
        return data;
    } catch (_e) {
        return null;
    }
}

function getBearerUser(req) {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return null;
    return verifyLocalToken(auth.slice(7).trim());
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk;
            if (body.length > 50 * 1024 * 1024) {
                reject(new Error('Payload too large'));
            }
        });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (_e) {
                resolve({});
            }
        });
        req.on('error', reject);
    });
}

function sendJson(res, statusCode, obj) {
    const data = JSON.stringify(obj);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(data)
    });
    res.end(data);
}

function ensureLocalServer() {
    if (localServer && localServerPort) {
        return Promise.resolve(`http://127.0.0.1:${localServerPort}`);
    }

    const webRoot = path.join(__dirname, 'web-bundle');

    return new Promise((resolve, reject) => {
        localServer = http.createServer(async (req, res) => {
            try {
                const reqUrl = new URL(req.url, 'http://127.0.0.1');
                const pathname = reqUrl.pathname;

                if (pathname === '/healthz') {
                    res.writeHead(200, { 'Content-Type': 'text/plain' });
                    return res.end('OK');
                }

                // Auth: Login
                if (pathname === '/api/auth/login' && req.method === 'POST') {
                    const body = await readJsonBody(req);
                    const username = String(body.username || '').trim().toLowerCase();
                    const password = String(body.password || '');
                    const db = readLocalDb();
                    const pwds = getLocalPasswords(db);

                    if (username === 'admin' && password === pwds.admin) {
                        return sendJson(res, 200, { success: true, role: 'admin', isAdmin: true, token: signLocalToken('admin') });
                    }
                    if ((username === 'staff' || username === 'user') && password === pwds.staff) {
                        return sendJson(res, 200, { success: true, role: 'staff', isAdmin: false, token: signLocalToken('staff') });
                    }
                    return sendJson(res, 401, { error: 'Invalid credentials.' });
                }

                // Auth: Verify
                if (pathname === '/api/auth/verify' && req.method === 'GET') {
                    const user = getBearerUser(req);
                    if (!user) return sendJson(res, 401, { valid: false });
                    return sendJson(res, 200, { valid: true, role: user.role, isAdmin: user.role === 'admin' });
                }

                // Auth: Change Passwords
                if (pathname === '/api/auth/passwords' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
                    const body = await readJsonBody(req);
                    const db = readLocalDb();
                    const pwds = getLocalPasswords(db);
                    if (body.admin && String(body.admin).trim().length >= 4) pwds.admin = String(body.admin).trim();
                    if (body.staff && String(body.staff).trim().length >= 3) pwds.staff = String(body.staff).trim();
                    db.passwords = pwds;
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true });
                }

                // DB: Load State
                if (pathname === '/api/db/state' && req.method === 'GET') {
                    const user = getBearerUser(req);
                    if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
                    const db = readLocalDb();
                    const safeState = {};
                    for (const k of ALLOWED_STATE_KEYS) {
                        if (db[k] !== undefined) safeState[k] = db[k];
                    }
                    return sendJson(res, 200, { connected: true, mode: 'local-desktop', state: safeState });
                }

                // DB: Save Key
                if (pathname.startsWith('/api/db/save/') && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
                    const key = decodeURIComponent(pathname.slice('/api/db/save/'.length));
                    if (!ALLOWED_STATE_KEYS.includes(key)) return sendJson(res, 400, { error: 'Invalid state key.' });
                    const body = await readJsonBody(req);
                    const db = readLocalDb();
                    db[key] = body.value;
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true });
                }

                // DB: Sync All
                if (pathname === '/api/db/sync-all' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required.' });
                    const body = await readJsonBody(req);
                    const db = readLocalDb();
                    for (const k of ALLOWED_STATE_KEYS) {
                        if (body[k] !== undefined) db[k] = body[k];
                    }
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, message: 'Saved to local desktop database.' });
                }

                // Static web-bundle file serving
                let relPath = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
                let filePath = path.resolve(webRoot, relPath);
                if (!filePath.startsWith(webRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
                    filePath = path.join(webRoot, 'index.html');
                }
                const ext = path.extname(filePath).toLowerCase();
                res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
                fs.createReadStream(filePath).pipe(res);
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Internal Local Server Error: ' + err.message);
            }
        });

        localServer.on('error', reject);
        localServer.listen(0, '127.0.0.1', () => {
            localServerPort = localServer.address().port;
            resolve(`http://127.0.0.1:${localServerPort}`);
        });
    });
}

// ================= CLOUD HEALTHCHECK HELPER =================
function pingServer(baseUrl, timeoutMs = 12000) {
    return new Promise((resolve) => {
        let target;
        try {
            target = new URL('/healthz', baseUrl);
        } catch (_e) {
            return resolve(false);
        }
        const client = target.protocol === 'https:' ? https : http;
        const req = client.get(target.toString(), { timeout: timeoutMs }, (res) => {
            res.resume();
            resolve(res.statusCode >= 200 && res.statusCode < 400);
        });
        req.on('timeout', () => { req.destroy(); resolve(false); });
        req.on('error', () => resolve(false));
    });
}

function sendSplashStatus(payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('desktop:status', payload);
    }
}

async function connectUsingConfig() {
    const cfg = readConfig();
    buildAppMenu();

    if (cfg.mode === 'local') {
        try {
            const localUrl = await ensureLocalServer();
            activeTargetUrl = localUrl;
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.setTitle('IMS Inventory Manager — Local Offline Mode');
                await mainWindow.loadURL(localUrl);
            }
        } catch (err) {
            dialog.showErrorBox('Local Mode Error', `Could not start built-in local server:\n${err.message}`);
        }
        return;
    }

    const targetUrl = (cfg.mode === 'custom' && cfg.customUrl) ? cfg.customUrl : (cfg.cloudUrl || DEFAULT_CLOUD_URL);
    activeTargetUrl = targetUrl;

    if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadFile(path.join(__dirname, 'splash.html'));
        sendSplashStatus({
            message: `Connecting to ${targetUrl.replace(/^https?:\/\//, '')}...`,
            detail: 'Waking up server & checking live database connection (may take 15–40s on first launch).',
            error: false
        });
    }

    // Retry up to 4 times (~45 seconds total) to absorb Render free-tier cold start
    for (let attempt = 1; attempt <= 4; attempt++) {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const ok = await pingServer(targetUrl, 12000);
        if (ok) {
            mainWindow.setTitle('IMS Inventory Manager — Cloud Sync');
            await mainWindow.loadURL(targetUrl);
            return;
        }
        if (attempt < 4) {
            sendSplashStatus({
                message: `Server waking up (attempt ${attempt + 1}/4)...`,
                detail: 'Still waiting for cloud server response. You can also switch to Offline Local Mode below.',
                error: false
            });
        }
    }

    sendSplashStatus({
        message: 'Unable to reach Cloud Server',
        detail: `Could not connect to ${targetUrl}. Check your internet connection, click Retry Cloud, or switch to Offline Local Mode.`,
        error: true
    });
}

// ================= WINDOWS & POPUP HANDLERS =================
function createMainWindow() {
    mainWindow = new BrowserWindow({
        width: 1360,
        height: 860,
        minWidth: 1024,
        minHeight: 680,
        title: 'IMS Inventory Manager',
        icon: path.join(__dirname, 'build', 'icon.png'),
        backgroundColor: '#0b1120',
        show: false,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        }
    });

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });

    // Support QR Label Printer, Delivery Challan, and Asset Handover Pass popups
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        // External http(s) links outside our own host open in default browser
        if (url && /^https?:\/\//i.test(url) && !url.startsWith(activeTargetUrl) && !url.startsWith('http://127.0.0.1')) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        // Blank / print preview popups open as printable child Electron windows
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {
                width: 960,
                height: 780,
                icon: path.join(__dirname, 'build', 'icon.png'),
                autoHideMenuBar: false,
                webPreferences: {
                    contextIsolation: true,
                    nodeIntegration: false
                }
            }
        };
    });

    mainWindow.webContents.on('did-create-window', (childWin) => {
        const printMenu = Menu.buildFromTemplate([
            {
                label: 'Print',
                submenu: [
                    { label: 'Print Document / Labels', accelerator: 'CmdOrCtrl+P', click: () => childWin.webContents.print({ silent: false, printBackground: true }) },
                    { type: 'separator' },
                    { role: 'close' }
                ]
            }
        ]);
        childWin.setMenu(printMenu);
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    connectUsingConfig();
}

function openSettingsDialog() {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.focus();
        return;
    }
    settingsWindow = new BrowserWindow({
        width: 500,
        height: 450,
        resizable: false,
        minimizable: false,
        maximizable: false,
        parent: mainWindow || undefined,
        modal: true,
        title: 'Server Mode Settings',
        icon: path.join(__dirname, 'build', 'icon.png'),
        backgroundColor: '#0f172a',
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        }
    });
    settingsWindow.setMenuBarVisibility(false);
    settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
    settingsWindow.on('closed', () => {
        settingsWindow = null;
    });
}

// ================= APPLICATION MENU =================
function buildAppMenu() {
    const cfg = readConfig();
    const template = [
        {
            label: 'File',
            submenu: [
                {
                    label: 'Print Current View',
                    accelerator: 'CmdOrCtrl+P',
                    click: () => {
                        const focused = BrowserWindow.getFocusedWindow();
                        if (focused) focused.webContents.print({ silent: false, printBackground: true });
                    }
                },
                {
                    label: 'Reload App',
                    accelerator: 'CmdOrCtrl+R',
                    click: () => {
                        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
                    }
                },
                { type: 'separator' },
                { role: 'quit', label: 'Exit IMS Inventory' }
            ]
        },
        {
            label: 'Server Mode',
            submenu: [
                {
                    label: '☁️ Cloud Sync Mode (IMS Live Server)',
                    type: 'radio',
                    checked: cfg.mode === 'cloud',
                    click: () => {
                        writeConfig({ mode: 'cloud' });
                        connectUsingConfig();
                    }
                },
                {
                    label: '💻 Standalone Local PC Mode (Offline)',
                    type: 'radio',
                    checked: cfg.mode === 'local',
                    click: () => {
                        writeConfig({ mode: 'local' });
                        connectUsingConfig();
                    }
                },
                {
                    label: '🌐 Custom Server URL...',
                    type: 'radio',
                    checked: cfg.mode === 'custom',
                    click: () => openSettingsDialog()
                },
                { type: 'separator' },
                {
                    label: '⚙️ Configure Server Settings...',
                    click: () => openSettingsDialog()
                },
                {
                    label: '📂 Open Local Data Folder',
                    click: () => shell.openPath(app.getPath('userData'))
                }
            ]
        },
        {
            label: 'Edit',
            submenu: [
                { role: 'undo' },
                { role: 'redo' },
                { type: 'separator' },
                { role: 'cut' },
                { role: 'copy' },
                { role: 'paste' },
                { role: 'selectAll' }
            ]
        },
        {
            label: 'View',
            submenu: [
                { role: 'zoomIn' },
                { role: 'zoomOut' },
                { role: 'resetZoom' },
                { type: 'separator' },
                { role: 'togglefullscreen' }
            ]
        },
        {
            label: 'Help',
            submenu: [
                {
                    label: 'Open Cloud Web App in Browser',
                    click: () => shell.openExternal(cfg.mode === 'custom' && cfg.customUrl ? cfg.customUrl : DEFAULT_CLOUD_URL)
                },
                {
                    label: 'About IMS Inventory Manager',
                    click: () => {
                        const c = readConfig();
                        const modeLabel = c.mode === 'local'
                            ? 'Standalone Local PC Mode (Offline Database)'
                            : (c.mode === 'custom' ? `Custom Server (${c.customUrl})` : `Cloud Sync (${DEFAULT_CLOUD_URL})`);
                        dialog.showMessageBox(mainWindow, {
                            type: 'info',
                            title: 'About IMS Inventory Manager',
                            message: 'IMS IT Asset & Inventory Manager',
                            detail: `Version: ${app.getVersion()}\nCompany: Integrated Marketing Services Ltd.\nCurrent Mode: ${modeLabel}\nLocal Data Folder: ${app.getPath('userData')}`
                        });
                    }
                }
            ]
        }
    ];

    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ================= IPC HANDLERS =================
ipcMain.handle('desktop:get-config', () => readConfig());

ipcMain.handle('desktop:save-config', (_evt, newCfg) => {
    const saved = writeConfig(newCfg);
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
    connectUsingConfig();
    return saved;
});

ipcMain.on('desktop:retry-connection', () => connectUsingConfig());

ipcMain.on('desktop:switch-to-local', () => {
    writeConfig({ mode: 'local' });
    connectUsingConfig();
});

ipcMain.on('desktop:open-settings', () => openSettingsDialog());

ipcMain.on('desktop:close-settings', () => {
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
});

// ================= APP LIFECYCLE =================
app.whenReady().then(() => {
    // Allow camera access for QR/barcode scanning inside the desktop app
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
        if (permission === 'media' || permission === 'clipboard-read' || permission === 'notifications') {
            callback(true);
        } else {
            callback(false);
        }
    });

    createMainWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
});

app.on('window-all-closed', () => {
    if (localServer) {
        try { localServer.close(); } catch (_e) {}
    }
    if (process.platform !== 'darwin') app.quit();
});
