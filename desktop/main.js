const { app, BrowserWindow, Menu, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const DEFAULT_CLOUD_URL = 'https://ims-stock-inventory.onrender.com';
const DEFAULT_COMPANY_SETTINGS = {
    companyName: 'Integrated Marketing Services Ltd.',
    shortName: 'IMS',
    subtitle: 'IT Asset & Storage Inventory',
    currencySymbol: '৳',
    currencyLocale: 'en-IN',
    address: 'Dhaka, Bangladesh',
    phone: '',
    email: ''
};

const VALID_COLLECTIONS = ['assets', 'vendors', 'maintenance', 'dispatches', 'bulkStock', 'transactions'];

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
let localServerBindMode = null; // 'local' or 'lan'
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
    const defaults = { mode: 'cloud', cloudUrl: DEFAULT_CLOUD_URL, customUrl: '', lanPort: 3000 };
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

function getLanUrls(port) {
    const urls = [];
    const interfaces = os.networkInterfaces();
    for (const devName in interfaces) {
        const iface = interfaces[devName] || [];
        for (const alias of iface) {
            if (alias.family === 'IPv4' && alias.address !== '127.0.0.1' && !alias.internal) {
                urls.push(`http://${alias.address}:${port}`);
            }
        }
    }
    return urls;
}

// ================= SECURITY HELPERS (SCRYPT + HMAC) =================
function hashPassword(plain) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain, storedHash) {
    if (!storedHash || typeof storedHash !== 'string') return false;
    if (storedHash.startsWith('scrypt$')) {
        const parts = storedHash.split('$');
        if (parts.length !== 3) return false;
        const derived = crypto.scryptSync(String(plain), parts[1], 64);
        const target = Buffer.from(parts[2], 'hex');
        if (derived.length !== target.length) return false;
        return crypto.timingSafeEqual(derived, target);
    }
    return String(plain) === storedHash;
}

function normalizeRole(role) {
    const r = String(role || '').toLowerCase();
    if (r === 'admin') return 'admin';
    if (r === 'storekeeper') return 'storekeeper';
    return 'viewer';
}

function signLocalToken(user) {
    const role = normalizeRole(user.role);
    const payload = Buffer.from(JSON.stringify({
        userId: user.id,
        username: user.username,
        fullName: user.fullName || user.username,
        role,
        exp: Date.now() + 30 * 24 * 60 * 60 * 1000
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
        data.role = normalizeRole(data.role);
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

// ================= BUILT-IN STAGE 3 LOCAL / LAN OFFICE SERVER =================
function createDefaultUsers() {
    const now = new Date().toISOString();
    return [
        { id: 'USR-ADMIN-1', username: 'admin', fullName: 'System Administrator', role: 'admin', passwordHash: hashPassword('queenbee'), active: true, createdAt: now },
        { id: 'USR-STORE-1', username: 'storekeeper', fullName: 'Storage House Operator', role: 'storekeeper', passwordHash: hashPassword('store'), active: true, createdAt: now },
        { id: 'USR-STAFF-1', username: 'staff', fullName: 'Office Staff Viewer', role: 'viewer', passwordHash: hashPassword('ims'), active: true, createdAt: now }
    ];
}

function readLocalDb() {
    let db = null;
    try {
        db = JSON.parse(fs.readFileSync(getLocalDbPath(), 'utf8'));
    } catch (_e) {
        db = {};
    }
    if (!Array.isArray(db.assets)) db.assets = [];
    if (!Array.isArray(db.vendors)) db.vendors = [];
    if (!Array.isArray(db.employees)) db.employees = [];
    if (!Array.isArray(db.maintenance)) db.maintenance = [];
    if (!Array.isArray(db.transactions)) db.transactions = [];
    if (!Array.isArray(db.dispatches)) db.dispatches = [];
    if (!Array.isArray(db.bulkStock)) db.bulkStock = [];
    if (!Array.isArray(db.categories) || db.categories.length === 0) {
        db.categories = ['Laptop', 'Computer', 'Printer', 'UPS', 'Accessory', 'Monitor', 'Scanner'];
    }
    if (!Array.isArray(db.departments) || db.departments.length === 0) {
        db.departments = ['IT Consultant', 'Studio', 'Human Resources', 'Finance & Accounts', 'IT', 'Operations', 'Business Development', 'Outsourcing', 'CLAN'];
    }
    if (!db.companySettings) db.companySettings = { ...DEFAULT_COMPANY_SETTINGS };
    if (!Array.isArray(db.users) || db.users.length === 0) {
        db.users = createDefaultUsers();
        writeLocalDb(db);
    }
    return db;
}

function writeLocalDb(dbObj) {
    const dbPath = getLocalDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const tmp = dbPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(dbObj, null, 2), 'utf8');
    fs.renameSync(tmp, dbPath);
}

function listSafeUsers(db) {
    return (db.users || []).map(u => ({
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        role: normalizeRole(u.role),
        active: u.active !== false,
        createdAt: u.createdAt
    }));
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk;
            if (body.length > 50 * 1024 * 1024) reject(new Error('Payload too large'));
        });
        req.on('end', () => {
            try { resolve(body ? JSON.parse(body) : {}); } catch (_e) { resolve({}); }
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

function stopLocalServer() {
    return new Promise((resolve) => {
        if (!localServer) return resolve();
        try {
            localServer.close(() => {
                localServer = null;
                localServerPort = null;
                localServerBindMode = null;
                resolve();
            });
        } catch (_e) {
            localServer = null;
            localServerPort = null;
            localServerBindMode = null;
            resolve();
        }
    });
}

async function ensureLocalServer(bindMode = 'local', preferredPort = 3000) {
    if (localServer && localServerPort && localServerBindMode === bindMode && (bindMode === 'local' || localServerPort === preferredPort)) {
        return `http://127.0.0.1:${localServerPort}`;
    }
    await stopLocalServer();

    const webRoot = path.join(__dirname, 'web-bundle');
    const host = bindMode === 'lan' ? '0.0.0.0' : '127.0.0.1';
    const listenPort = bindMode === 'lan' ? (Number(preferredPort) || 3000) : 0;

    return new Promise((resolve, reject) => {
        localServer = http.createServer(async (req, res) => {
            try {
                const reqUrl = new URL(req.url, 'http://127.0.0.1');
                const pathname = reqUrl.pathname;

                if (pathname === '/healthz') {
                    res.writeHead(200, { 'Content-Type': 'text/plain' });
                    return res.end('OK');
                }

                if (pathname === '/api/branding' && req.method === 'GET') {
                    const db = readLocalDb();
                    return sendJson(res, 200, { success: true, mode: 'local-server', companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...db.companySettings } });
                }

                if (pathname === '/api/db/status' && req.method === 'GET') {
                    const db = readLocalDb();
                    return sendJson(res, 200, {
                        connected: true,
                        mode: 'local-server',
                        storageLabel: bindMode === 'lan' ? 'Local Office LAN Server' : 'Standalone Local PC DB',
                        lanUrls: bindMode === 'lan' ? getLanUrls(localServerPort) : [],
                        port: localServerPort,
                        companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...db.companySettings }
                    });
                }

                // Auth: Login
                if (pathname === '/api/auth/login' && req.method === 'POST') {
                    const body = await readJsonBody(req);
                    const username = String(body.username || '').trim().toLowerCase();
                    const password = String(body.password || '').trim();
                    const db = readLocalDb();
                    const u = (db.users || []).find(x => String(x.username || '').toLowerCase() === username);
                    if (!u || u.active === false || !verifyPassword(password, u.passwordHash)) {
                        return sendJson(res, 401, { success: false, message: 'Invalid username or password.' });
                    }
                    const role = normalizeRole(u.role);
                    return sendJson(res, 200, {
                        success: true,
                        role,
                        user: { id: u.id, username: u.username, fullName: u.fullName, role },
                        token: signLocalToken(u)
                    });
                }

                // Auth: Verify
                if (pathname === '/api/auth/verify' && req.method === 'GET') {
                    const user = getBearerUser(req);
                    if (!user) return sendJson(res, 401, { valid: false });
                    return sendJson(res, 200, {
                        valid: true,
                        role: user.role,
                        user: { id: user.userId, username: user.username, fullName: user.fullName, role: user.role }
                    });
                }

                // Auth: Change Password
                if (pathname === '/api/auth/change-password' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { success: false, error: 'Admin access required.' });
                    const body = await readJsonBody(req);
                    const db = readLocalDb();
                    const adminUser = db.users.find(u => String(u.username).toLowerCase() === String(user.username).toLowerCase()) || db.users.find(u => u.role === 'admin');
                    if (!adminUser || !verifyPassword(body.currentPassword || '', adminUser.passwordHash)) {
                        return sendJson(res, 401, { success: false, error: 'Incorrect current Admin password.' });
                    }
                    if (body.newAdminPassword && String(body.newAdminPassword).length >= 4) adminUser.passwordHash = hashPassword(body.newAdminPassword);
                    if (body.newStaffPassword && String(body.newStaffPassword).length >= 4) {
                        const s = db.users.find(u => String(u.username).toLowerCase() === 'staff');
                        if (s) s.passwordHash = hashPassword(body.newStaffPassword);
                    }
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, message: 'Password updated locally.' });
                }

                // Multi-User CRUD (Admin only)
                if (pathname === '/api/users' && req.method === 'GET') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { success: false, error: 'Admin required.' });
                    return sendJson(res, 200, { success: true, users: listSafeUsers(readLocalDb()) });
                }

                if (pathname === '/api/users' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { success: false, error: 'Admin required.' });
                    const body = await readJsonBody(req);
                    const username = String(body.username || '').trim().toLowerCase();
                    const fullName = String(body.fullName || '').trim();
                    const password = String(body.password || '');
                    const role = normalizeRole(body.role);
                    if (!/^[a-z0-9._-]{3,32}$/.test(username) || !fullName || password.length < 4) {
                        return sendJson(res, 400, { success: false, error: 'Valid username, full name, and 4+ char password required.' });
                    }
                    const db = readLocalDb();
                    if (db.users.some(u => String(u.username).toLowerCase() === username)) {
                        return sendJson(res, 409, { success: false, error: `Username "${username}" already exists.` });
                    }
                    const newUser = {
                        id: 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
                        username, fullName, role,
                        passwordHash: hashPassword(password),
                        active: true,
                        createdAt: new Date().toISOString()
                    };
                    db.users.push(newUser);
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, user: { id: newUser.id, username, fullName, role, active: true } });
                }

                if (pathname.startsWith('/api/users/') && (req.method === 'PUT' || req.method === 'DELETE')) {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { success: false, error: 'Admin required.' });
                    const id = decodeURIComponent(pathname.slice('/api/users/'.length));
                    const db = readLocalDb();
                    const target = db.users.find(u => u.id === id);
                    if (!target) return sendJson(res, 404, { success: false, error: 'User not found.' });
                    const otherAdmins = db.users.filter(u => u.id !== id && normalizeRole(u.role) === 'admin' && u.active !== false);

                    if (req.method === 'DELETE') {
                        if (user.userId === id) return sendJson(res, 400, { success: false, error: 'Cannot delete yourself.' });
                        if (normalizeRole(target.role) === 'admin' && otherAdmins.length === 0) return sendJson(res, 400, { success: false, error: 'Cannot delete last active Admin.' });
                        db.users = db.users.filter(u => u.id !== id);
                        writeLocalDb(db);
                        return sendJson(res, 200, { success: true, users: listSafeUsers(db) });
                    }

                    const body = await readJsonBody(req);
                    const nextRole = body.role ? normalizeRole(body.role) : normalizeRole(target.role);
                    const nextActive = body.active !== undefined ? Boolean(body.active) : target.active !== false;
                    if (normalizeRole(target.role) === 'admin' && (nextRole !== 'admin' || !nextActive) && otherAdmins.length === 0) {
                        return sendJson(res, 400, { success: false, error: 'Cannot demote/disable last active Admin.' });
                    }
                    if (body.fullName) target.fullName = String(body.fullName).trim();
                    target.role = nextRole;
                    target.active = nextActive;
                    if (body.password && String(body.password).length >= 4) target.passwordHash = hashPassword(body.password);
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, users: listSafeUsers(db) });
                }

                // White-Label Settings
                if (pathname === '/api/settings/company' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || user.role !== 'admin') return sendJson(res, 403, { success: false, error: 'Admin required.' });
                    const body = await readJsonBody(req);
                    const db = readLocalDb();
                    db.companySettings = { ...DEFAULT_COMPANY_SETTINGS, ...body };
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, companySettings: db.companySettings });
                }

                // Atomic Dispatch Check-Out
                if (pathname === '/api/dispatch/checkout' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || (user.role !== 'admin' && user.role !== 'storekeeper')) return sendJson(res, 403, { success: false, error: 'Operator access required.' });
                    const { assetIds, eventName, handler, phone, expectedReturn, notes } = await readJsonBody(req);
                    const db = readLocalDb();
                    const todayCompact = new Date().toISOString().split('T')[0].replace(/-/g, '');
                    const challanNo = `DSP-${todayCompact}-${String(db.dispatches.length + 1).padStart(3, '0')}`;
                    const nowIso = new Date().toISOString();
                    const operatorLabel = `${user.fullName} (${user.role.toUpperCase()})`;

                    const dispatchItems = [];
                    const updatedAssets = [];
                    for (const rawId of (assetIds || [])) {
                        const asset = db.assets.find(a => String(a.id) === String(rawId));
                        if (!asset) return sendJson(res, 404, { success: false, error: `Asset ${rawId} not found.` });
                        if (asset.status === 'Dispatched') return sendJson(res, 409, { success: false, error: `Conflict: ${asset.tag} is already dispatched!` });
                        if (asset.status === 'Retired') return sendJson(res, 400, { success: false, error: `Cannot dispatch Retired asset: ${asset.tag}.` });
                        dispatchItems.push({ assetId: asset.id, tag: asset.tag, name: asset.name, serial: asset.serial || '', category: asset.category || '', previousStatus: asset.status, returned: false, returnedAt: null });
                    }
                    dispatchItems.forEach(di => {
                        const asset = db.assets.find(a => String(a.id) === String(di.assetId));
                        if (asset) { asset.status = 'Dispatched'; asset.activeDispatchId = challanNo; updatedAssets.push(asset); }
                    });
                    const newDispatch = { id: challanNo, createdAt: nowIso, eventName: String(eventName || '').trim(), handler: String(handler || '').trim(), phone: String(phone || '').trim(), expectedReturn: String(expectedReturn || '').trim(), notes: String(notes || '').trim(), status: 'Out', operator: operatorLabel, items: dispatchItems };
                    db.dispatches.unshift(newDispatch);
                    const tx = { id: 'TX-' + Date.now(), timestamp: nowIso, type: 'Status Change', assetTag: challanNo, assetName: `${dispatchItems.length} Dispatched Item(s)`, details: `Storage Check-Out to "${newDispatch.eventName}" via ${newDispatch.handler}.`, operator: operatorLabel };
                    db.transactions.unshift(tx);
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, dispatch: newDispatch, updatedAssets, transaction: tx });
                }

                // Atomic Dispatch Check-In
                if (pathname === '/api/dispatch/checkin' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || (user.role !== 'admin' && user.role !== 'storekeeper')) return sendJson(res, 403, { success: false, error: 'Operator access required.' });
                    const { dispatchId, assetTags, markAll } = await readJsonBody(req);
                    const db = readLocalDb();
                    const dsp = db.dispatches.find(d => d.id === String(dispatchId));
                    if (!dsp) return sendJson(res, 404, { success: false, error: 'Dispatch not found.' });
                    const tagsUpper = Array.isArray(assetTags) ? assetTags.map(t => String(t).trim().toUpperCase()) : [];
                    const nowIso = new Date().toISOString();
                    const operatorLabel = `${user.fullName} (${user.role.toUpperCase()})`;
                    const checkedIn = [];
                    const updatedAssets = [];
                    for (const item of dsp.items) {
                        if (item.returned) continue;
                        if (!markAll && !tagsUpper.includes(String(item.tag || '').toUpperCase())) continue;
                        item.returned = true; item.returnedAt = nowIso; item.checkedInBy = operatorLabel;
                        checkedIn.push(item);
                        const asset = db.assets.find(a => a.id === item.assetId || String(a.tag || '').toUpperCase() === String(item.tag || '').toUpperCase());
                        if (asset) { asset.status = asset.assignedUser ? 'Assigned' : 'Available'; delete asset.activeDispatchId; updatedAssets.push(asset); }
                    }
                    if (checkedIn.length === 0) return sendJson(res, 400, { success: false, error: 'No matching unreturned items.' });
                    const remaining = dsp.items.filter(i => !i.returned).length;
                    dsp.status = remaining === 0 ? 'Returned' : 'Partial Return';
                    const tx = { id: 'TX-' + Date.now(), timestamp: nowIso, type: 'Return', assetTag: checkedIn.length === 1 ? checkedIn[0].tag : dsp.id, assetName: checkedIn.length === 1 ? checkedIn[0].name : `${checkedIn.length} Returned Item(s)`, details: `Checked back into storage from ${dsp.id} (${dsp.eventName}).`, operator: operatorLabel };
                    db.transactions.unshift(tx);
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, dispatch: dsp, updatedAssets, transaction: tx });
                }

                // Atomic Bulk Stock Adjustment
                if (pathname === '/api/bulk/adjust' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || (user.role !== 'admin' && user.role !== 'storekeeper')) return sendJson(res, 403, { success: false, error: 'Operator access required.' });
                    const { id, action, quantity, eventName, handler, notes } = await readJsonBody(req);
                    const qty = parseInt(quantity, 10);
                    const db = readLocalDb();
                    const item = db.bulkStock.find(b => b.id === String(id));
                    if (!item || !Number.isFinite(qty) || qty <= 0) return sendJson(res, 400, { success: false, error: 'Invalid item or quantity.' });
                    if (action === 'in') { item.totalQty += qty; item.availableQty += qty; }
                    else if (action === 'out') { if (qty > item.availableQty) return sendJson(res, 400, { success: false, error: `Only ${item.availableQty} available.` }); item.availableQty -= qty; item.outQty = (item.outQty || 0) + qty; }
                    else if (action === 'return') { const r = Math.min(qty, item.outQty || qty); item.outQty = Math.max(0, (item.outQty || 0) - r); item.availableQty = Math.min(item.totalQty, item.availableQty + r); }
                    else if (action === 'damaged') { if (qty > item.availableQty) return sendJson(res, 400, { success: false, error: `Only ${item.availableQty} available.` }); item.availableQty -= qty; item.totalQty = Math.max(0, item.totalQty - qty); }
                    const tx = { id: 'TX-' + Date.now(), timestamp: new Date().toISOString(), type: action === 'return' ? 'Return' : 'Bulk Stock', assetTag: item.sku, assetName: `${item.name} (${qty} ${item.unit || 'pcs'})`, details: `${action.toUpperCase()} ${qty}${eventName ? ' • ' + eventName : ''}${handler ? ' • ' + handler : ''}${notes ? ' • ' + notes : ''}`, operator: `${user.fullName} (${user.role.toUpperCase()})` };
                    db.transactions.unshift(tx);
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, item, transaction: tx });
                }

                // Per-Record Upsert / Delete
                if (pathname.startsWith('/api/records/')) {
                    const parts = pathname.slice('/api/records/'.length).split('/');
                    const col = parts[0];
                    if (!VALID_COLLECTIONS.includes(col)) return sendJson(res, 400, { success: false, error: 'Invalid collection.' });
                    const user = getBearerUser(req);
                    if (parts[1] === 'upsert' && req.method === 'POST') {
                        if (!user || (user.role !== 'admin' && user.role !== 'storekeeper')) return sendJson(res, 403, { success: false, error: 'Operator required.' });
                        const rec = await readJsonBody(req);
                        const db = readLocalDb();
                        const idx = db[col].findIndex(r => String(r.id) === String(rec.id));
                        if (idx >= 0) db[col][idx] = rec; else db[col].unshift(rec);
                        writeLocalDb(db);
                        return sendJson(res, 200, { success: true, record: rec });
                    }
                    if (parts[1] && req.method === 'DELETE') {
                        if (!user || user.role !== 'admin') return sendJson(res, 403, { success: false, error: 'Admin required.' });
                        const delId = decodeURIComponent(parts[1]);
                        const db = readLocalDb();
                        db[col] = db[col].filter(r => String(r.id) !== delId);
                        writeLocalDb(db);
                        return sendJson(res, 200, { success: true });
                    }
                }

                // DB: Load State
                if (pathname === '/api/db/state' && req.method === 'GET') {
                    const user = getBearerUser(req);
                    if (!user) return sendJson(res, 401, { success: false, error: 'Authentication required.' });
                    const db = readLocalDb();
                    return sendJson(res, 200, {
                        success: true,
                        mode: 'local-server',
                        lanUrls: bindMode === 'lan' ? getLanUrls(localServerPort) : [],
                        data: {
                            assets: db.assets,
                            vendors: db.vendors,
                            employees: db.employees,
                            maintenance: db.maintenance,
                            transactions: db.transactions,
                            dispatches: db.dispatches,
                            bulkStock: db.bulkStock,
                            categories: db.categories,
                            departments: db.departments,
                            companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...db.companySettings }
                        }
                    });
                }

                // DB: Sync All
                if (pathname === '/api/db/sync-all' && req.method === 'POST') {
                    const user = getBearerUser(req);
                    if (!user || (user.role !== 'admin' && user.role !== 'storekeeper')) return sendJson(res, 403, { success: false, error: 'Operator access required.' });
                    const body = await readJsonBody(req);
                    const db = readLocalDb();
                    const keys = user.role === 'admin'
                        ? ['assets', 'vendors', 'employees', 'maintenance', 'transactions', 'categories', 'departments', 'dispatches', 'bulkStock', 'companySettings']
                        : ['assets', 'maintenance', 'transactions', 'dispatches', 'bulkStock'];
                    for (const k of keys) {
                        if (body[k] !== undefined) db[k] = body[k];
                    }
                    writeLocalDb(db);
                    return sendJson(res, 200, { success: true, message: 'Saved to Local Office Server Database.' });
                }

                // Static web-bundle serving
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
                res.end('Local Server Error: ' + err.message);
            }
        });

        localServer.on('error', reject);
        localServer.listen(listenPort, host, () => {
            localServerPort = localServer.address().port;
            localServerBindMode = bindMode;
            resolve(`http://127.0.0.1:${localServerPort}`);
        });
    });
}

// ================= CLOUD HEALTHCHECK HELPER =================
function pingServer(baseUrl, timeoutMs = 12000) {
    return new Promise((resolve) => {
        let target;
        try { target = new URL('/healthz', baseUrl); } catch (_e) { return resolve(false); }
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

    if (cfg.mode === 'local' || cfg.mode === 'lan') {
        try {
            const localUrl = await ensureLocalServer(cfg.mode, cfg.lanPort || 3000);
            activeTargetUrl = localUrl;
            if (mainWindow && !mainWindow.isDestroyed()) {
                const lanList = cfg.mode === 'lan' ? getLanUrls(localServerPort) : [];
                const titleSuffix = cfg.mode === 'lan' && lanList.length > 0
                    ? `Local Office Server (${lanList[0]})`
                    : (cfg.mode === 'lan' ? `Local Office Server (Port ${localServerPort})` : 'Standalone Offline Mode');
                mainWindow.setTitle(`IMS Inventory Manager — ${titleSuffix}`);
                await mainWindow.loadURL(localUrl);
            }
        } catch (err) {
            dialog.showErrorBox('Local Server Error', `Could not start built-in local server (Port ${cfg.lanPort || 3000} may be in use):\n${err.message}`);
            openSettingsDialog();
        }
        return;
    }

    await stopLocalServer();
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

    for (let attempt = 1; attempt <= 4; attempt++) {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const ok = await pingServer(targetUrl, 12000);
        if (ok) {
            mainWindow.setTitle(`IMS Inventory Manager — ${cfg.mode === 'custom' ? 'Custom Server' : 'Cloud Sync'}`);
            await mainWindow.loadURL(targetUrl);
            return;
        }
        if (attempt < 4) {
            sendSplashStatus({
                message: `Server waking up (attempt ${attempt + 1}/4)...`,
                detail: 'Still waiting for server response. You can also switch to Local Office Server below.',
                error: false
            });
        }
    }

    sendSplashStatus({
        message: 'Unable to reach Server',
        detail: `Could not connect to ${targetUrl}. Check internet/network, click Retry Cloud, or switch to Local Office Server Mode.`,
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

    mainWindow.once('ready-to-show', () => mainWindow.show());

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (url && /^https?:\/\//i.test(url) && !url.startsWith(activeTargetUrl) && !url.startsWith('http://127.0.0.1')) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {
                width: 960,
                height: 780,
                icon: path.join(__dirname, 'build', 'icon.png'),
                autoHideMenuBar: false,
                webPreferences: { contextIsolation: true, nodeIntegration: false }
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

    mainWindow.on('closed', () => { mainWindow = null; });
    connectUsingConfig();
}

function openSettingsDialog() {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.focus();
        return;
    }
    settingsWindow = new BrowserWindow({
        width: 530,
        height: 550,
        resizable: false,
        minimizable: false,
        maximizable: false,
        parent: mainWindow || undefined,
        modal: true,
        title: 'Server Mode Settings',
        icon: path.join(__dirname, 'build', 'icon.png'),
        backgroundColor: '#0f172a',
        autoHideMenuBar: true,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    settingsWindow.setMenuBarVisibility(false);
    settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
    settingsWindow.on('closed', () => { settingsWindow = null; });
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
                    click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload(); }
                },
                { type: 'separator' },
                { role: 'quit', label: 'Exit IMS Inventory' }
            ]
        },
        {
            label: 'Server Mode',
            submenu: [
                {
                    label: '☁️ Cloud Sync Mode (Neon Live Server)',
                    type: 'radio',
                    checked: cfg.mode === 'cloud',
                    click: () => { writeConfig({ mode: 'cloud' }); connectUsingConfig(); }
                },
                {
                    label: '🏢 Local Office Server (Shared on Wi-Fi / LAN)',
                    type: 'radio',
                    checked: cfg.mode === 'lan',
                    click: () => { writeConfig({ mode: 'lan' }); connectUsingConfig(); }
                },
                {
                    label: '💻 Standalone Local PC Mode (Private Offline)',
                    type: 'radio',
                    checked: cfg.mode === 'local',
                    click: () => { writeConfig({ mode: 'local' }); connectUsingConfig(); }
                },
                {
                    label: '🌐 Custom Server URL...',
                    type: 'radio',
                    checked: cfg.mode === 'custom',
                    click: () => openSettingsDialog()
                },
                { type: 'separator' },
                {
                    label: '📶 Show Office Wi-Fi / LAN Access URL',
                    click: () => {
                        if (localServerBindMode === 'lan' && localServerPort) {
                            const urls = getLanUrls(localServerPort);
                            dialog.showMessageBox(mainWindow, {
                                type: 'info',
                                title: 'Local Office LAN Server Active',
                                message: 'Other Office PCs & Phones on the same Wi-Fi can open:',
                                detail: (urls.length > 0 ? urls.join('\n') : `http://localhost:${localServerPort}`) + `\n\nDatabase File:\n${getLocalDbPath()}`
                            });
                        } else {
                            dialog.showMessageBox(mainWindow, {
                                type: 'info',
                                title: 'Not in Local Office LAN Mode',
                                message: 'Switch to "🏢 Local Office Server (Shared on Wi-Fi / LAN)" to let phones & other office PCs connect to this computer.'
                            });
                        }
                    }
                },
                { label: '⚙️ Configure Server Settings...', click: () => openSettingsDialog() },
                { label: '📂 Open Local Data Folder', click: () => shell.openPath(app.getPath('userData')) }
            ]
        },
        {
            label: 'Edit',
            submenu: [
                { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
                { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }
            ]
        },
        {
            label: 'View',
            submenu: [
                { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
                { type: 'separator' }, { role: 'togglefullscreen' }
            ]
        },
        {
            label: 'Help',
            submenu: [
                {
                    label: '🔄 Check for Desktop Updates...',
                    click: () => checkForDesktopUpdates(true)
                },
                {
                    label: 'Open Cloud Web App in Browser',
                    click: () => shell.openExternal(cfg.mode === 'custom' && cfg.customUrl ? cfg.customUrl : DEFAULT_CLOUD_URL)
                },
                {
                    label: 'About IMS Inventory Manager',
                    click: () => {
                        const c = readConfig();
                        const modeLabels = {
                            cloud: `Cloud Sync (${DEFAULT_CLOUD_URL})`,
                            lan: `Local Office Server (LAN Port ${c.lanPort || 3000})`,
                            local: 'Standalone Local PC Mode (Offline)',
                            custom: `Custom Server (${c.customUrl})`
                        };
                        dialog.showMessageBox(mainWindow, {
                            type: 'info',
                            title: 'About IMS Inventory Manager',
                            message: 'IMS IT Asset & Inventory Manager (Stage 4)',
                            detail: `Version: ${app.getVersion()}\nCurrent Mode: ${modeLabels[c.mode] || c.mode}\nLocal Data Folder: ${app.getPath('userData')}`
                        });
                    }
                }
            ]
        }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ================= GITHUB RELEASES UPDATE CHECKER =================
function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

function checkForDesktopUpdates(manual = false) {
    const req = https.get('https://api.github.com/repos/IMSBANTI/ims-stock-inventory/releases/latest', {
        headers: { 'User-Agent': 'IMS-Inventory-Desktop/' + app.getVersion() },
        timeout: 8000
    }, (res) => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => {
            if (res.statusCode !== 200) {
                if (manual) {
                    dialog.showMessageBox(mainWindow, {
                        type: 'info',
                        title: 'Desktop Updates',
                        message: `You are running IMS Inventory Manager v${app.getVersion()}.`,
                        detail: 'No newer desktop installer release is published yet. (Note: In Cloud Mode, web features update automatically!)'
                    });
                }
                return;
            }
            try {
                const rel = JSON.parse(body);
                const latestTag = rel.tag_name || '';
                if (compareSemver(latestTag, app.getVersion()) > 0) {
                    const exeAsset = (rel.assets || []).find(a => /\.exe$/i.test(a.name || ''));
                    const dlUrl = (exeAsset && exeAsset.browser_download_url) || rel.html_url;
                    dialog.showMessageBox(mainWindow, {
                        type: 'info',
                        title: 'Update Available',
                        message: `IMS Inventory Manager ${latestTag} is available!`,
                        detail: `Current version: v${app.getVersion()}\nNew version: ${latestTag}\n\nWould you like to open the download page?`,
                        buttons: ['Download Update', 'Later'],
                        defaultId: 0
                    }).then(r => {
                        if (r.response === 0 && dlUrl) shell.openExternal(dlUrl);
                    });
                } else if (manual) {
                    dialog.showMessageBox(mainWindow, {
                        type: 'info',
                        title: 'Up to Date',
                        message: `You have the latest version (v${app.getVersion()}).`
                    });
                }
            } catch {}
        });
    });
    req.on('error', () => {
        if (manual) {
            dialog.showMessageBox(mainWindow, {
                type: 'warning',
                title: 'Update Check Failed',
                message: 'Could not reach GitHub to check for updates. Check your internet connection.'
            });
        }
    });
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
ipcMain.on('desktop:switch-to-local', () => { writeConfig({ mode: 'local' }); connectUsingConfig(); });
ipcMain.on('desktop:switch-to-lan', () => { writeConfig({ mode: 'lan' }); connectUsingConfig(); });
ipcMain.on('desktop:open-settings', () => openSettingsDialog());
ipcMain.on('desktop:close-settings', () => { if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close(); });

// ================= APP LIFECYCLE =================
app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
        callback(permission === 'media' || permission === 'clipboard-read' || permission === 'notifications');
    });
    createMainWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
});

app.on('window-all-closed', () => {
    stopLocalServer();
    if (process.platform !== 'darwin') app.quit();
});
