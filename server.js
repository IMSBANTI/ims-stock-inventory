// IMS IT Asset & Inventory Manager - Stage 3 Dual-Mode Server
// Supports: Cloud Mode (Neon Relational PostgreSQL) & Local Office Server Mode (Persistent Local DB over LAN/Wi-Fi)

require('dotenv').config();
const express = require('express');
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { Pool } = require('pg');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

// ================= SECURITY: SCRYPT HASHING & HMAC TOKENS =================
const TOKEN_SECRET = process.env.SESSION_SECRET || crypto
    .createHash('sha256')
    .update((process.env.DATABASE_URL || 'ims-local-server-secret') + '::ims-auth-v3')
    .digest('hex');

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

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
        const [, salt, hexHash] = parts;
        const derived = crypto.scryptSync(String(plain), salt, 64);
        const target = Buffer.from(hexHash, 'hex');
        if (derived.length !== target.length) return false;
        return crypto.timingSafeEqual(derived, target);
    }
    // Legacy plaintext fallback (auto-upgraded on login)
    return String(plain) === storedHash;
}

function normalizeRole(role) {
    const r = String(role || '').toLowerCase();
    if (r === 'admin') return 'admin';
    if (r === 'storekeeper') return 'storekeeper';
    return 'viewer';
}

function createAuthToken(user) {
    const role = normalizeRole(user.role);
    const payload = Buffer.from(JSON.stringify({
        userId: user.id || user.username,
        username: user.username,
        fullName: user.fullName || user.username,
        role,
        exp: Date.now() + TOKEN_TTL_MS
    })).toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
}

function verifyTokenString(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
    }
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!data.role || !data.exp || Date.now() > data.exp) return null;
        data.role = normalizeRole(data.role);
        return data;
    } catch {
        return null;
    }
}

function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = verifyTokenString(token);
    if (!user) {
        return res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
    }
    req.user = user;
    next();
}

function requireOperator(req, res, next) {
    requireAuth(req, res, () => {
        if (req.user.role !== 'admin' && req.user.role !== 'storekeeper') {
            return res.status(403).json({ success: false, error: 'Admin or Storekeeper privileges required.' });
        }
        next();
    });
}

function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ success: false, error: 'Administrator privileges required.' });
        }
        next();
    });
}

// ================= DEFAULT SETTINGS & LAN DISCOVERY =================
const DEFAULT_COMPANY_SETTINGS = {
    companyName: 'Integrated Marketing Services Ltd.',
    shortName: 'IMS',
    subtitle: 'IT Asset & Storage Inventory',
    currencySymbol: '৳',
    currencyLocale: 'en-IN',
    address: 'Dhaka, Bangladesh',
    phone: '',
    email: '',
    logoDataUrl: ''
};

function getLanUrls(port = PORT) {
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

// ================= DUAL STORAGE BACKEND: NEON POSTGRESQL OR LOCAL FILE DB =================
const USE_CLOUD_DB = Boolean(process.env.DATABASE_URL) && String(process.env.STORAGE_MODE || '').toLowerCase() !== 'local';
const LOCAL_DB_PATH = process.env.LOCAL_DB_PATH || path.join(__dirname, 'data', 'ims-local-db.json');

let pool = null;
if (USE_CLOUD_DB) {
    try {
        pool = new Pool({
            connectionString: process.env.DATABASE_URL,
            ssl: { rejectUnauthorized: false },
            connectionTimeoutMillis: 15000,
            idleTimeoutMillis: 30000,
            max: 10
        });
        pool.on('error', (err) => {
            console.warn('[Neon PostgreSQL] Idle client disconnected (will auto-reconnect):', err.message);
        });
        console.log('[Neon PostgreSQL] Relational connection pool initialized.');
    } catch (err) {
        console.error('[Neon PostgreSQL] Pool init failed:', err.message);
    }
} else {
    console.log(`[Local Server] Running with persistent Local Office Database: ${LOCAL_DB_PATH}`);
}

process.on('unhandledRejection', (reason) => console.error('[Server] Unhandled Rejection:', reason));
process.on('uncaughtException', (err) => console.error('[Server] Uncaught Exception:', err.message));

function createDefaultUsers(adminPwd = 'queenbee', staffPwd = 'ims') {
    const now = new Date().toISOString();
    return [
        {
            id: 'USR-ADMIN-1',
            username: 'admin',
            fullName: 'System Administrator',
            role: 'admin',
            passwordHash: hashPassword(adminPwd),
            active: true,
            createdAt: now
        },
        {
            id: 'USR-STORE-1',
            username: 'storekeeper',
            fullName: 'Storage House Operator',
            role: 'storekeeper',
            passwordHash: hashPassword('store'),
            active: true,
            createdAt: now
        },
        {
            id: 'USR-STAFF-1',
            username: 'staff',
            fullName: 'Office Staff Viewer',
            role: 'viewer',
            passwordHash: hashPassword(staffPwd),
            active: true,
            createdAt: now
        }
    ];
}

function loadSeedJson() {
    try {
        const seedPath = path.join(__dirname, 'seed.json');
        if (fs.existsSync(seedPath)) {
            return JSON.parse(fs.readFileSync(seedPath, 'utf8'));
        }
    } catch (e) {
        console.warn('[Seed] Failed reading seed.json:', e.message);
    }
    return null;
}

// --- Local Persistent File Database Helpers ---
let localDbCache = null;

function getLocalDb() {
    if (localDbCache) return localDbCache;
    try {
        if (fs.existsSync(LOCAL_DB_PATH)) {
            localDbCache = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
            if (!Array.isArray(localDbCache.users) || localDbCache.users.length === 0) {
                localDbCache.users = createDefaultUsers();
                saveLocalDb();
            }
            if (!localDbCache.companySettings) {
                localDbCache.companySettings = { ...DEFAULT_COMPANY_SETTINGS };
                saveLocalDb();
            }
            if (!Array.isArray(localDbCache.bulkStock)) localDbCache.bulkStock = [];
            if (!Array.isArray(localDbCache.dispatches)) localDbCache.dispatches = [];
            return localDbCache;
        }
    } catch (e) {
        console.error('[Local DB] Error reading local database file:', e.message);
    }

    const seed = loadSeedJson() || {};
    localDbCache = {
        assets: Array.isArray(seed.assets) ? seed.assets : [],
        vendors: Array.isArray(seed.vendors) ? seed.vendors : [],
        employees: Array.isArray(seed.employees) ? seed.employees : [],
        maintenance: Array.isArray(seed.maintenance) ? seed.maintenance : [],
        transactions: Array.isArray(seed.transactions) ? seed.transactions : [],
        categories: Array.isArray(seed.categories) ? seed.categories : ['Desktop PC', 'Laptop', 'Monitor', 'Printer', 'Networking', 'Peripherals', 'Audio/Visual', 'Other'],
        departments: Array.isArray(seed.departments) ? seed.departments : ['IT & Systems', 'Management', 'Production', 'Operations', 'Finance & Accounts', 'Client Service', 'Creative', 'Human Resources'],
        dispatches: Array.isArray(seed.dispatches) ? seed.dispatches : [],
        bulkStock: [],
        companySettings: { ...DEFAULT_COMPANY_SETTINGS },
        users: createDefaultUsers(seed.adminPassword || 'queenbee', seed.staffPassword || 'ims')
    };
    saveLocalDb();
    return localDbCache;
}

function saveLocalDb() {
    if (!localDbCache) return;
    fs.mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });
    const tmpPath = LOCAL_DB_PATH + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(localDbCache, null, 2), 'utf8');
    fs.renameSync(tmpPath, LOCAL_DB_PATH);
}

// --- Relational PostgreSQL Schema & Auto-Migration ---
const COLLECTION_TABLE_MAP = {
    assets: 'ims_assets',
    vendors: 'ims_vendors',
    maintenance: 'ims_maintenance',
    dispatches: 'ims_dispatches',
    bulkStock: 'ims_bulk_stock',
    transactions: 'ims_transactions'
};

async function initDb() {
    if (!pool) {
        getLocalDb();
        return;
    }
    try {
        // Legacy table preserved for zero-downtime migration
        await pool.query(`
            CREATE TABLE IF NOT EXISTS ims_app_state (
                key VARCHAR(64) PRIMARY KEY,
                value JSONB NOT NULL,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
            );
        `);

        // Stage 3 Normalized Relational Tables (Concurrent-Safe Row-Level Operations)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS ims_assets (
                id TEXT PRIMARY KEY,
                tag TEXT,
                status TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
            CREATE INDEX IF NOT EXISTS idx_ims_assets_tag ON ims_assets (tag);

            CREATE TABLE IF NOT EXISTS ims_vendors (
                id TEXT PRIMARY KEY,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_maintenance (
                id TEXT PRIMARY KEY,
                asset_id TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_dispatches (
                id TEXT PRIMARY KEY,
                status TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_bulk_stock (
                id TEXT PRIMARY KEY,
                sku TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_transactions (
                id TEXT PRIMARY KEY,
                timestamp TIMESTAMPTZ DEFAULT NOW(),
                data JSONB NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ims_users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_settings (
                key TEXT PRIMARY KEY,
                value JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);

        // Check if v3 migration already ran
        const migRes = await pool.query(`SELECT value FROM ims_settings WHERE key = 'migrated_v3'`);
        if (migRes.rows.length === 0) {
            console.log('[Neon PostgreSQL] Running Stage 3 relational migration...');
            const legacyRows = await pool.query(`SELECT key, value FROM ims_app_state`);
            const legacy = {};
            legacyRows.rows.forEach(r => { legacy[r.key] = r.value; });

            const seed = loadSeedJson() || {};
            const sourceAssets = Array.isArray(legacy.assets) && legacy.assets.length > 0 ? legacy.assets : (seed.assets || []);
            const sourceVendors = Array.isArray(legacy.vendors) ? legacy.vendors : (seed.vendors || []);
            const sourceMaint = Array.isArray(legacy.maintenance) ? legacy.maintenance : (seed.maintenance || []);
            const sourceDispatches = Array.isArray(legacy.dispatches) ? legacy.dispatches : [];
            const sourceTx = Array.isArray(legacy.transactions) ? legacy.transactions : (seed.transactions || []);
            const sourceBulk = Array.isArray(legacy.bulkStock) ? legacy.bulkStock : [];

            const client = await pool.connect();
            try {
                await client.query('BEGIN');

                for (const a of sourceAssets) {
                    const id = String(a.id || a.tag || crypto.randomUUID());
                    await client.query(
                        `INSERT INTO ims_assets (id, tag, status, data, updated_at) VALUES ($1, $2, $3, $4, NOW())
                         ON CONFLICT (id) DO NOTHING`,
                        [id, a.tag || '', a.status || 'Available', JSON.stringify(a)]
                    );
                }
                for (const v of sourceVendors) {
                    const id = String(v.id || crypto.randomUUID());
                    await client.query(
                        `INSERT INTO ims_vendors (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO NOTHING`,
                        [id, JSON.stringify(v)]
                    );
                }
                for (const m of sourceMaint) {
                    const id = String(m.id || crypto.randomUUID());
                    await client.query(
                        `INSERT INTO ims_maintenance (id, asset_id, data, updated_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT (id) DO NOTHING`,
                        [id, m.assetId || '', JSON.stringify(m)]
                    );
                }
                for (const d of sourceDispatches) {
                    const id = String(d.id || crypto.randomUUID());
                    await client.query(
                        `INSERT INTO ims_dispatches (id, status, data, updated_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT (id) DO NOTHING`,
                        [id, d.status || 'Out', JSON.stringify(d)]
                    );
                }
                for (const b of sourceBulk) {
                    const id = String(b.id || crypto.randomUUID());
                    await client.query(
                        `INSERT INTO ims_bulk_stock (id, sku, data, updated_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT (id) DO NOTHING`,
                        [id, b.sku || '', JSON.stringify(b)]
                    );
                }
                for (const t of sourceTx) {
                    const id = String(t.id || crypto.randomUUID());
                    const ts = t.timestamp && !isNaN(Date.parse(t.timestamp)) ? new Date(t.timestamp) : new Date();
                    await client.query(
                        `INSERT INTO ims_transactions (id, timestamp, data) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
                        [id, ts, JSON.stringify(t)]
                    );
                }

                const settingEntries = {
                    employees: Array.isArray(legacy.employees) ? legacy.employees : (seed.employees || []),
                    categories: Array.isArray(legacy.categories) ? legacy.categories : (seed.categories || []),
                    departments: Array.isArray(legacy.departments) ? legacy.departments : (seed.departments || []),
                    companySettings: legacy.companySettings || DEFAULT_COMPANY_SETTINGS,
                    migrated_v3: true
                };
                for (const [k, v] of Object.entries(settingEntries)) {
                    await client.query(
                        `INSERT INTO ims_settings (key, value, updated_at) VALUES ($1, $2, NOW())
                         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
                        [k, JSON.stringify(v)]
                    );
                }

                // Seed multi-user table preserving existing Neon adminPassword / staffPassword
                const legacyAdminPwd = typeof legacy.adminPassword === 'string' ? legacy.adminPassword.replace(/^"|"$/g, '') : 'queenbee';
                const legacyStaffPwd = typeof legacy.staffPassword === 'string' ? legacy.staffPassword.replace(/^"|"$/g, '') : 'ims';
                const defaultUsers = createDefaultUsers(legacyAdminPwd || 'queenbee', legacyStaffPwd || 'ims');
                for (const u of defaultUsers) {
                    await client.query(
                        `INSERT INTO ims_users (id, username, full_name, role, password_hash, active, created_at)
                         VALUES ($1, $2, $3, $4, $5, $6, NOW())
                         ON CONFLICT (username) DO NOTHING`,
                        [u.id, u.username, u.fullName, u.role, u.passwordHash, u.active]
                    );
                }

                await client.query('COMMIT');
                console.log('[Neon PostgreSQL] Stage 3 relational migration completed successfully.');
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        }

        // Ensure at least one user exists
        const usrCount = await pool.query(`SELECT count(*) AS cnt FROM ims_users`);
        if (parseInt(usrCount.rows[0].cnt, 10) === 0) {
            for (const u of createDefaultUsers()) {
                await pool.query(
                    `INSERT INTO ims_users (id, username, full_name, role, password_hash, active)
                     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (username) DO NOTHING`,
                    [u.id, u.username, u.fullName, u.role, u.passwordHash, u.active]
                );
            }
        }
        console.log('[Neon PostgreSQL] Relational tables verified.');
    } catch (err) {
        console.error('[Neon PostgreSQL] Init error:', err.message);
    }
}

initDb();

// ================= DATA ACCESS LAYER (UNIFIED CLOUD + LOCAL) =================
async function getCompanySettings() {
    if (pool) {
        try {
            const { rows } = await pool.query(`SELECT value FROM ims_settings WHERE key = 'companySettings'`);
            if (rows.length > 0 && rows[0].value) {
                return { ...DEFAULT_COMPANY_SETTINGS, ...rows[0].value };
            }
        } catch (e) {
            console.warn('[Settings] Error reading companySettings:', e.message);
        }
        return { ...DEFAULT_COMPANY_SETTINGS };
    }
    const db = getLocalDb();
    return { ...DEFAULT_COMPANY_SETTINGS, ...(db.companySettings || {}) };
}

async function saveCompanySettings(settings) {
    const merged = { ...DEFAULT_COMPANY_SETTINGS, ...settings };
    if (pool) {
        await pool.query(
            `INSERT INTO ims_settings (key, value, updated_at) VALUES ('companySettings', $1, NOW())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
            [JSON.stringify(merged)]
        );
    } else {
        const db = getLocalDb();
        db.companySettings = merged;
        saveLocalDb();
    }
    return merged;
}

async function findUserByUsername(username) {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return null;
    if (pool) {
        const { rows } = await pool.query(
            `SELECT id, username, full_name, role, password_hash, active, created_at FROM ims_users WHERE LOWER(username) = $1 LIMIT 1`,
            [clean]
        );
        if (rows.length === 0) return null;
        const r = rows[0];
        return {
            id: r.id,
            username: r.username,
            fullName: r.full_name,
            role: normalizeRole(r.role),
            passwordHash: r.password_hash,
            active: r.active !== false,
            createdAt: r.created_at
        };
    }
    const db = getLocalDb();
    const u = (db.users || []).find(x => String(x.username || '').toLowerCase() === clean);
    return u ? { ...u, role: normalizeRole(u.role) } : null;
}

async function listUsersSafe() {
    if (pool) {
        const { rows } = await pool.query(
            `SELECT id, username, full_name, role, active, created_at FROM ims_users ORDER BY created_at ASC`
        );
        return rows.map(r => ({
            id: r.id,
            username: r.username,
            fullName: r.full_name,
            role: normalizeRole(r.role),
            active: r.active !== false,
            createdAt: r.created_at
        }));
    }
    const db = getLocalDb();
    return (db.users || []).map(u => ({
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        role: normalizeRole(u.role),
        active: u.active !== false,
        createdAt: u.createdAt
    }));
}

async function getFullStateData() {
    if (pool) {
        const [assetsR, vendorsR, maintR, dispR, bulkR, txR, setR] = await Promise.all([
            pool.query(`SELECT data FROM ims_assets ORDER BY updated_at DESC`),
            pool.query(`SELECT data FROM ims_vendors ORDER BY updated_at DESC`),
            pool.query(`SELECT data FROM ims_maintenance ORDER BY updated_at DESC`),
            pool.query(`SELECT data FROM ims_dispatches ORDER BY updated_at DESC`),
            pool.query(`SELECT data FROM ims_bulk_stock ORDER BY updated_at DESC`),
            pool.query(`SELECT data FROM ims_transactions ORDER BY timestamp DESC LIMIT 1000`),
            pool.query(`SELECT key, value FROM ims_settings WHERE key IN ('employees', 'categories', 'departments', 'companySettings')`)
        ]);
        const settingsMap = {};
        setR.rows.forEach(r => { settingsMap[r.key] = r.value; });

        return {
            assets: assetsR.rows.map(r => r.data),
            vendors: vendorsR.rows.map(r => r.data),
            maintenance: maintR.rows.map(r => r.data),
            dispatches: dispR.rows.map(r => r.data),
            bulkStock: bulkR.rows.map(r => r.data),
            transactions: txR.rows.map(r => r.data),
            employees: settingsMap.employees || [],
            categories: settingsMap.categories || [],
            departments: settingsMap.departments || [],
            companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(settingsMap.companySettings || {}) }
        };
    }

    const db = getLocalDb();
    return {
        assets: db.assets || [],
        vendors: db.vendors || [],
        maintenance: db.maintenance || [],
        dispatches: db.dispatches || [],
        bulkStock: db.bulkStock || [],
        transactions: db.transactions || [],
        employees: db.employees || [],
        categories: db.categories || [],
        departments: db.departments || [],
        companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(db.companySettings || {}) }
    };
}

async function upsertSingleRecord(collection, record) {
    if (!COLLECTION_TABLE_MAP[collection]) {
        throw new Error(`Unsupported collection: ${collection}`);
    }
    const id = String(record.id || crypto.randomUUID());
    record.id = id;

    if (pool) {
        if (collection === 'assets') {
            await pool.query(
                `INSERT INTO ims_assets (id, tag, status, data, updated_at) VALUES ($1, $2, $3, $4, NOW())
                 ON CONFLICT (id) DO UPDATE SET tag = EXCLUDED.tag, status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW()`,
                [id, record.tag || '', record.status || 'Available', JSON.stringify(record)]
            );
        } else if (collection === 'vendors') {
            await pool.query(
                `INSERT INTO ims_vendors (id, data, updated_at) VALUES ($1, $2, NOW())
                 ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
                [id, JSON.stringify(record)]
            );
        } else if (collection === 'maintenance') {
            await pool.query(
                `INSERT INTO ims_maintenance (id, asset_id, data, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (id) DO UPDATE SET asset_id = EXCLUDED.asset_id, data = EXCLUDED.data, updated_at = NOW()`,
                [id, record.assetId || '', JSON.stringify(record)]
            );
        } else if (collection === 'dispatches') {
            await pool.query(
                `INSERT INTO ims_dispatches (id, status, data, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW()`,
                [id, record.status || 'Out', JSON.stringify(record)]
            );
        } else if (collection === 'bulkStock') {
            await pool.query(
                `INSERT INTO ims_bulk_stock (id, sku, data, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (id) DO UPDATE SET sku = EXCLUDED.sku, data = EXCLUDED.data, updated_at = NOW()`,
                [id, record.sku || '', JSON.stringify(record)]
            );
        } else if (collection === 'transactions') {
            const ts = record.timestamp && !isNaN(Date.parse(record.timestamp)) ? new Date(record.timestamp) : new Date();
            await pool.query(
                `INSERT INTO ims_transactions (id, timestamp, data) VALUES ($1, $2, $3)
                 ON CONFLICT (id) DO UPDATE SET timestamp = EXCLUDED.timestamp, data = EXCLUDED.data`,
                [id, ts, JSON.stringify(record)]
            );
        }
        return record;
    }

    const db = getLocalDb();
    if (!Array.isArray(db[collection])) db[collection] = [];
    const idx = db[collection].findIndex(r => String(r.id) === id);
    if (idx >= 0) {
        db[collection][idx] = record;
    } else {
        db[collection].unshift(record);
    }
    saveLocalDb();
    return record;
}

async function deleteSingleRecord(collection, id) {
    const table = COLLECTION_TABLE_MAP[collection];
    if (!table) throw new Error(`Unsupported collection: ${collection}`);

    if (pool) {
        await pool.query(`DELETE FROM ${table} WHERE id = $1`, [String(id)]);
        return;
    }
    const db = getLocalDb();
    if (Array.isArray(db[collection])) {
        db[collection] = db[collection].filter(r => String(r.id) !== String(id));
        saveLocalDb();
    }
}

// ================= PUBLIC ENDPOINTS =================
app.get('/healthz', (req, res) => res.status(200).send('OK'));

app.get('/api/branding', async (req, res) => {
    const companySettings = await getCompanySettings();
    res.json({
        success: true,
        mode: pool ? 'neon-postgresql' : 'local-server',
        companySettings
    });
});

app.get('/api/db/status', async (req, res) => {
    const lanUrls = getLanUrls(PORT);
    const companySettings = await getCompanySettings();
    if (!pool) {
        return res.json({
            connected: true,
            mode: 'local-server',
            storageLabel: 'Local Office Server DB',
            lanUrls,
            port: PORT,
            companySettings
        });
    }
    try {
        const result = await pool.query('SELECT NOW() as now');
        return res.json({
            connected: true,
            mode: 'neon-postgresql',
            storageLabel: 'Neon PostgreSQL Cloud (Relational)',
            serverTime: result.rows[0].now,
            lanUrls,
            port: PORT,
            companySettings
        });
    } catch (e) {
        return res.json({ connected: false, mode: 'neon-postgresql', error: 'Database temporarily unavailable', lanUrls });
    }
});

// ================= AUTHENTICATION & MULTI-USER RBAC =================
app.post('/api/auth/login', async (req, res) => {
    const cleanUser = String(req.body.username || '').trim().toLowerCase();
    const cleanPass = String(req.body.password || '').trim();

    if (!cleanUser || !cleanPass) {
        return res.status(400).json({ success: false, message: 'Username and password are required.' });
    }

    try {
        const user = await findUserByUsername(cleanUser);
        if (!user || !user.active || !verifyPassword(cleanPass, user.passwordHash)) {
            return res.status(401).json({ success: false, message: 'Invalid username or password.' });
        }

        // Auto-upgrade legacy plaintext password hash to scrypt on login
        if (!String(user.passwordHash).startsWith('scrypt$')) {
            const newHash = hashPassword(cleanPass);
            if (pool) {
                await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE id = $2`, [newHash, user.id]);
            } else {
                const db = getLocalDb();
                const uObj = (db.users || []).find(x => x.id === user.id);
                if (uObj) { uObj.passwordHash = newHash; saveLocalDb(); }
            }
        }

        const token = createAuthToken(user);
        return res.json({
            success: true,
            role: user.role,
            user: {
                id: user.id,
                username: user.username,
                fullName: user.fullName,
                role: user.role
            },
            token
        });
    } catch (e) {
        console.error('[Auth] Login error:', e.message);
        return res.status(500).json({ success: false, message: 'Server error during sign in.' });
    }
});

app.get('/api/auth/verify', requireAuth, (req, res) => {
    res.json({
        valid: true,
        role: req.user.role,
        user: {
            id: req.user.userId,
            username: req.user.username,
            fullName: req.user.fullName,
            role: req.user.role
        }
    });
});

// Change Password (supports legacy admin/staff fields AND updating current admin password)
app.post('/api/auth/change-password', requireAdmin, async (req, res) => {
    const { currentPassword, newAdminPassword, newStaffPassword } = req.body || {};
    const adminUser = await findUserByUsername(req.user.username) || await findUserByUsername('admin');

    if (!adminUser || !currentPassword || !verifyPassword(currentPassword, adminUser.passwordHash)) {
        return res.status(401).json({ success: false, error: 'Incorrect current Admin password.' });
    }
    if (newAdminPassword && String(newAdminPassword).length < 4) {
        return res.status(400).json({ success: false, error: 'New Admin password must be at least 4 characters.' });
    }
    if (newStaffPassword && String(newStaffPassword).length < 4) {
        return res.status(400).json({ success: false, error: 'New Staff password must be at least 4 characters.' });
    }

    try {
        if (pool) {
            if (newAdminPassword) {
                await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE id = $2`, [hashPassword(newAdminPassword), adminUser.id]);
            }
            if (newStaffPassword) {
                await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE LOWER(username) = 'staff'`, [hashPassword(newStaffPassword)]);
            }
        } else {
            const db = getLocalDb();
            if (newAdminPassword) {
                const a = db.users.find(u => u.id === adminUser.id);
                if (a) a.passwordHash = hashPassword(newAdminPassword);
            }
            if (newStaffPassword) {
                const s = db.users.find(u => String(u.username).toLowerCase() === 'staff');
                if (s) s.passwordHash = hashPassword(newStaffPassword);
            }
            saveLocalDb();
        }
        return res.json({ success: true, message: 'Password updated successfully!' });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

// Multi-User Management CRUD (Admin Only)
app.get('/api/users', requireAdmin, async (req, res) => {
    try {
        const users = await listUsersSafe();
        res.json({ success: true, users });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.post('/api/users', requireAdmin, async (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    const fullName = String(req.body.fullName || '').trim();
    const password = String(req.body.password || '');
    const role = normalizeRole(req.body.role);

    if (!username || !/^[a-z0-9._-]{3,32}$/.test(username)) {
        return res.status(400).json({ success: false, error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' });
    }
    if (!fullName) {
        return res.status(400).json({ success: false, error: 'Full Name is required.' });
    }
    if (password.length < 4) {
        return res.status(400).json({ success: false, error: 'Password must be at least 4 characters.' });
    }

    try {
        const existing = await findUserByUsername(username);
        if (existing) {
            return res.status(409).json({ success: false, error: `Username "${username}" already exists.` });
        }

        const newUser = {
            id: 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
            username,
            fullName,
            role,
            passwordHash: hashPassword(password),
            active: true,
            createdAt: new Date().toISOString()
        };

        if (pool) {
            await pool.query(
                `INSERT INTO ims_users (id, username, full_name, role, password_hash, active, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
                [newUser.id, newUser.username, newUser.fullName, newUser.role, newUser.passwordHash, true]
            );
        } else {
            const db = getLocalDb();
            db.users.push(newUser);
            saveLocalDb();
        }

        res.json({
            success: true,
            user: { id: newUser.id, username: newUser.username, fullName: newUser.fullName, role: newUser.role, active: true, createdAt: newUser.createdAt }
        });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.put('/api/users/:id', requireAdmin, async (req, res) => {
    const id = String(req.params.id);
    const { fullName, role, active, password } = req.body || {};

    try {
        const allUsers = await listUsersSafe();
        const target = allUsers.find(u => u.id === id);
        if (!target) return res.status(404).json({ success: false, error: 'User not found.' });

        const nextRole = role ? normalizeRole(role) : target.role;
        const nextActive = active !== undefined ? Boolean(active) : target.active;

        // Prevent removing the last active Admin
        const otherActiveAdmins = allUsers.filter(u => u.id !== id && u.role === 'admin' && u.active);
        if (target.role === 'admin' && (nextRole !== 'admin' || !nextActive) && otherActiveAdmins.length === 0) {
            return res.status(400).json({ success: false, error: 'Cannot demote or disable the last active Administrator.' });
        }

        if (password && String(password).length < 4) {
            return res.status(400).json({ success: false, error: 'New password must be at least 4 characters.' });
        }

        if (pool) {
            await pool.query(
                `UPDATE ims_users SET full_name = $1, role = $2, active = $3 WHERE id = $4`,
                [fullName ? String(fullName).trim() : target.fullName, nextRole, nextActive, id]
            );
            if (password) {
                await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE id = $2`, [hashPassword(password), id]);
            }
        } else {
            const db = getLocalDb();
            const u = db.users.find(x => x.id === id);
            if (u) {
                if (fullName) u.fullName = String(fullName).trim();
                u.role = nextRole;
                u.active = nextActive;
                if (password) u.passwordHash = hashPassword(password);
                saveLocalDb();
            }
        }

        res.json({ success: true, users: await listUsersSafe() });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.delete('/api/users/:id', requireAdmin, async (req, res) => {
    const id = String(req.params.id);
    if (req.user.userId === id) {
        return res.status(400).json({ success: false, error: 'You cannot delete your own currently signed-in account.' });
    }
    try {
        const allUsers = await listUsersSafe();
        const target = allUsers.find(u => u.id === id);
        if (!target) return res.status(404).json({ success: false, error: 'User not found.' });

        const otherActiveAdmins = allUsers.filter(u => u.id !== id && u.role === 'admin' && u.active);
        if (target.role === 'admin' && otherActiveAdmins.length === 0) {
            return res.status(400).json({ success: false, error: 'Cannot delete the last active Administrator.' });
        }

        if (pool) {
            await pool.query(`DELETE FROM ims_users WHERE id = $1`, [id]);
        } else {
            const db = getLocalDb();
            db.users = db.users.filter(x => x.id !== id);
            saveLocalDb();
        }
        res.json({ success: true, users: await listUsersSafe() });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// ================= WHITE-LABEL COMPANY SETTINGS API =================
app.post('/api/settings/company', requireAdmin, async (req, res) => {
    try {
        const rawLogo = typeof req.body.logoDataUrl === 'string' ? req.body.logoDataUrl.trim() : undefined;
        if (rawLogo && rawLogo.length > 900000) {
            return res.status(400).json({ success: false, error: 'Logo image is too large (max ~500KB).' });
        }
        const current = await getCompanySettings();
        const saved = await saveCompanySettings({
            companyName: String(req.body.companyName || '').trim() || DEFAULT_COMPANY_SETTINGS.companyName,
            shortName: String(req.body.shortName || '').trim() || DEFAULT_COMPANY_SETTINGS.shortName,
            subtitle: String(req.body.subtitle || '').trim() || DEFAULT_COMPANY_SETTINGS.subtitle,
            currencySymbol: String(req.body.currencySymbol || '').trim() || DEFAULT_COMPANY_SETTINGS.currencySymbol,
            currencyLocale: String(req.body.currencyLocale || '').trim() || DEFAULT_COMPANY_SETTINGS.currencyLocale,
            address: String(req.body.address || '').trim(),
            phone: String(req.body.phone || '').trim(),
            email: String(req.body.email || '').trim(),
            logoDataUrl: rawLogo !== undefined ? rawLogo : (current.logoDataUrl || '')
        });
        res.json({ success: true, companySettings: saved });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// ================= CONCURRENT-SAFE ATOMIC DISPATCH & BULK STOCK ENDPOINTS =================
app.post('/api/dispatch/checkout', requireOperator, async (req, res) => {
    const { assetIds, eventName, handler, phone, expectedReturn, notes } = req.body || {};
    if (!Array.isArray(assetIds) || assetIds.length === 0) {
        return res.status(400).json({ success: false, error: 'At least one asset must be scanned for dispatch.' });
    }
    if (!String(eventName || '').trim() || !String(handler || '').trim()) {
        return res.status(400).json({ success: false, error: 'Event/Venue and Receiver/Handler are required.' });
    }

    const operatorLabel = `${req.user.fullName} (${req.user.role.toUpperCase()})`;
    const todayCompact = new Date().toISOString().split('T')[0].replace(/-/g, '');
    const nowIso = new Date().toISOString();

    if (pool) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows: assetRows } = await client.query(
                `SELECT id, data FROM ims_assets WHERE id = ANY($1::text[]) FOR UPDATE`,
                [assetIds.map(String)]
            );
            const assetMap = new Map(assetRows.map(r => [r.id, r.data]));

            const { rows: cntRows } = await client.query(`SELECT count(*) AS cnt FROM ims_dispatches`);
            const seq = String(parseInt(cntRows[0].cnt, 10) + 1).padStart(3, '0');
            const challanNo = `DSP-${todayCompact}-${seq}`;

            const dispatchItems = [];
            const updatedAssets = [];

            for (const rawId of assetIds) {
                const asset = assetMap.get(String(rawId));
                if (!asset) {
                    await client.query('ROLLBACK');
                    return res.status(404).json({ success: false, error: `Asset ${rawId} not found in database.` });
                }
                if (asset.status === 'Dispatched') {
                    await client.query('ROLLBACK');
                    return res.status(409).json({ success: false, error: `Conflict: ${asset.tag} (${asset.name}) was already dispatched by another operator!` });
                }
                if (asset.status === 'Retired') {
                    await client.query('ROLLBACK');
                    return res.status(400).json({ success: false, error: `Cannot dispatch Retired asset: ${asset.tag}.` });
                }
                dispatchItems.push({
                    assetId: asset.id,
                    tag: asset.tag,
                    name: asset.name,
                    serial: asset.serial || '',
                    category: asset.category || '',
                    previousStatus: asset.status,
                    returned: false,
                    returnedAt: null
                });
                asset.status = 'Dispatched';
                asset.activeDispatchId = challanNo;
                updatedAssets.push(asset);
                await client.query(
                    `UPDATE ims_assets SET status = 'Dispatched', data = $1, updated_at = NOW() WHERE id = $2`,
                    [JSON.stringify(asset), asset.id]
                );
            }

            const newDispatch = {
                id: challanNo,
                createdAt: nowIso,
                eventName: String(eventName).trim(),
                handler: String(handler).trim(),
                phone: String(phone || '').trim(),
                expectedReturn: String(expectedReturn || '').trim(),
                notes: String(notes || '').trim(),
                status: 'Out',
                operator: operatorLabel,
                items: dispatchItems
            };

            await client.query(
                `INSERT INTO ims_dispatches (id, status, data, updated_at) VALUES ($1, 'Out', $2, NOW())`,
                [challanNo, JSON.stringify(newDispatch)]
            );

            const tx = {
                id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
                timestamp: nowIso,
                type: 'Status Change',
                assetTag: challanNo,
                assetName: `${dispatchItems.length} Dispatched Item(s)`,
                details: `Storage House Check-Out to "${newDispatch.eventName}" via ${newDispatch.handler}. Tags: ${dispatchItems.map(i => i.tag).join(', ')}`,
                operator: operatorLabel
            };
            await client.query(
                `INSERT INTO ims_transactions (id, timestamp, data) VALUES ($1, NOW(), $2)`,
                [tx.id, JSON.stringify(tx)]
            );

            await client.query('COMMIT');
            return res.json({ success: true, dispatch: newDispatch, updatedAssets, transaction: tx });
        } catch (e) {
            await client.query('ROLLBACK');
            return res.status(500).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    }

    // Local Server Mode atomic checkout
    const db = getLocalDb();
    const seq = String((db.dispatches || []).length + 1).padStart(3, '0');
    const challanNo = `DSP-${todayCompact}-${seq}`;
    const dispatchItems = [];
    const updatedAssets = [];

    for (const rawId of assetIds) {
        const asset = (db.assets || []).find(a => String(a.id) === String(rawId));
        if (!asset) return res.status(404).json({ success: false, error: `Asset ${rawId} not found.` });
        if (asset.status === 'Dispatched') {
            return res.status(409).json({ success: false, error: `Conflict: ${asset.tag} was already dispatched!` });
        }
        if (asset.status === 'Retired') {
            return res.status(400).json({ success: false, error: `Cannot dispatch Retired asset: ${asset.tag}.` });
        }
        dispatchItems.push({
            assetId: asset.id,
            tag: asset.tag,
            name: asset.name,
            serial: asset.serial || '',
            category: asset.category || '',
            previousStatus: asset.status,
            returned: false,
            returnedAt: null
        });
    }

    dispatchItems.forEach(di => {
        const asset = db.assets.find(a => String(a.id) === String(di.assetId));
        if (asset) {
            asset.status = 'Dispatched';
            asset.activeDispatchId = challanNo;
            updatedAssets.push(asset);
        }
    });

    const newDispatch = {
        id: challanNo,
        createdAt: nowIso,
        eventName: String(eventName).trim(),
        handler: String(handler).trim(),
        phone: String(phone || '').trim(),
        expectedReturn: String(expectedReturn || '').trim(),
        notes: String(notes || '').trim(),
        status: 'Out',
        operator: operatorLabel,
        items: dispatchItems
    };
    db.dispatches.unshift(newDispatch);

    const tx = {
        id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
        timestamp: nowIso,
        type: 'Status Change',
        assetTag: challanNo,
        assetName: `${dispatchItems.length} Dispatched Item(s)`,
        details: `Storage House Check-Out to "${newDispatch.eventName}" via ${newDispatch.handler}. Tags: ${dispatchItems.map(i => i.tag).join(', ')}`,
        operator: operatorLabel
    };
    db.transactions.unshift(tx);
    saveLocalDb();

    return res.json({ success: true, dispatch: newDispatch, updatedAssets, transaction: tx });
});

app.post('/api/dispatch/checkin', requireOperator, async (req, res) => {
    const { dispatchId, assetTags, markAll } = req.body || {};
    if (!dispatchId) return res.status(400).json({ success: false, error: 'dispatchId is required.' });

    const operatorLabel = `${req.user.fullName} (${req.user.role.toUpperCase()})`;
    const nowIso = new Date().toISOString();
    const tagsUpper = Array.isArray(assetTags) ? assetTags.map(t => String(t).trim().toUpperCase()) : [];

    if (pool) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows } = await client.query(`SELECT data FROM ims_dispatches WHERE id = $1 FOR UPDATE`, [String(dispatchId)]);
            if (rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, error: 'Dispatch not found.' });
            }
            const dsp = rows[0].data;
            const checkedInItems = [];
            const updatedAssets = [];

            for (const item of dsp.items) {
                if (item.returned) continue;
                const match = Boolean(markAll) || tagsUpper.includes(String(item.tag || '').toUpperCase());
                if (!match) continue;

                item.returned = true;
                item.returnedAt = nowIso;
                item.checkedInBy = operatorLabel;
                checkedInItems.push(item);

                const { rows: aRows } = await client.query(
                    `SELECT id, data FROM ims_assets WHERE id = $1 OR UPPER(tag) = UPPER($2) FOR UPDATE`,
                    [String(item.assetId || ''), String(item.tag || '')]
                );
                if (aRows.length > 0) {
                    const asset = aRows[0].data;
                    asset.status = asset.assignedUser ? 'Assigned' : 'Available';
                    delete asset.activeDispatchId;
                    updatedAssets.push(asset);
                    await client.query(
                        `UPDATE ims_assets SET status = $1, data = $2, updated_at = NOW() WHERE id = $3`,
                        [asset.status, JSON.stringify(asset), aRows[0].id]
                    );
                }
            }

            if (checkedInItems.length === 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ success: false, error: 'No unreturned matching items to check in.' });
            }

            const remaining = dsp.items.filter(i => !i.returned).length;
            dsp.status = remaining === 0 ? 'Returned' : 'Partial Return';

            await client.query(
                `UPDATE ims_dispatches SET status = $1, data = $2, updated_at = NOW() WHERE id = $3`,
                [dsp.status, JSON.stringify(dsp), dsp.id]
            );

            const tx = {
                id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
                timestamp: nowIso,
                type: 'Return',
                assetTag: checkedInItems.length === 1 ? checkedInItems[0].tag : dsp.id,
                assetName: checkedInItems.length === 1 ? checkedInItems[0].name : `${checkedInItems.length} Returned Item(s)`,
                details: `Checked back into storage from ${dsp.id} (${dsp.eventName}). Remaining out: ${remaining}.`,
                operator: operatorLabel
            };
            await client.query(`INSERT INTO ims_transactions (id, timestamp, data) VALUES ($1, NOW(), $2)`, [tx.id, JSON.stringify(tx)]);

            await client.query('COMMIT');
            return res.json({ success: true, dispatch: dsp, updatedAssets, transaction: tx, checkedInCount: checkedInItems.length });
        } catch (e) {
            await client.query('ROLLBACK');
            return res.status(500).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    }

    // Local Server Mode atomic checkin
    const db = getLocalDb();
    const dsp = (db.dispatches || []).find(d => d.id === String(dispatchId));
    if (!dsp) return res.status(404).json({ success: false, error: 'Dispatch not found.' });

    const checkedInItems = [];
    const updatedAssets = [];
    for (const item of dsp.items) {
        if (item.returned) continue;
        const match = Boolean(markAll) || tagsUpper.includes(String(item.tag || '').toUpperCase());
        if (!match) continue;
        item.returned = true;
        item.returnedAt = nowIso;
        item.checkedInBy = operatorLabel;
        checkedInItems.push(item);

        const asset = (db.assets || []).find(a => a.id === item.assetId || String(a.tag || '').toUpperCase() === String(item.tag || '').toUpperCase());
        if (asset) {
            asset.status = asset.assignedUser ? 'Assigned' : 'Available';
            delete asset.activeDispatchId;
            updatedAssets.push(asset);
        }
    }

    if (checkedInItems.length === 0) {
        return res.status(400).json({ success: false, error: 'No unreturned matching items to check in.' });
    }

    const remaining = dsp.items.filter(i => !i.returned).length;
    dsp.status = remaining === 0 ? 'Returned' : 'Partial Return';

    const tx = {
        id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
        timestamp: nowIso,
        type: 'Return',
        assetTag: checkedInItems.length === 1 ? checkedInItems[0].tag : dsp.id,
        assetName: checkedInItems.length === 1 ? checkedInItems[0].name : `${checkedInItems.length} Returned Item(s)`,
        details: `Checked back into storage from ${dsp.id} (${dsp.eventName}). Remaining out: ${remaining}.`,
        operator: operatorLabel
    };
    db.transactions.unshift(tx);
    saveLocalDb();

    return res.json({ success: true, dispatch: dsp, updatedAssets, transaction: tx, checkedInCount: checkedInItems.length });
});

app.post('/api/bulk/adjust', requireOperator, async (req, res) => {
    const { id, action, quantity, eventName, handler, notes } = req.body || {};
    const qty = parseInt(quantity, 10);
    if (!id || !['in', 'out', 'return', 'damaged'].includes(action) || !Number.isFinite(qty) || qty <= 0) {
        return res.status(400).json({ success: false, error: 'Valid item id, action (in/out/return/damaged), and positive quantity are required.' });
    }

    const operatorLabel = `${req.user.fullName} (${req.user.role.toUpperCase()})`;
    const nowIso = new Date().toISOString();

    const applyBulkMutation = (item) => {
        item.totalQty = Number(item.totalQty) || 0;
        item.availableQty = Number(item.availableQty) || 0;
        item.outQty = Number(item.outQty) || 0;

        if (action === 'in') {
            item.totalQty += qty;
            item.availableQty += qty;
        } else if (action === 'out') {
            if (qty > item.availableQty) throw new Error(`Only ${item.availableQty} ${item.unit || 'pcs'} available in storage.`);
            item.availableQty -= qty;
            item.outQty += qty;
        } else if (action === 'return') {
            const retQty = Math.min(qty, item.outQty > 0 ? item.outQty : qty);
            item.outQty = Math.max(0, item.outQty - retQty);
            item.availableQty = Math.min(item.totalQty, item.availableQty + retQty);
        } else if (action === 'damaged') {
            if (qty > item.availableQty) throw new Error(`Only ${item.availableQty} ${item.unit || 'pcs'} available to write off.`);
            item.availableQty -= qty;
            item.totalQty = Math.max(0, item.totalQty - qty);
        }
        item.updatedAt = nowIso;
        return item;
    };

    const actionLabels = {
        in: `Stock In (+${qty})`,
        out: `Issued Out (-${qty})`,
        return: `Returned to Storage (+${qty})`,
        damaged: `Consumed / Damaged (-${qty})`
    };

    if (pool) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows } = await client.query(`SELECT data FROM ims_bulk_stock WHERE id = $1 FOR UPDATE`, [String(id)]);
            if (rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, error: 'Bulk stock item not found.' });
            }
            const item = applyBulkMutation(rows[0].data);
            await client.query(`UPDATE ims_bulk_stock SET data = $1, updated_at = NOW() WHERE id = $2`, [JSON.stringify(item), item.id]);

            const tx = {
                id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
                timestamp: nowIso,
                type: action === 'return' ? 'Return' : 'Bulk Stock',
                assetTag: item.sku,
                assetName: `${item.name} (${qty} ${item.unit || 'pcs'})`,
                details: `${actionLabels[action]}${eventName ? ' • ' + eventName : ''}${handler ? ' • By/To: ' + handler : ''}${notes ? ' • ' + notes : ''}. Available: ${item.availableQty}/${item.totalQty}`,
                operator: operatorLabel
            };
            await client.query(`INSERT INTO ims_transactions (id, timestamp, data) VALUES ($1, NOW(), $2)`, [tx.id, JSON.stringify(tx)]);

            await client.query('COMMIT');
            return res.json({ success: true, item, transaction: tx });
        } catch (e) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    }

    const db = getLocalDb();
    const item = (db.bulkStock || []).find(b => b.id === String(id));
    if (!item) return res.status(404).json({ success: false, error: 'Bulk stock item not found.' });
    try {
        applyBulkMutation(item);
    } catch (e) {
        return res.status(400).json({ success: false, error: e.message });
    }
    const tx = {
        id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'),
        timestamp: nowIso,
        type: action === 'return' ? 'Return' : 'Bulk Stock',
        assetTag: item.sku,
        assetName: `${item.name} (${qty} ${item.unit || 'pcs'})`,
        details: `${actionLabels[action]}${eventName ? ' • ' + eventName : ''}${handler ? ' • By/To: ' + handler : ''}${notes ? ' • ' + notes : ''}. Available: ${item.availableQty}/${item.totalQty}`,
        operator: operatorLabel
    };
    db.transactions.unshift(tx);
    saveLocalDb();
    return res.json({ success: true, item, transaction: tx });
});

// ================= PER-RECORD CONCURRENT-SAFE CRUD =================
app.post('/api/records/:collection/upsert', requireOperator, async (req, res) => {
    const collection = req.params.collection;
    if (!COLLECTION_TABLE_MAP[collection]) {
        return res.status(400).json({ success: false, error: 'Invalid collection.' });
    }
    if (collection === 'vendors' && req.user.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Admin privileges required for vendors.' });
    }
    try {
        const saved = await upsertSingleRecord(collection, req.body || {});
        res.json({ success: true, record: saved });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.delete('/api/records/:collection/:id', requireAdmin, async (req, res) => {
    const collection = req.params.collection;
    if (!COLLECTION_TABLE_MAP[collection]) {
        return res.status(400).json({ success: false, error: 'Invalid collection.' });
    }
    try {
        await deleteSingleRecord(collection, req.params.id);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// ================= FULL STATE LOAD & ADMIN SYNC =================
app.get('/api/db/state', requireAuth, async (req, res) => {
    try {
        const data = await getFullStateData();
        res.json({
            success: true,
            mode: pool ? 'neon-postgresql' : 'local-server',
            lanUrls: getLanUrls(PORT),
            data
        });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.post('/api/db/sync-all', requireOperator, async (req, res) => {
    const data = req.body || {};
    const isAdmin = req.user.role === 'admin';

    try {
        if (pool) {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                const syncCollection = async (colName, items) => {
                    if (!Array.isArray(items)) return;
                    const table = COLLECTION_TABLE_MAP[colName];
                    // Only Admins can replace/prune deleted rows across the full table; operators only upsert safely
                    if (isAdmin) {
                        const keepIds = items.map(x => String(x.id || '')).filter(Boolean);
                        if (keepIds.length === 0) {
                            await client.query(`DELETE FROM ${table}`);
                        } else {
                            await client.query(`DELETE FROM ${table} WHERE NOT (id = ANY($1::text[]))`, [keepIds]);
                        }
                    }
                    for (const rec of items) {
                        const id = String(rec.id || crypto.randomUUID());
                        rec.id = id;
                        if (colName === 'assets') {
                            await client.query(
                                `INSERT INTO ims_assets (id, tag, status, data, updated_at) VALUES ($1, $2, $3, $4, NOW())
                                 ON CONFLICT (id) DO UPDATE SET tag = EXCLUDED.tag, status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW()`,
                                [id, rec.tag || '', rec.status || 'Available', JSON.stringify(rec)]
                            );
                        } else if (colName === 'vendors') {
                            await client.query(
                                `INSERT INTO ims_vendors (id, data, updated_at) VALUES ($1, $2, NOW())
                                 ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
                                [id, JSON.stringify(rec)]
                            );
                        } else if (colName === 'maintenance') {
                            await client.query(
                                `INSERT INTO ims_maintenance (id, asset_id, data, updated_at) VALUES ($1, $2, $3, NOW())
                                 ON CONFLICT (id) DO UPDATE SET asset_id = EXCLUDED.asset_id, data = EXCLUDED.data, updated_at = NOW()`,
                                [id, rec.assetId || '', JSON.stringify(rec)]
                            );
                        } else if (colName === 'dispatches') {
                            await client.query(
                                `INSERT INTO ims_dispatches (id, status, data, updated_at) VALUES ($1, $2, $3, NOW())
                                 ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW()`,
                                [id, rec.status || 'Out', JSON.stringify(rec)]
                            );
                        } else if (colName === 'bulkStock') {
                            await client.query(
                                `INSERT INTO ims_bulk_stock (id, sku, data, updated_at) VALUES ($1, $2, $3, NOW())
                                 ON CONFLICT (id) DO UPDATE SET sku = EXCLUDED.sku, data = EXCLUDED.data, updated_at = NOW()`,
                                [id, rec.sku || '', JSON.stringify(rec)]
                            );
                        } else if (colName === 'transactions') {
                            const ts = rec.timestamp && !isNaN(Date.parse(rec.timestamp)) ? new Date(rec.timestamp) : new Date();
                            await client.query(
                                `INSERT INTO ims_transactions (id, timestamp, data) VALUES ($1, $2, $3)
                                 ON CONFLICT (id) DO UPDATE SET timestamp = EXCLUDED.timestamp, data = EXCLUDED.data`,
                                [id, ts, JSON.stringify(rec)]
                            );
                        }
                    }
                };

                await syncCollection('assets', data.assets);
                await syncCollection('maintenance', data.maintenance);
                await syncCollection('dispatches', data.dispatches);
                await syncCollection('bulkStock', data.bulkStock);
                await syncCollection('transactions', data.transactions);
                if (isAdmin) {
                    await syncCollection('vendors', data.vendors);
                    for (const sk of ['employees', 'categories', 'departments', 'companySettings']) {
                        if (data[sk] !== undefined) {
                            await client.query(
                                `INSERT INTO ims_settings (key, value, updated_at) VALUES ($1, $2, NOW())
                                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
                                [sk, JSON.stringify(data[sk])]
                            );
                        }
                    }
                }

                await client.query('COMMIT');
                return res.json({ success: true, message: 'Synced to Neon Relational PostgreSQL.' });
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        }

        // Local Server Mode sync
        const db = getLocalDb();
        const allowedKeys = isAdmin
            ? ['assets', 'vendors', 'employees', 'maintenance', 'transactions', 'categories', 'departments', 'dispatches', 'bulkStock', 'companySettings']
            : ['assets', 'maintenance', 'transactions', 'dispatches', 'bulkStock'];
        for (const k of allowedKeys) {
            if (data[k] !== undefined) {
                db[k] = data[k];
            }
        }
        saveLocalDb();
        return res.json({ success: true, message: 'Saved to Local Office Server Database.' });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

// SPA Fallback
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
    console.log('\n=============================================================');
    console.log('      IMS IT ASSET & INVENTORY MANAGER - HOSTING ONLINE      ');
    console.log('=============================================================\n');
    console.log(`Local Machine Access:    http://localhost:${PORT}`);
    getLanUrls(PORT).forEach(u => console.log(`Intranet Office Access:  ${u} (For phones & office PCs)`));
    console.log('\n-------------------------------------------------------------');
    if (pool) {
        console.log('DATABASE MODE: Cloud — Neon Relational PostgreSQL (Multi-User + Concurrent-Safe).');
    } else {
        console.log(`DATABASE MODE: Local Office Server — ${LOCAL_DB_PATH}`);
    }
    console.log('=============================================================\n');
});
