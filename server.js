// IMS IT Asset & Inventory Manager - Stage 4 Multi-Tenant Dual-Mode Server
// Supports: Cloud Mode (Neon Relational PostgreSQL) & Local Office Server Mode (Persistent Local DB over LAN/Wi-Fi)
// Full Multi-Company Workspace Isolation, Multi-User Scrypt RBAC, White-Label Branding, Atomic Dispatches & Bulk Stock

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
app.use(express.static(path.join(__dirname), {
    setHeaders: (res, filePath) => {
        if (/\.(html|js|css)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
    }
}));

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
    return String(plain) === storedHash;
}

function normalizeRole(role) {
    const r = String(role || '').toLowerCase();
    if (r === 'admin') return 'admin';
    if (r === 'storekeeper') return 'storekeeper';
    return 'viewer';
}

function createAuthToken(user, company) {
    const role = normalizeRole(user.role);
    const payload = Buffer.from(JSON.stringify({
        userId: user.id || user.username,
        username: user.username,
        fullName: user.fullName || user.username,
        role,
        companyId: (company && company.id) || 'default',
        companySlug: (company && company.slug) || 'ims',
        companyName: (company && company.name) || 'Integrated Marketing Services Ltd.',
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
        data.companyId = data.companyId || 'default';
        data.companySlug = data.companySlug || 'ims';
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

// ================= DEFAULTS & LAN DISCOVERY =================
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

const DEFAULT_CATEGORIES = ['Laptop', 'Computer', 'Monitor', 'Printer', 'UPS', 'Audio/Visual', 'Accessory', 'Other'];
const DEFAULT_DEPARTMENTS = ['IT & Systems', 'Management', 'Operations', 'Production', 'Finance & Accounts', 'Human Resources', 'Creative'];

function settingDbKey(companyId, key) {
    return (!companyId || companyId === 'default') ? key : `${companyId}::${key}`;
}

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
        console.log('[Neon PostgreSQL] Multi-tenant relational pool initialized.');
    } catch (err) {
        console.error('[Neon PostgreSQL] Pool init failed:', err.message);
    }
} else {
    console.log(`[Local Server] Running Multi-Tenant Local Office Database: ${LOCAL_DB_PATH}`);
}

process.on('unhandledRejection', (reason) => console.error('[Server] Unhandled Rejection:', reason));
process.on('uncaughtException', (err) => console.error('[Server] Uncaught Exception:', err.message));

function createDefaultUsers(adminPwd = 'queenbee', staffPwd = 'ims') {
    const now = new Date().toISOString();
    return [
        { id: 'USR-ADMIN-1', username: 'admin', fullName: 'System Administrator', role: 'admin', passwordHash: hashPassword(adminPwd), active: true, createdAt: now },
        { id: 'USR-STORE-1', username: 'storekeeper', fullName: 'Storage House Operator', role: 'storekeeper', passwordHash: hashPassword('store'), active: true, createdAt: now },
        { id: 'USR-STAFF-1', username: 'staff', fullName: 'Office Staff Viewer', role: 'viewer', passwordHash: hashPassword(staffPwd), active: true, createdAt: now }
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

// --- Local Persistent File Database (Multi-Tenant Wrapper) ---
let localStoreCache = null;

function createEmptyTenantData(companySettings, adminUser) {
    return {
        assets: [],
        vendors: [],
        employees: [],
        maintenance: [],
        transactions: [],
        categories: [...DEFAULT_CATEGORIES],
        departments: [...DEFAULT_DEPARTMENTS],
        dispatches: [],
        bulkStock: [],
        companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(companySettings || {}) },
        users: adminUser ? [adminUser] : createDefaultUsers()
    };
}

function getLocalStore() {
    if (localStoreCache) return localStoreCache;
    try {
        if (fs.existsSync(LOCAL_DB_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
            // Upgrade legacy single-tenant local file automatically
            if (!parsed.tenants) {
                localStoreCache = {
                    companies: [{ id: 'default', slug: 'ims', name: (parsed.companySettings && parsed.companySettings.companyName) || DEFAULT_COMPANY_SETTINGS.companyName, createdAt: new Date().toISOString() }],
                    tenants: {
                        default: {
                            assets: parsed.assets || [],
                            vendors: parsed.vendors || [],
                            employees: parsed.employees || [],
                            maintenance: parsed.maintenance || [],
                            transactions: parsed.transactions || [],
                            categories: parsed.categories || [...DEFAULT_CATEGORIES],
                            departments: parsed.departments || [...DEFAULT_DEPARTMENTS],
                            dispatches: parsed.dispatches || [],
                            bulkStock: parsed.bulkStock || [],
                            companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(parsed.companySettings || {}) },
                            users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : createDefaultUsers()
                        }
                    }
                };
                saveLocalStore();
                return localStoreCache;
            }
            localStoreCache = parsed;
            return localStoreCache;
        }
    } catch (e) {
        console.error('[Local DB] Error reading local store:', e.message);
    }

    const seed = loadSeedJson() || {};
    localStoreCache = {
        companies: [{ id: 'default', slug: 'ims', name: DEFAULT_COMPANY_SETTINGS.companyName, createdAt: new Date().toISOString() }],
        tenants: {
            default: {
                assets: Array.isArray(seed.assets) ? seed.assets : [],
                vendors: Array.isArray(seed.vendors) ? seed.vendors : [],
                employees: Array.isArray(seed.employees) ? seed.employees : [],
                maintenance: Array.isArray(seed.maintenance) ? seed.maintenance : [],
                transactions: Array.isArray(seed.transactions) ? seed.transactions : [],
                categories: Array.isArray(seed.categories) ? seed.categories : [...DEFAULT_CATEGORIES],
                departments: Array.isArray(seed.departments) ? seed.departments : [...DEFAULT_DEPARTMENTS],
                dispatches: Array.isArray(seed.dispatches) ? seed.dispatches : [],
                bulkStock: [],
                companySettings: { ...DEFAULT_COMPANY_SETTINGS },
                users: createDefaultUsers(seed.adminPassword || 'queenbee', seed.staffPassword || 'ims')
            }
        }
    };
    saveLocalStore();
    return localStoreCache;
}

function getLocalTenant(companyId = 'default') {
    const store = getLocalStore();
    const cid = companyId || 'default';
    if (!store.tenants[cid]) {
        store.tenants[cid] = createEmptyTenantData();
        saveLocalStore();
    }
    return store.tenants[cid];
}

function saveLocalStore() {
    if (!localStoreCache) return;
    fs.mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });
    const tmpPath = LOCAL_DB_PATH + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(localStoreCache, null, 2), 'utf8');
    fs.renameSync(tmpPath, LOCAL_DB_PATH);
}

// --- Relational PostgreSQL Schema & Multi-Tenant Auto-Migration ---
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
        getLocalStore();
        return;
    }
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS ims_app_state (
                key VARCHAR(64) PRIMARY KEY,
                value JSONB NOT NULL,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_companies (
                id TEXT PRIMARY KEY,
                slug TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_assets (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                tag TEXT,
                status TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_vendors (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_maintenance (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                asset_id TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_dispatches (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                status TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_bulk_stock (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                sku TEXT,
                data JSONB NOT NULL,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS ims_transactions (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                timestamp TIMESTAMPTZ DEFAULT NOW(),
                data JSONB NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ims_users (
                id TEXT PRIMARY KEY,
                company_id TEXT NOT NULL DEFAULT 'default',
                username TEXT NOT NULL,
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

        // Stage 4 safe ALTERs for existing Stage 3 tables
        const tenantTables = ['ims_assets', 'ims_vendors', 'ims_maintenance', 'ims_dispatches', 'ims_bulk_stock', 'ims_transactions', 'ims_users'];
        for (const tbl of tenantTables) {
            await pool.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'default'`);
            await pool.query(`CREATE INDEX IF NOT EXISTS idx_${tbl}_cid ON ${tbl} (company_id)`);
        }

        // Replace global username unique constraint with per-company unique index
        await pool.query(`ALTER TABLE ims_users DROP CONSTRAINT IF EXISTS ims_users_username_key`);
        await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_users_company_username ON ims_users (company_id, LOWER(username))`);

        // Seed default IMS company workspace
        await pool.query(
            `INSERT INTO ims_companies (id, slug, name) VALUES ('default', 'ims', $1) ON CONFLICT (id) DO NOTHING`,
            [DEFAULT_COMPANY_SETTINGS.companyName]
        );

        // One-time v3 legacy migration from ims_app_state if not yet done
        const migRes = await pool.query(`SELECT value FROM ims_settings WHERE key = 'migrated_v3'`);
        if (migRes.rows.length === 0) {
            console.log('[Neon PostgreSQL] Running legacy ims_app_state -> relational migration...');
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
                    await client.query(`INSERT INTO ims_assets (id, company_id, tag, status, data) VALUES ($1, 'default', $2, $3, $4) ON CONFLICT (id) DO NOTHING`, [id, a.tag || '', a.status || 'Available', JSON.stringify(a)]);
                }
                for (const v of sourceVendors) {
                    const id = String(v.id || crypto.randomUUID());
                    await client.query(`INSERT INTO ims_vendors (id, company_id, data) VALUES ($1, 'default', $2) ON CONFLICT (id) DO NOTHING`, [id, JSON.stringify(v)]);
                }
                for (const m of sourceMaint) {
                    const id = String(m.id || crypto.randomUUID());
                    await client.query(`INSERT INTO ims_maintenance (id, company_id, asset_id, data) VALUES ($1, 'default', $2, $3) ON CONFLICT (id) DO NOTHING`, [id, m.assetId || '', JSON.stringify(m)]);
                }
                for (const d of sourceDispatches) {
                    const id = String(d.id || crypto.randomUUID());
                    await client.query(`INSERT INTO ims_dispatches (id, company_id, status, data) VALUES ($1, 'default', $2, $3) ON CONFLICT (id) DO NOTHING`, [id, d.status || 'Out', JSON.stringify(d)]);
                }
                for (const b of sourceBulk) {
                    const id = String(b.id || crypto.randomUUID());
                    await client.query(`INSERT INTO ims_bulk_stock (id, company_id, sku, data) VALUES ($1, 'default', $2, $3) ON CONFLICT (id) DO NOTHING`, [id, b.sku || '', JSON.stringify(b)]);
                }
                for (const t of sourceTx) {
                    const id = String(t.id || crypto.randomUUID());
                    const ts = t.timestamp && !isNaN(Date.parse(t.timestamp)) ? new Date(t.timestamp) : new Date();
                    await client.query(`INSERT INTO ims_transactions (id, company_id, timestamp, data) VALUES ($1, 'default', $2, $3) ON CONFLICT (id) DO NOTHING`, [id, ts, JSON.stringify(t)]);
                }

                const settingEntries = {
                    employees: Array.isArray(legacy.employees) ? legacy.employees : (seed.employees || []),
                    categories: Array.isArray(legacy.categories) ? legacy.categories : (seed.categories || DEFAULT_CATEGORIES),
                    departments: Array.isArray(legacy.departments) ? legacy.departments : (seed.departments || DEFAULT_DEPARTMENTS),
                    companySettings: legacy.companySettings || DEFAULT_COMPANY_SETTINGS,
                    migrated_v3: true
                };
                for (const [k, v] of Object.entries(settingEntries)) {
                    await client.query(`INSERT INTO ims_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [k, JSON.stringify(v)]);
                }

                const legacyAdminPwd = typeof legacy.adminPassword === 'string' ? legacy.adminPassword.replace(/^"|"$/g, '') : 'queenbee';
                const legacyStaffPwd = typeof legacy.staffPassword === 'string' ? legacy.staffPassword.replace(/^"|"$/g, '') : 'ims';
                for (const u of createDefaultUsers(legacyAdminPwd || 'queenbee', legacyStaffPwd || 'ims')) {
                    await client.query(`INSERT INTO ims_users (id, company_id, username, full_name, role, password_hash, active) VALUES ($1, 'default', $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [u.id, u.username, u.fullName, u.role, u.passwordHash, u.active]);
                }
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        }

        const usrCount = await pool.query(`SELECT count(*) AS cnt FROM ims_users WHERE company_id = 'default'`);
        if (parseInt(usrCount.rows[0].cnt, 10) === 0) {
            for (const u of createDefaultUsers()) {
                await pool.query(`INSERT INTO ims_users (id, company_id, username, full_name, role, password_hash, active) VALUES ($1, 'default', $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [u.id, u.username, u.fullName, u.role, u.passwordHash, u.active]);
            }
        }

        // Optional Emergency Super-Admin Recovery via Render / Server Environment Variable
        const recoveryPwd = String(process.env.ADMIN_RECOVERY_PASSWORD || '').trim();
        if (recoveryPwd.length >= 4) {
            const newHash = hashPassword(recoveryPwd);
            const adm = await pool.query(`SELECT id, username FROM ims_users WHERE company_id = 'default' AND role = 'admin' ORDER BY created_at ASC LIMIT 1`);
            if (adm.rows.length > 0) {
                await pool.query(`UPDATE ims_users SET password_hash = $1, active = TRUE WHERE id = $2`, [newHash, adm.rows[0].id]);
                console.warn(`⚠️ [RECOVERY] Main IMS admin ("${adm.rows[0].username}") password reset via ADMIN_RECOVERY_PASSWORD. Remove this env var after signing in!`);
            }
        }

        console.log('[Neon PostgreSQL] Stage 4 multi-tenant schema verified.');
    } catch (err) {
        console.error('[Neon PostgreSQL] Init error:', err.message);
    }
}

initDb();

// Local Office Server emergency admin recovery check
if (!pool) {
    const recoveryPwd = String(process.env.ADMIN_RECOVERY_PASSWORD || '').trim();
    if (recoveryPwd.length >= 4) {
        const store = getLocalStore();
        const t = getLocalTenant('default');
        const adm = (t.users || []).find(u => u.role === 'admin');
        if (adm) {
            adm.passwordHash = hashPassword(recoveryPwd);
            adm.active = true;
            saveLocalStore();
            console.warn(`⚠️ [RECOVERY] Local main IMS admin ("${adm.username}") password reset via ADMIN_RECOVERY_PASSWORD.`);
        }
    }
}

// ================= MULTI-COMPANY DATA ACCESS LAYER =================
async function resolveCompanyBySlug(rawSlug) {
    const clean = String(rawSlug || '').trim().toLowerCase();
    if (!clean || clean === 'ims' || clean === 'default') {
        if (pool) {
            const { rows } = await pool.query(`SELECT id, slug, name FROM ims_companies WHERE id = 'default' LIMIT 1`);
            if (rows.length > 0) return rows[0];
        } else {
            const store = getLocalStore();
            const c = (store.companies || []).find(x => x.id === 'default');
            if (c) return c;
        }
        return { id: 'default', slug: 'ims', name: DEFAULT_COMPANY_SETTINGS.companyName };
    }

    if (pool) {
        const { rows } = await pool.query(`SELECT id, slug, name FROM ims_companies WHERE LOWER(slug) = $1 OR id = $1 LIMIT 1`, [clean]);
        return rows.length > 0 ? rows[0] : null;
    }
    const store = getLocalStore();
    return (store.companies || []).find(x => String(x.slug).toLowerCase() === clean || x.id === clean) || null;
}

async function getCompanySettings(companyId = 'default') {
    if (pool) {
        try {
            const { rows } = await pool.query(`SELECT value FROM ims_settings WHERE key = $1`, [settingDbKey(companyId, 'companySettings')]);
            if (rows.length > 0 && rows[0].value) {
                return { ...DEFAULT_COMPANY_SETTINGS, ...rows[0].value };
            }
        } catch (e) {
            console.warn('[Settings] Error reading companySettings:', e.message);
        }
        return { ...DEFAULT_COMPANY_SETTINGS };
    }
    const t = getLocalTenant(companyId);
    return { ...DEFAULT_COMPANY_SETTINGS, ...(t.companySettings || {}) };
}

async function saveCompanySettings(companyId, settings) {
    const merged = { ...DEFAULT_COMPANY_SETTINGS, ...settings };
    if (pool) {
        await pool.query(
            `INSERT INTO ims_settings (key, value, updated_at) VALUES ($1, $2, NOW())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
            [settingDbKey(companyId, 'companySettings'), JSON.stringify(merged)]
        );
        await pool.query(`UPDATE ims_companies SET name = $1 WHERE id = $2`, [merged.companyName, companyId]);
    } else {
        const store = getLocalStore();
        const t = getLocalTenant(companyId);
        t.companySettings = merged;
        const c = (store.companies || []).find(x => x.id === companyId);
        if (c) c.name = merged.companyName;
        saveLocalStore();
    }
    return merged;
}

async function findUserByUsername(companyId, username) {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return null;
    if (pool) {
        const { rows } = await pool.query(
            `SELECT id, username, full_name, role, password_hash, active, created_at FROM ims_users WHERE company_id = $1 AND LOWER(username) = $2 LIMIT 1`,
            [companyId, clean]
        );
        if (rows.length === 0) return null;
        const r = rows[0];
        return { id: r.id, username: r.username, fullName: r.full_name, role: normalizeRole(r.role), passwordHash: r.password_hash, active: r.active !== false, createdAt: r.created_at };
    }
    const t = getLocalTenant(companyId);
    const u = (t.users || []).find(x => String(x.username || '').toLowerCase() === clean);
    return u ? { ...u, role: normalizeRole(u.role) } : null;
}

async function listUsersSafe(companyId) {
    if (pool) {
        const { rows } = await pool.query(
            `SELECT id, username, full_name, role, active, created_at FROM ims_users WHERE company_id = $1 ORDER BY created_at ASC`,
            [companyId]
        );
        return rows.map(r => ({ id: r.id, username: r.username, fullName: r.full_name, role: normalizeRole(r.role), active: r.active !== false, createdAt: r.created_at }));
    }
    const t = getLocalTenant(companyId);
    return (t.users || []).map(u => ({ id: u.id, username: u.username, fullName: u.fullName, role: normalizeRole(u.role), active: u.active !== false, createdAt: u.createdAt }));
}

async function getFullStateData(companyId) {
    if (pool) {
        const keys = ['employees', 'categories', 'departments', 'companySettings'].map(k => settingDbKey(companyId, k));
        const [assetsR, vendorsR, maintR, dispR, bulkR, txR, setR] = await Promise.all([
            pool.query(`SELECT data FROM ims_assets WHERE company_id = $1 ORDER BY updated_at DESC`, [companyId]),
            pool.query(`SELECT data FROM ims_vendors WHERE company_id = $1 ORDER BY updated_at DESC`, [companyId]),
            pool.query(`SELECT data FROM ims_maintenance WHERE company_id = $1 ORDER BY updated_at DESC`, [companyId]),
            pool.query(`SELECT data FROM ims_dispatches WHERE company_id = $1 ORDER BY updated_at DESC`, [companyId]),
            pool.query(`SELECT data FROM ims_bulk_stock WHERE company_id = $1 ORDER BY updated_at DESC`, [companyId]),
            pool.query(`SELECT data FROM ims_transactions WHERE company_id = $1 ORDER BY timestamp DESC LIMIT 1000`, [companyId]),
            pool.query(`SELECT key, value FROM ims_settings WHERE key = ANY($1::text[])`, [keys])
        ]);
        const settingsMap = {};
        const prefix = companyId === 'default' ? '' : `${companyId}::`;
        setR.rows.forEach(r => {
            const cleanKey = prefix && r.key.startsWith(prefix) ? r.key.slice(prefix.length) : r.key;
            settingsMap[cleanKey] = r.value;
        });

        return {
            assets: assetsR.rows.map(r => r.data),
            vendors: vendorsR.rows.map(r => r.data),
            maintenance: maintR.rows.map(r => r.data),
            dispatches: dispR.rows.map(r => r.data),
            bulkStock: bulkR.rows.map(r => r.data),
            transactions: txR.rows.map(r => r.data),
            employees: settingsMap.employees || [],
            categories: Array.isArray(settingsMap.categories) && settingsMap.categories.length > 0 ? settingsMap.categories : [...DEFAULT_CATEGORIES],
            departments: Array.isArray(settingsMap.departments) && settingsMap.departments.length > 0 ? settingsMap.departments : [...DEFAULT_DEPARTMENTS],
            companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(settingsMap.companySettings || {}) }
        };
    }

    const t = getLocalTenant(companyId);
    return {
        assets: t.assets || [],
        vendors: t.vendors || [],
        maintenance: t.maintenance || [],
        dispatches: t.dispatches || [],
        bulkStock: t.bulkStock || [],
        transactions: t.transactions || [],
        employees: t.employees || [],
        categories: t.categories || [...DEFAULT_CATEGORIES],
        departments: t.departments || [...DEFAULT_DEPARTMENTS],
        companySettings: { ...DEFAULT_COMPANY_SETTINGS, ...(t.companySettings || {}) }
    };
}

async function upsertSingleRecord(companyId, collection, record) {
    if (!COLLECTION_TABLE_MAP[collection]) throw new Error(`Unsupported collection: ${collection}`);
    const id = String(record.id || crypto.randomUUID());
    record.id = id;

    if (pool) {
        if (collection === 'assets') {
            await pool.query(
                `INSERT INTO ims_assets (id, company_id, tag, status, data, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())
                 ON CONFLICT (id) DO UPDATE SET tag = EXCLUDED.tag, status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW() WHERE ims_assets.company_id = $2`,
                [id, companyId, record.tag || '', record.status || 'Available', JSON.stringify(record)]
            );
        } else if (collection === 'vendors') {
            await pool.query(
                `INSERT INTO ims_vendors (id, company_id, data, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW() WHERE ims_vendors.company_id = $2`,
                [id, companyId, JSON.stringify(record)]
            );
        } else if (collection === 'maintenance') {
            await pool.query(
                `INSERT INTO ims_maintenance (id, company_id, asset_id, data, updated_at) VALUES ($1, $2, $3, $4, NOW())
                 ON CONFLICT (id) DO UPDATE SET asset_id = EXCLUDED.asset_id, data = EXCLUDED.data, updated_at = NOW() WHERE ims_maintenance.company_id = $2`,
                [id, companyId, record.assetId || '', JSON.stringify(record)]
            );
        } else if (collection === 'dispatches') {
            await pool.query(
                `INSERT INTO ims_dispatches (id, company_id, status, data, updated_at) VALUES ($1, $2, $3, $4, NOW())
                 ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW() WHERE ims_dispatches.company_id = $2`,
                [id, companyId, record.status || 'Out', JSON.stringify(record)]
            );
        } else if (collection === 'bulkStock') {
            await pool.query(
                `INSERT INTO ims_bulk_stock (id, company_id, sku, data, updated_at) VALUES ($1, $2, $3, $4, NOW())
                 ON CONFLICT (id) DO UPDATE SET sku = EXCLUDED.sku, data = EXCLUDED.data, updated_at = NOW() WHERE ims_bulk_stock.company_id = $2`,
                [id, companyId, record.sku || '', JSON.stringify(record)]
            );
        } else if (collection === 'transactions') {
            const ts = record.timestamp && !isNaN(Date.parse(record.timestamp)) ? new Date(record.timestamp) : new Date();
            await pool.query(
                `INSERT INTO ims_transactions (id, company_id, timestamp, data) VALUES ($1, $2, $3, $4)
                 ON CONFLICT (id) DO UPDATE SET timestamp = EXCLUDED.timestamp, data = EXCLUDED.data WHERE ims_transactions.company_id = $2`,
                [id, companyId, ts, JSON.stringify(record)]
            );
        }
        return record;
    }

    const t = getLocalTenant(companyId);
    if (!Array.isArray(t[collection])) t[collection] = [];
    const idx = t[collection].findIndex(r => String(r.id) === id);
    if (idx >= 0) t[collection][idx] = record; else t[collection].unshift(record);
    saveLocalStore();
    return record;
}

async function deleteSingleRecord(companyId, collection, id) {
    const table = COLLECTION_TABLE_MAP[collection];
    if (!table) throw new Error(`Unsupported collection: ${collection}`);

    if (pool) {
        await pool.query(`DELETE FROM ${table} WHERE id = $1 AND company_id = $2`, [String(id), companyId]);
        return;
    }
    const t = getLocalTenant(companyId);
    if (Array.isArray(t[collection])) {
        t[collection] = t[collection].filter(r => String(r.id) !== String(id));
        saveLocalStore();
    }
}

// ================= CLOUDFLARE R2 (10 GB FREE S3-COMPATIBLE MEDIA STORAGE) =================
function getR2Config() {
    const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
    const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
    const bucket = String(process.env.R2_BUCKET_NAME || '').trim();
    let publicUrl = String(process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (publicUrl && !/^https?:\/\//i.test(publicUrl)) {
        publicUrl = 'https://' + publicUrl;
    }
    const enabled = Boolean(accountId && accessKeyId && secretAccessKey && bucket);
    return { enabled, accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

function hmacSha256(key, data, encoding) {
    return crypto.createHmac('sha256', key).update(data).digest(encoding);
}

function sha256Hex(data) {
    return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeS3KeyPath(objectKey) {
    return String(objectKey || '')
        .split('/')
        .map(seg => encodeURIComponent(seg))
        .join('/');
}

function signR2Request({ method, objectKey, bodyBuffer = Buffer.alloc(0), contentType = '' }) {
    const cfg = getR2Config();
    const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
    const canonicalUri = `/${encodeURIComponent(cfg.bucket)}/${encodeS3KeyPath(objectKey)}`;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(bodyBuffer);

    const headersMap = {
        host,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate
    };
    if (contentType) headersMap['content-type'] = contentType;

    const sortedKeys = Object.keys(headersMap).sort();
    const canonicalHeaders = sortedKeys.map(k => `${k}:${headersMap[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
        method,
        canonicalUri,
        '',
        canonicalHeaders,
        signedHeaders,
        payloadHash
    ].join('\n');

    const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest)
    ].join('\n');

    const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, 'auto');
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = hmacSha256(kSigning, stringToSign, 'hex');

    const fetchHeaders = {
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        'Authorization': `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
    };
    if (contentType) fetchHeaders['content-type'] = contentType;

    return {
        url: `https://${host}${canonicalUri}`,
        headers: fetchHeaders
    };
}

async function uploadBufferToR2(objectKey, buffer, contentType) {
    const cfg = getR2Config();
    const signed = signR2Request({ method: 'PUT', objectKey, bodyBuffer: buffer, contentType });
    const res = await fetch(signed.url, {
        method: 'PUT',
        headers: signed.headers,
        body: buffer
    });
    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Cloudflare R2 upload failed (${res.status}): ${errText.slice(0, 180)}`);
    }
    const publicFileUrl = cfg.publicUrl
        ? `${cfg.publicUrl}/${encodeS3KeyPath(objectKey)}`
        : `/api/media/file/${encodeS3KeyPath(objectKey)}`;
    return { key: objectKey, url: publicFileUrl };
}

// ================= PUBLIC ENDPOINTS =================
app.get('/healthz', (req, res) => res.status(200).send('OK'));

// Stream private R2 objects cleanly when R2_PUBLIC_URL is not configured
app.get('/api/media/file/*', async (req, res) => {
    const cfg = getR2Config();
    if (!cfg.enabled) return res.status(404).send('R2 storage not configured.');
    const objectKey = decodeURIComponent(req.params[0] || '').replace(/^\/+/, '');
    if (!objectKey || objectKey.includes('..')) return res.status(400).send('Invalid file key.');
    try {
        const signed = signR2Request({ method: 'GET', objectKey });
        const upstream = await fetch(signed.url, { method: 'GET', headers: signed.headers });
        if (!upstream.ok) return res.status(upstream.status).send('File not found.');
        const ct = upstream.headers.get('content-type') || 'application/octet-stream';
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('Content-Type', ct);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.send(buf);
    } catch (e) {
        res.status(502).send('Media fetch error: ' + e.message);
    }
});

// Force-download R2 attachments with Content-Disposition: attachment (solves cross-origin browser download blocks)
app.get('/api/media/download', async (req, res) => {
    const cfg = getR2Config();
    if (!cfg.enabled) return res.status(404).send('R2 storage not configured.');

    const rawUrl = String(req.query.url || '').trim();
    const rawName = String(req.query.name || 'IMS_Attachment').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'IMS_Attachment';

    let objectKey = '';
    const filePrefixIdx = rawUrl.indexOf('/api/media/file/');
    if (filePrefixIdx !== -1 && (rawUrl.startsWith('/api/media/file/') || /^https?:\/\//i.test(rawUrl))) {
        objectKey = decodeURIComponent(rawUrl.slice(filePrefixIdx + '/api/media/file/'.length)).replace(/^\/+/, '');
    } else if (cfg.publicUrl && rawUrl.startsWith(cfg.publicUrl + '/')) {
        objectKey = decodeURIComponent(rawUrl.slice(cfg.publicUrl.length + 1)).replace(/^\/+/, '');
    } else {
        return res.status(400).send('Invalid or unauthorized media URL.');
    }

    if (!objectKey || objectKey.includes('..')) return res.status(400).send('Invalid file key.');

    try {
        const signed = signR2Request({ method: 'GET', objectKey });
        const upstream = await fetch(signed.url, { method: 'GET', headers: signed.headers });
        if (!upstream.ok) return res.status(upstream.status).send('File not found.');

        const ct = upstream.headers.get('content-type') || 'application/octet-stream';
        const buf = Buffer.from(await upstream.arrayBuffer());
        const keyExtMatch = objectKey.match(/\.([a-z0-9]+)$/i);
        const ext = keyExtMatch ? keyExtMatch[1].toLowerCase() : (ct.includes('pdf') ? 'pdf' : (ct.includes('png') ? 'png' : 'jpg'));
        const finalName = rawName.toLowerCase().endsWith('.' + ext) ? rawName : `${rawName}.${ext}`;

        res.setHeader('Content-Type', ct);
        res.setHeader('Content-Disposition', `attachment; filename="${finalName}"`);
        res.setHeader('Content-Length', buf.length);
        res.send(buf);
    } catch (e) {
        res.status(502).send('Media download error: ' + e.message);
    }
});

// Upload Photo / Invoice / Repair Bill / Logo -> Cloudflare R2 (10 GB Free) with automatic inline fallback
app.post('/api/media/upload', requireOperator, async (req, res) => {
    const { dataUrl, folder } = req.body || {};
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
        return res.status(400).json({ success: false, error: 'Valid dataUrl payload required.' });
    }

    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
        return res.status(400).json({ success: false, error: 'Malformed base64 data URI.' });
    }

    const mimeType = match[1].toLowerCase();
    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif', 'application/pdf'];
    if (!allowedMimes.includes(mimeType)) {
        return res.status(400).json({ success: false, error: `Unsupported file type: ${mimeType}` });
    }

    const buffer = Buffer.from(match[2], 'base64');
    const cfg = getR2Config();

    // If R2 is NOT configured yet, safely fall back to inline storage (with reasonable DB guard)
    if (!cfg.enabled) {
        if (buffer.length > 2.2 * 1024 * 1024) {
            return res.status(413).json({ success: false, error: 'File exceeds 2 MB inline limit. Configure Cloudflare R2 (10 GB free) to upload up to 10 MB files.' });
        }
        return res.json({ success: true, storage: 'inline', url: dataUrl, sizeBytes: buffer.length });
    }

    // With Cloudflare R2 enabled, support up to 10 MB per file!
    if (buffer.length > 10 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'File exceeds 10 MB limit.' });
    }

    const extMap = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/svg+xml': 'svg',
        'image/gif': 'gif',
        'application/pdf': 'pdf'
    };
    const ext = extMap[mimeType] || 'bin';
    const safeFolder = ['photos', 'invoices', 'maintenance', 'logos'].includes(folder) ? folder : 'uploads';
    const safeSlug = String(req.user.companySlug || 'ims').replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'ims';
    const objectKey = `${safeSlug}/${safeFolder}/${Date.now()}-${crypto.randomBytes(5).toString('hex')}.${ext}`;

    try {
        const uploaded = await uploadBufferToR2(objectKey, buffer, mimeType);
        return res.json({
            success: true,
            storage: 'r2',
            url: uploaded.url,
            key: uploaded.key,
            sizeBytes: buffer.length
        });
    } catch (e) {
        console.error('[R2 Upload] Error:', e.message);
        return res.status(502).json({ success: false, error: e.message });
    }
});

app.get('/api/branding', async (req, res) => {
    const company = await resolveCompanyBySlug(req.query.company);
    const cid = company ? company.id : 'default';
    const companySettings = await getCompanySettings(cid);
    res.json({
        success: true,
        mode: pool ? 'neon-postgresql' : 'local-server',
        company: company || { id: 'default', slug: 'ims', name: companySettings.companyName },
        companySettings
    });
});

app.get('/api/db/status', async (req, res) => {
    const lanUrls = getLanUrls(PORT);
    const company = await resolveCompanyBySlug(req.query.company);
    const cid = company ? company.id : 'default';
    const companySettings = await getCompanySettings(cid);
    const r2Cfg = getR2Config();
    const mediaStorage = {
        enabled: r2Cfg.enabled,
        provider: r2Cfg.enabled ? 'cloudflare-r2' : 'inline-compressed',
        label: r2Cfg.enabled ? 'Cloudflare R2 (10 GB Free Cloud Media)' : 'Database Inline (Auto-Compressed)'
    };

    if (!pool) {
        return res.json({
            connected: true,
            mode: 'local-server',
            multiTenant: true,
            storageLabel: 'Local Office Server DB (Multi-Company)',
            mediaStorage,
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
            multiTenant: true,
            storageLabel: 'Neon PostgreSQL Cloud (Multi-Company)',
            mediaStorage,
            serverTime: result.rows[0].now,
            lanUrls,
            port: PORT,
            companySettings
        });
    } catch (e) {
        return res.json({ connected: false, mode: 'neon-postgresql', error: 'Database temporarily unavailable', mediaStorage, lanUrls });
    }
});

// ================= MULTI-COMPANY SELF-REGISTRATION =================
app.post('/api/companies/register', async (req, res) => {
    const companyName = String(req.body.companyName || '').trim();
    const companyCode = String(req.body.companyCode || '').trim().toLowerCase();
    const shortName = String(req.body.shortName || '').trim() || companyCode.toUpperCase().slice(0, 8);
    const currencySymbol = String(req.body.currencySymbol || '৳').trim();
    const currencyLocale = String(req.body.currencyLocale || 'en-IN').trim();
    const adminName = String(req.body.adminName || '').trim() || 'Workspace Admin';
    const adminUsername = String(req.body.adminUsername || '').trim().toLowerCase();
    const adminPassword = String(req.body.adminPassword || '');

    if (!companyName || companyName.length < 2) {
        return res.status(400).json({ success: false, error: 'Company Name is required.' });
    }
    if (!/^[a-z0-9-]{2,24}$/.test(companyCode) || companyCode === 'default') {
        return res.status(400).json({ success: false, error: 'Workspace Code must be 2–24 lowercase letters, numbers, or hyphens (e.g. apex, studio-dhaka).' });
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(adminUsername)) {
        return res.status(400).json({ success: false, error: 'Admin Username must be 3–32 characters.' });
    }
    if (adminPassword.length < 4) {
        return res.status(400).json({ success: false, error: 'Admin Password must be at least 4 characters.' });
    }

    try {
        const existing = await resolveCompanyBySlug(companyCode);
        if (existing) {
            return res.status(409).json({ success: false, error: `Workspace Code "${companyCode}" is already taken. Choose another.` });
        }

        const companyId = 'CMP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const nowIso = new Date().toISOString();
        const companyObj = { id: companyId, slug: companyCode, name: companyName, createdAt: nowIso };
        const adminUser = {
            id: 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
            username: adminUsername,
            fullName: adminName,
            role: 'admin',
            passwordHash: hashPassword(adminPassword),
            active: true,
            createdAt: nowIso
        };
        const initialSettings = {
            ...DEFAULT_COMPANY_SETTINGS,
            companyName,
            shortName,
            subtitle: 'Asset & Storage Inventory',
            currencySymbol,
            currencyLocale,
            address: '',
            logoDataUrl: ''
        };

        if (pool) {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                await client.query(`INSERT INTO ims_companies (id, slug, name, created_at) VALUES ($1, $2, $3, NOW())`, [companyId, companyCode, companyName]);
                await client.query(
                    `INSERT INTO ims_users (id, company_id, username, full_name, role, password_hash, active, created_at) VALUES ($1, $2, $3, $4, 'admin', $5, TRUE, NOW())`,
                    [adminUser.id, companyId, adminUser.username, adminUser.fullName, adminUser.passwordHash]
                );
                const settingsToSave = {
                    companySettings: initialSettings,
                    categories: DEFAULT_CATEGORIES,
                    departments: DEFAULT_DEPARTMENTS,
                    employees: []
                };
                for (const [k, v] of Object.entries(settingsToSave)) {
                    await client.query(`INSERT INTO ims_settings (key, value, updated_at) VALUES ($1, $2, NOW())`, [settingDbKey(companyId, k), JSON.stringify(v)]);
                }
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        } else {
            const store = getLocalStore();
            store.companies.push(companyObj);
            store.tenants[companyId] = createEmptyTenantData(initialSettings, adminUser);
            saveLocalStore();
        }

        const token = createAuthToken(adminUser, companyObj);
        return res.json({
            success: true,
            company: { id: companyId, slug: companyCode, name: companyName },
            role: 'admin',
            user: { id: adminUser.id, username: adminUser.username, fullName: adminUser.fullName, role: 'admin' },
            token
        });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

// ================= PLATFORM SUPER-ADMIN: REGISTERED COMPANIES DIRECTORY =================
function requirePlatformAdmin(req, res, next) {
    requireAdmin(req, res, () => {
        if ((req.user.companyId || 'default') !== 'default') {
            return res.status(403).json({ success: false, error: 'Platform administrator access (main IMS workspace) required.' });
        }
        next();
    });
}

app.get('/api/admin/companies', requirePlatformAdmin, async (req, res) => {
    try {
        if (pool) {
            const { rows } = await pool.query(`
                SELECT
                    c.id,
                    c.slug,
                    c.name,
                    c.created_at,
                    (SELECT COUNT(*)::int FROM ims_users u WHERE u.company_id = c.id) AS user_count,
                    (SELECT COUNT(*)::int FROM ims_assets a WHERE a.company_id = c.id) AS asset_count,
                    (SELECT COUNT(*)::int FROM ims_bulk_stock b WHERE b.company_id = c.id) AS bulk_count,
                    (SELECT COUNT(*)::int FROM ims_dispatches d WHERE d.company_id = c.id) AS dispatch_count,
                    (SELECT COUNT(*)::int FROM ims_vendors v WHERE v.company_id = c.id) AS vendor_count,
                    (SELECT u.username FROM ims_users u WHERE u.company_id = c.id AND u.role = 'admin' ORDER BY u.created_at ASC LIMIT 1) AS admin_username,
                    (SELECT u.full_name FROM ims_users u WHERE u.company_id = c.id AND u.role = 'admin' ORDER BY u.created_at ASC LIMIT 1) AS admin_name
                FROM ims_companies c
                ORDER BY (CASE WHEN c.id = 'default' THEN 0 ELSE 1 END), c.created_at DESC
            `);
            const companies = rows.map(r => ({
                id: r.id,
                slug: r.slug,
                name: r.name,
                isDefault: r.id === 'default',
                createdAt: r.created_at,
                userCount: r.user_count || 0,
                assetCount: r.asset_count || 0,
                bulkCount: r.bulk_count || 0,
                dispatchCount: r.dispatch_count || 0,
                vendorCount: r.vendor_count || 0,
                adminUsername: r.admin_username || 'admin',
                adminName: r.admin_name || ''
            }));
            return res.json({ success: true, companies });
        }

        const store = getLocalStore();
        const companies = (store.companies || []).map(c => {
            const t = store.tenants[c.id] || {};
            const admin = (t.users || []).find(u => u.role === 'admin') || null;
            return {
                id: c.id,
                slug: c.slug,
                name: c.name,
                isDefault: c.id === 'default',
                createdAt: c.createdAt || null,
                userCount: (t.users || []).length,
                assetCount: (t.assets || []).length,
                bulkCount: (t.bulkStock || []).length,
                dispatchCount: (t.dispatches || []).length,
                vendorCount: (t.vendors || []).length,
                adminUsername: admin ? admin.username : 'admin',
                adminName: admin ? admin.fullName : ''
            };
        }).sort((a, b) => {
            if (a.isDefault) return -1;
            if (b.isDefault) return 1;
            return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        });
        return res.json({ success: true, companies });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

app.delete('/api/admin/companies/:companyId', requirePlatformAdmin, async (req, res) => {
    const targetId = String(req.params.companyId || '').trim();
    if (!targetId || targetId === 'default') {
        return res.status(400).json({ success: false, error: 'Cannot delete the primary IMS workspace.' });
    }
    try {
        if (pool) {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                const check = await client.query(`SELECT id, slug, name FROM ims_companies WHERE id = $1 LIMIT 1`, [targetId]);
                if (check.rows.length === 0) {
                    await client.query('ROLLBACK');
                    return res.status(404).json({ success: false, error: 'Company workspace not found.' });
                }
                await client.query(`DELETE FROM ims_transactions WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_maintenance WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_dispatches WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_bulk_stock WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_assets WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_vendors WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_users WHERE company_id = $1`, [targetId]);
                await client.query(`DELETE FROM ims_settings WHERE key LIKE $1`, [`${targetId}::%`]);
                await client.query(`DELETE FROM ims_companies WHERE id = $1`, [targetId]);
                await client.query('COMMIT');
                return res.json({ success: true, deleted: check.rows[0] });
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        }

        const store = getLocalStore();
        const idx = (store.companies || []).findIndex(c => c.id === targetId);
        if (idx === -1) return res.status(404).json({ success: false, error: 'Company workspace not found.' });
        const [removed] = store.companies.splice(idx, 1);
        delete store.tenants[targetId];
        saveLocalStore();
        return res.json({ success: true, deleted: removed });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

// Platform Admin: Reset a company's primary Admin password (and ensure account is active)
app.post('/api/admin/companies/:companyId/reset-admin-password', requirePlatformAdmin, async (req, res) => {
    const targetId = String(req.params.companyId || '').trim();
    const newPassword = String(req.body.newPassword || '').trim();
    if (!targetId) return res.status(400).json({ success: false, error: 'Company ID is required.' });
    if (newPassword.length < 4) return res.status(400).json({ success: false, error: 'New temporary password must be at least 4 characters.' });

    try {
        const newHash = hashPassword(newPassword);
        if (pool) {
            const cmp = await pool.query(`SELECT id, slug, name FROM ims_companies WHERE id = $1 LIMIT 1`, [targetId]);
            if (cmp.rows.length === 0) return res.status(404).json({ success: false, error: 'Company workspace not found.' });

            const adm = await pool.query(
                `SELECT id, username, full_name FROM ims_users WHERE company_id = $1 AND role = 'admin' ORDER BY created_at ASC LIMIT 1`,
                [targetId]
            );
            if (adm.rows.length === 0) {
                // Edge case: workspace has no admin user — recreate a clean recovery admin
                const newAdminId = 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase();
                await pool.query(
                    `INSERT INTO ims_users (id, company_id, username, full_name, role, password_hash, active, created_at) VALUES ($1, $2, 'admin', 'Workspace Admin', 'admin', $3, TRUE, NOW())`,
                    [newAdminId, targetId, newHash]
                );
                return res.json({ success: true, companySlug: cmp.rows[0].slug, companyName: cmp.rows[0].name, adminUsername: 'admin' });
            }

            await pool.query(`UPDATE ims_users SET password_hash = $1, active = TRUE WHERE id = $2`, [newHash, adm.rows[0].id]);
            return res.json({
                success: true,
                companySlug: cmp.rows[0].slug,
                companyName: cmp.rows[0].name,
                adminUsername: adm.rows[0].username
            });
        }

        const store = getLocalStore();
        const cmp = (store.companies || []).find(c => c.id === targetId);
        if (!cmp) return res.status(404).json({ success: false, error: 'Company workspace not found.' });
        const t = getLocalTenant(targetId);
        let adm = (t.users || []).find(u => u.role === 'admin');
        if (!adm) {
            adm = { id: 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase(), username: 'admin', fullName: 'Workspace Admin', role: 'admin', passwordHash: newHash, active: true, createdAt: new Date().toISOString() };
            t.users = t.users || [];
            t.users.push(adm);
        } else {
            adm.passwordHash = newHash;
            adm.active = true;
        }
        saveLocalStore();
        return res.json({ success: true, companySlug: cmp.slug, companyName: cmp.name, adminUsername: adm.username });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

// ================= AUTHENTICATION & MULTI-USER RBAC =================
app.post('/api/auth/login', async (req, res) => {
    const cleanUser = String(req.body.username || '').trim().toLowerCase();
    const cleanPass = String(req.body.password || '').trim();
    const companyCode = String(req.body.companyCode || '').trim().toLowerCase();

    if (!cleanUser || !cleanPass) {
        return res.status(400).json({ success: false, message: 'Username and password are required.' });
    }

    try {
        const company = await resolveCompanyBySlug(companyCode);
        if (!company) {
            return res.status(404).json({ success: false, message: `Workspace "${companyCode}" not found. Check your Company Workspace Code.` });
        }

        const user = await findUserByUsername(company.id, cleanUser);
        if (!user || !user.active || !verifyPassword(cleanPass, user.passwordHash)) {
            return res.status(401).json({ success: false, message: 'Invalid username or password.' });
        }

        if (!String(user.passwordHash).startsWith('scrypt$')) {
            const newHash = hashPassword(cleanPass);
            if (pool) {
                await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE id = $2 AND company_id = $3`, [newHash, user.id, company.id]);
            } else {
                const t = getLocalTenant(company.id);
                const uObj = (t.users || []).find(x => x.id === user.id);
                if (uObj) { uObj.passwordHash = newHash; saveLocalStore(); }
            }
        }

        const token = createAuthToken(user, company);
        return res.json({
            success: true,
            role: user.role,
            company: { id: company.id, slug: company.slug, name: company.name },
            user: { id: user.id, username: user.username, fullName: user.fullName, role: user.role },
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
        company: { id: req.user.companyId, slug: req.user.companySlug, name: req.user.companyName },
        user: { id: req.user.userId, username: req.user.username, fullName: req.user.fullName, role: req.user.role }
    });
});

app.post('/api/auth/change-password', requireAdmin, async (req, res) => {
    const cid = req.user.companyId;
    const { currentPassword, newAdminPassword, newStaffPassword } = req.body || {};
    const adminUser = await findUserByUsername(cid, req.user.username) || await findUserByUsername(cid, 'admin');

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
            if (newAdminPassword) await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE id = $2 AND company_id = $3`, [hashPassword(newAdminPassword), adminUser.id, cid]);
            if (newStaffPassword) await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE company_id = $2 AND LOWER(username) = 'staff'`, [hashPassword(newStaffPassword), cid]);
        } else {
            const t = getLocalTenant(cid);
            if (newAdminPassword) { const a = t.users.find(u => u.id === adminUser.id); if (a) a.passwordHash = hashPassword(newAdminPassword); }
            if (newStaffPassword) { const s = t.users.find(u => String(u.username).toLowerCase() === 'staff'); if (s) s.passwordHash = hashPassword(newStaffPassword); }
            saveLocalStore();
        }
        return res.json({ success: true, message: 'Password updated successfully!' });
    } catch (e) {
        return res.status(500).json({ success: false, error: e.message });
    }
});

// Multi-User Management CRUD (Scoped to req.user.companyId)
app.get('/api/users', requireAdmin, async (req, res) => {
    try {
        res.json({ success: true, users: await listUsersSafe(req.user.companyId) });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.post('/api/users', requireAdmin, async (req, res) => {
    const cid = req.user.companyId;
    const username = String(req.body.username || '').trim().toLowerCase();
    const fullName = String(req.body.fullName || '').trim();
    const password = String(req.body.password || '');
    const role = normalizeRole(req.body.role);

    if (!username || !/^[a-z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ success: false, error: 'Username must be 3–32 characters.' });
    if (!fullName) return res.status(400).json({ success: false, error: 'Full Name is required.' });
    if (password.length < 4) return res.status(400).json({ success: false, error: 'Password must be at least 4 characters.' });

    try {
        const existing = await findUserByUsername(cid, username);
        if (existing) return res.status(409).json({ success: false, error: `Username "${username}" already exists in this workspace.` });

        const newUser = {
            id: 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
            username, fullName, role,
            passwordHash: hashPassword(password),
            active: true,
            createdAt: new Date().toISOString()
        };

        if (pool) {
            await pool.query(
                `INSERT INTO ims_users (id, company_id, username, full_name, role, password_hash, active, created_at) VALUES ($1, $2, $3, $4, $5, $6, TRUE, NOW())`,
                [newUser.id, cid, newUser.username, newUser.fullName, newUser.role, newUser.passwordHash]
            );
        } else {
            const t = getLocalTenant(cid);
            t.users.push(newUser);
            saveLocalStore();
        }
        res.json({ success: true, user: { id: newUser.id, username, fullName, role, active: true, createdAt: newUser.createdAt } });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.put('/api/users/:id', requireAdmin, async (req, res) => {
    const cid = req.user.companyId;
    const id = String(req.params.id);
    const { fullName, role, active, password } = req.body || {};

    try {
        const allUsers = await listUsersSafe(cid);
        const target = allUsers.find(u => u.id === id);
        if (!target) return res.status(404).json({ success: false, error: 'User not found.' });

        const nextRole = role ? normalizeRole(role) : target.role;
        const nextActive = active !== undefined ? Boolean(active) : target.active;
        const otherActiveAdmins = allUsers.filter(u => u.id !== id && u.role === 'admin' && u.active);
        if (target.role === 'admin' && (nextRole !== 'admin' || !nextActive) && otherActiveAdmins.length === 0) {
            return res.status(400).json({ success: false, error: 'Cannot demote or disable the last active Administrator.' });
        }
        if (password && String(password).length < 4) return res.status(400).json({ success: false, error: 'New password must be at least 4 characters.' });

        if (pool) {
            await pool.query(`UPDATE ims_users SET full_name = $1, role = $2, active = $3 WHERE id = $4 AND company_id = $5`, [fullName ? String(fullName).trim() : target.fullName, nextRole, nextActive, id, cid]);
            if (password) await pool.query(`UPDATE ims_users SET password_hash = $1 WHERE id = $2 AND company_id = $3`, [hashPassword(password), id, cid]);
        } else {
            const t = getLocalTenant(cid);
            const u = t.users.find(x => x.id === id);
            if (u) {
                if (fullName) u.fullName = String(fullName).trim();
                u.role = nextRole;
                u.active = nextActive;
                if (password) u.passwordHash = hashPassword(password);
                saveLocalStore();
            }
        }
        res.json({ success: true, users: await listUsersSafe(cid) });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.delete('/api/users/:id', requireAdmin, async (req, res) => {
    const cid = req.user.companyId;
    const id = String(req.params.id);
    if (req.user.userId === id) return res.status(400).json({ success: false, error: 'You cannot delete your own account.' });

    try {
        const allUsers = await listUsersSafe(cid);
        const target = allUsers.find(u => u.id === id);
        if (!target) return res.status(404).json({ success: false, error: 'User not found.' });
        const otherActiveAdmins = allUsers.filter(u => u.id !== id && u.role === 'admin' && u.active);
        if (target.role === 'admin' && otherActiveAdmins.length === 0) return res.status(400).json({ success: false, error: 'Cannot delete the last active Administrator.' });

        if (pool) {
            await pool.query(`DELETE FROM ims_users WHERE id = $1 AND company_id = $2`, [id, cid]);
        } else {
            const t = getLocalTenant(cid);
            t.users = t.users.filter(x => x.id !== id);
            saveLocalStore();
        }
        res.json({ success: true, users: await listUsersSafe(cid) });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// ================= WHITE-LABEL COMPANY SETTINGS API =================
app.post('/api/settings/company', requireAdmin, async (req, res) => {
    const cid = req.user.companyId;
    try {
        const rawLogo = typeof req.body.logoDataUrl === 'string' ? req.body.logoDataUrl.trim() : undefined;
        if (rawLogo && rawLogo.length > 900000) return res.status(400).json({ success: false, error: 'Logo image is too large (max ~500KB).' });
        const current = await getCompanySettings(cid);
        const saved = await saveCompanySettings(cid, {
            companyName: String(req.body.companyName || '').trim() || current.companyName,
            shortName: String(req.body.shortName || '').trim() || current.shortName,
            subtitle: String(req.body.subtitle || '').trim() || current.subtitle,
            currencySymbol: String(req.body.currencySymbol || '').trim() || current.currencySymbol,
            currencyLocale: String(req.body.currencyLocale || '').trim() || current.currencyLocale,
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

// ================= CONCURRENT-SAFE ATOMIC DISPATCH & BULK ENDPOINTS =================
app.post('/api/dispatch/checkout', requireOperator, async (req, res) => {
    const cid = req.user.companyId;
    const { assetIds, eventName, handler, phone, expectedReturn, notes } = req.body || {};
    if (!Array.isArray(assetIds) || assetIds.length === 0) return res.status(400).json({ success: false, error: 'At least one asset must be scanned.' });
    if (!String(eventName || '').trim() || !String(handler || '').trim()) return res.status(400).json({ success: false, error: 'Event/Venue and Receiver/Handler are required.' });

    const operatorLabel = `${req.user.fullName} (${req.user.role.toUpperCase()})`;
    const todayCompact = new Date().toISOString().split('T')[0].replace(/-/g, '');
    const nowIso = new Date().toISOString();

    if (pool) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows: assetRows } = await client.query(
                `SELECT id, data FROM ims_assets WHERE company_id = $1 AND id = ANY($2::text[]) FOR UPDATE`,
                [cid, assetIds.map(String)]
            );
            const assetMap = new Map(assetRows.map(r => [r.id, r.data]));
            const { rows: cntRows } = await client.query(`SELECT count(*) AS cnt FROM ims_dispatches WHERE company_id = $1`, [cid]);
            const seq = String(parseInt(cntRows[0].cnt, 10) + 1).padStart(3, '0');
            const challanNo = cid === 'default' ? `DSP-${todayCompact}-${seq}` : `DSP-${req.user.companySlug.toUpperCase().slice(0, 4)}-${todayCompact}-${seq}`;

            const dispatchItems = [];
            const updatedAssets = [];
            for (const rawId of assetIds) {
                const asset = assetMap.get(String(rawId));
                if (!asset) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: `Asset ${rawId} not found.` }); }
                if (asset.status === 'Dispatched') { await client.query('ROLLBACK'); return res.status(409).json({ success: false, error: `Conflict: ${asset.tag} (${asset.name}) was already dispatched!` }); }
                if (asset.status === 'Retired') { await client.query('ROLLBACK'); return res.status(400).json({ success: false, error: `Cannot dispatch Retired asset: ${asset.tag}.` }); }
                dispatchItems.push({ assetId: asset.id, tag: asset.tag, name: asset.name, serial: asset.serial || '', category: asset.category || '', previousStatus: asset.status, returned: false, returnedAt: null });
                asset.status = 'Dispatched';
                asset.activeDispatchId = challanNo;
                updatedAssets.push(asset);
                await client.query(`UPDATE ims_assets SET status = 'Dispatched', data = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3`, [JSON.stringify(asset), asset.id, cid]);
            }

            const newDispatch = { id: challanNo, createdAt: nowIso, eventName: String(eventName).trim(), handler: String(handler).trim(), phone: String(phone || '').trim(), expectedReturn: String(expectedReturn || '').trim(), notes: String(notes || '').trim(), status: 'Out', operator: operatorLabel, items: dispatchItems };
            await client.query(`INSERT INTO ims_dispatches (id, company_id, status, data, updated_at) VALUES ($1, $2, 'Out', $3, NOW())`, [challanNo, cid, JSON.stringify(newDispatch)]);

            const tx = { id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'), timestamp: nowIso, type: 'Status Change', assetTag: challanNo, assetName: `${dispatchItems.length} Dispatched Item(s)`, details: `Storage House Check-Out to "${newDispatch.eventName}" via ${newDispatch.handler}. Tags: ${dispatchItems.map(i => i.tag).join(', ')}`, operator: operatorLabel };
            await client.query(`INSERT INTO ims_transactions (id, company_id, timestamp, data) VALUES ($1, $2, NOW(), $3)`, [tx.id, cid, JSON.stringify(tx)]);

            await client.query('COMMIT');
            return res.json({ success: true, dispatch: newDispatch, updatedAssets, transaction: tx });
        } catch (e) {
            await client.query('ROLLBACK');
            return res.status(500).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    }

    const t = getLocalTenant(cid);
    const seq = String((t.dispatches || []).length + 1).padStart(3, '0');
    const challanNo = `DSP-${todayCompact}-${seq}`;
    const dispatchItems = [];
    const updatedAssets = [];

    for (const rawId of assetIds) {
        const asset = (t.assets || []).find(a => String(a.id) === String(rawId));
        if (!asset) return res.status(404).json({ success: false, error: `Asset ${rawId} not found.` });
        if (asset.status === 'Dispatched') return res.status(409).json({ success: false, error: `Conflict: ${asset.tag} was already dispatched!` });
        if (asset.status === 'Retired') return res.status(400).json({ success: false, error: `Cannot dispatch Retired asset: ${asset.tag}.` });
        dispatchItems.push({ assetId: asset.id, tag: asset.tag, name: asset.name, serial: asset.serial || '', category: asset.category || '', previousStatus: asset.status, returned: false, returnedAt: null });
    }
    dispatchItems.forEach(di => {
        const asset = t.assets.find(a => String(a.id) === String(di.assetId));
        if (asset) { asset.status = 'Dispatched'; asset.activeDispatchId = challanNo; updatedAssets.push(asset); }
    });
    const newDispatch = { id: challanNo, createdAt: nowIso, eventName: String(eventName).trim(), handler: String(handler).trim(), phone: String(phone || '').trim(), expectedReturn: String(expectedReturn || '').trim(), notes: String(notes || '').trim(), status: 'Out', operator: operatorLabel, items: dispatchItems };
    t.dispatches.unshift(newDispatch);
    const tx = { id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'), timestamp: nowIso, type: 'Status Change', assetTag: challanNo, assetName: `${dispatchItems.length} Dispatched Item(s)`, details: `Storage House Check-Out to "${newDispatch.eventName}" via ${newDispatch.handler}. Tags: ${dispatchItems.map(i => i.tag).join(', ')}`, operator: operatorLabel };
    t.transactions.unshift(tx);
    saveLocalStore();
    return res.json({ success: true, dispatch: newDispatch, updatedAssets, transaction: tx });
});

app.post('/api/dispatch/checkin', requireOperator, async (req, res) => {
    const cid = req.user.companyId;
    const { dispatchId, assetTags, markAll } = req.body || {};
    if (!dispatchId) return res.status(400).json({ success: false, error: 'dispatchId is required.' });

    const operatorLabel = `${req.user.fullName} (${req.user.role.toUpperCase()})`;
    const nowIso = new Date().toISOString();
    const tagsUpper = Array.isArray(assetTags) ? assetTags.map(t => String(t).trim().toUpperCase()) : [];

    if (pool) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows } = await client.query(`SELECT data FROM ims_dispatches WHERE id = $1 AND company_id = $2 FOR UPDATE`, [String(dispatchId), cid]);
            if (rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Dispatch not found.' }); }
            const dsp = rows[0].data;
            const checkedInItems = [];
            const updatedAssets = [];

            for (const item of dsp.items) {
                if (item.returned) continue;
                if (!Boolean(markAll) && !tagsUpper.includes(String(item.tag || '').toUpperCase())) continue;
                item.returned = true; item.returnedAt = nowIso; item.checkedInBy = operatorLabel;
                checkedInItems.push(item);

                const { rows: aRows } = await client.query(
                    `SELECT id, data FROM ims_assets WHERE company_id = $1 AND (id = $2 OR UPPER(tag) = UPPER($3)) FOR UPDATE`,
                    [cid, String(item.assetId || ''), String(item.tag || '')]
                );
                if (aRows.length > 0) {
                    const asset = aRows[0].data;
                    asset.status = asset.assignedUser ? 'Assigned' : 'Available';
                    delete asset.activeDispatchId;
                    updatedAssets.push(asset);
                    await client.query(`UPDATE ims_assets SET status = $1, data = $2, updated_at = NOW() WHERE id = $3 AND company_id = $4`, [asset.status, JSON.stringify(asset), aRows[0].id, cid]);
                }
            }
            if (checkedInItems.length === 0) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, error: 'No unreturned matching items.' }); }

            const remaining = dsp.items.filter(i => !i.returned).length;
            dsp.status = remaining === 0 ? 'Returned' : 'Partial Return';
            await client.query(`UPDATE ims_dispatches SET status = $1, data = $2, updated_at = NOW() WHERE id = $3 AND company_id = $4`, [dsp.status, JSON.stringify(dsp), dsp.id, cid]);

            const tx = { id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'), timestamp: nowIso, type: 'Return', assetTag: checkedInItems.length === 1 ? checkedInItems[0].tag : dsp.id, assetName: checkedInItems.length === 1 ? checkedInItems[0].name : `${checkedInItems.length} Returned Item(s)`, details: `Checked back into storage from ${dsp.id} (${dsp.eventName}). Remaining out: ${remaining}.`, operator: operatorLabel };
            await client.query(`INSERT INTO ims_transactions (id, company_id, timestamp, data) VALUES ($1, $2, NOW(), $3)`, [tx.id, cid, JSON.stringify(tx)]);

            await client.query('COMMIT');
            return res.json({ success: true, dispatch: dsp, updatedAssets, transaction: tx, checkedInCount: checkedInItems.length });
        } catch (e) {
            await client.query('ROLLBACK');
            return res.status(500).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    }

    const t = getLocalTenant(cid);
    const dsp = (t.dispatches || []).find(d => d.id === String(dispatchId));
    if (!dsp) return res.status(404).json({ success: false, error: 'Dispatch not found.' });
    const checkedInItems = [];
    const updatedAssets = [];
    for (const item of dsp.items) {
        if (item.returned) continue;
        if (!Boolean(markAll) && !tagsUpper.includes(String(item.tag || '').toUpperCase())) continue;
        item.returned = true; item.returnedAt = nowIso; item.checkedInBy = operatorLabel;
        checkedInItems.push(item);
        const asset = (t.assets || []).find(a => a.id === item.assetId || String(a.tag || '').toUpperCase() === String(item.tag || '').toUpperCase());
        if (asset) { asset.status = asset.assignedUser ? 'Assigned' : 'Available'; delete asset.activeDispatchId; updatedAssets.push(asset); }
    }
    if (checkedInItems.length === 0) return res.status(400).json({ success: false, error: 'No unreturned matching items.' });
    const remaining = dsp.items.filter(i => !i.returned).length;
    dsp.status = remaining === 0 ? 'Returned' : 'Partial Return';
    const tx = { id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'), timestamp: nowIso, type: 'Return', assetTag: checkedInItems.length === 1 ? checkedInItems[0].tag : dsp.id, assetName: checkedInItems.length === 1 ? checkedInItems[0].name : `${checkedInItems.length} Returned Item(s)`, details: `Checked back into storage from ${dsp.id} (${dsp.eventName}). Remaining out: ${remaining}.`, operator: operatorLabel };
    t.transactions.unshift(tx);
    saveLocalStore();
    return res.json({ success: true, dispatch: dsp, updatedAssets, transaction: tx, checkedInCount: checkedInItems.length });
});

app.post('/api/bulk/adjust', requireOperator, async (req, res) => {
    const cid = req.user.companyId;
    const { id, action, quantity, eventName, handler, notes } = req.body || {};
    const qty = parseInt(quantity, 10);
    if (!id || !['in', 'out', 'return', 'damaged'].includes(action) || !Number.isFinite(qty) || qty <= 0) {
        return res.status(400).json({ success: false, error: 'Valid item id, action, and positive quantity are required.' });
    }

    const operatorLabel = `${req.user.fullName} (${req.user.role.toUpperCase()})`;
    const nowIso = new Date().toISOString();

    const applyBulkMutation = (item) => {
        item.totalQty = Number(item.totalQty) || 0;
        item.availableQty = Number(item.availableQty) || 0;
        item.outQty = Number(item.outQty) || 0;
        if (action === 'in') { item.totalQty += qty; item.availableQty += qty; }
        else if (action === 'out') { if (qty > item.availableQty) throw new Error(`Only ${item.availableQty} ${item.unit || 'pcs'} available.`); item.availableQty -= qty; item.outQty += qty; }
        else if (action === 'return') { const r = Math.min(qty, item.outQty > 0 ? item.outQty : qty); item.outQty = Math.max(0, item.outQty - r); item.availableQty = Math.min(item.totalQty, item.availableQty + r); }
        else if (action === 'damaged') { if (qty > item.availableQty) throw new Error(`Only ${item.availableQty} available.`); item.availableQty -= qty; item.totalQty = Math.max(0, item.totalQty - qty); }
        item.updatedAt = nowIso;
        return item;
    };

    const actionLabels = { in: `Stock In (+${qty})`, out: `Issued Out (-${qty})`, return: `Returned (+${qty})`, damaged: `Damaged/Used (-${qty})` };

    if (pool) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows } = await client.query(`SELECT data FROM ims_bulk_stock WHERE id = $1 AND company_id = $2 FOR UPDATE`, [String(id), cid]);
            if (rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Bulk item not found.' }); }
            const item = applyBulkMutation(rows[0].data);
            await client.query(`UPDATE ims_bulk_stock SET data = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3`, [JSON.stringify(item), item.id, cid]);
            const tx = { id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'), timestamp: nowIso, type: action === 'return' ? 'Return' : 'Bulk Stock', assetTag: item.sku, assetName: `${item.name} (${qty} ${item.unit || 'pcs'})`, details: `${actionLabels[action]}${eventName ? ' • ' + eventName : ''}${handler ? ' • ' + handler : ''}${notes ? ' • ' + notes : ''}`, operator: operatorLabel };
            await client.query(`INSERT INTO ims_transactions (id, company_id, timestamp, data) VALUES ($1, $2, NOW(), $3)`, [tx.id, cid, JSON.stringify(tx)]);
            await client.query('COMMIT');
            return res.json({ success: true, item, transaction: tx });
        } catch (e) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: e.message });
        } finally {
            client.release();
        }
    }

    const t = getLocalTenant(cid);
    const item = (t.bulkStock || []).find(b => b.id === String(id));
    if (!item) return res.status(404).json({ success: false, error: 'Bulk item not found.' });
    try { applyBulkMutation(item); } catch (e) { return res.status(400).json({ success: false, error: e.message }); }
    const tx = { id: 'TX-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex'), timestamp: nowIso, type: action === 'return' ? 'Return' : 'Bulk Stock', assetTag: item.sku, assetName: `${item.name} (${qty} ${item.unit || 'pcs'})`, details: `${actionLabels[action]}${eventName ? ' • ' + eventName : ''}${handler ? ' • ' + handler : ''}${notes ? ' • ' + notes : ''}`, operator: operatorLabel };
    t.transactions.unshift(tx);
    saveLocalStore();
    return res.json({ success: true, item, transaction: tx });
});

// ================= PER-RECORD CONCURRENT-SAFE CRUD =================
app.post('/api/records/:collection/upsert', requireOperator, async (req, res) => {
    const collection = req.params.collection;
    if (!COLLECTION_TABLE_MAP[collection]) return res.status(400).json({ success: false, error: 'Invalid collection.' });
    if (collection === 'vendors' && req.user.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin required for vendors.' });
    try {
        const saved = await upsertSingleRecord(req.user.companyId, collection, req.body || {});
        res.json({ success: true, record: saved });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.delete('/api/records/:collection/:id', requireAdmin, async (req, res) => {
    const collection = req.params.collection;
    if (!COLLECTION_TABLE_MAP[collection]) return res.status(400).json({ success: false, error: 'Invalid collection.' });
    try {
        await deleteSingleRecord(req.user.companyId, collection, req.params.id);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// ================= FULL STATE LOAD & SYNC (SCOPED TO COMPANY) =================
app.get('/api/db/state', requireAuth, async (req, res) => {
    try {
        const data = await getFullStateData(req.user.companyId);
        res.json({
            success: true,
            mode: pool ? 'neon-postgresql' : 'local-server',
            company: { id: req.user.companyId, slug: req.user.companySlug, name: data.companySettings.companyName },
            lanUrls: getLanUrls(PORT),
            data
        });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.post('/api/db/sync-all', requireOperator, async (req, res) => {
    const cid = req.user.companyId;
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
                    if (isAdmin) {
                        const keepIds = items.map(x => String(x.id || '')).filter(Boolean);
                        if (keepIds.length === 0) await client.query(`DELETE FROM ${table} WHERE company_id = $1`, [cid]);
                        else await client.query(`DELETE FROM ${table} WHERE company_id = $1 AND NOT (id = ANY($2::text[]))`, [cid, keepIds]);
                    }
                    for (const rec of items) {
                        const id = String(rec.id || crypto.randomUUID());
                        rec.id = id;
                        if (colName === 'assets') {
                            await client.query(`INSERT INTO ims_assets (id, company_id, tag, status, data, updated_at) VALUES ($1, $2, $3, $4, $5, NOW()) ON CONFLICT (id) DO UPDATE SET tag = EXCLUDED.tag, status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW() WHERE ims_assets.company_id = $2`, [id, cid, rec.tag || '', rec.status || 'Available', JSON.stringify(rec)]);
                        } else if (colName === 'vendors') {
                            await client.query(`INSERT INTO ims_vendors (id, company_id, data, updated_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW() WHERE ims_vendors.company_id = $2`, [id, cid, JSON.stringify(rec)]);
                        } else if (colName === 'maintenance') {
                            await client.query(`INSERT INTO ims_maintenance (id, company_id, asset_id, data, updated_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (id) DO UPDATE SET asset_id = EXCLUDED.asset_id, data = EXCLUDED.data, updated_at = NOW() WHERE ims_maintenance.company_id = $2`, [id, cid, rec.assetId || '', JSON.stringify(rec)]);
                        } else if (colName === 'dispatches') {
                            await client.query(`INSERT INTO ims_dispatches (id, company_id, status, data, updated_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data, updated_at = NOW() WHERE ims_dispatches.company_id = $2`, [id, cid, rec.status || 'Out', JSON.stringify(rec)]);
                        } else if (colName === 'bulkStock') {
                            await client.query(`INSERT INTO ims_bulk_stock (id, company_id, sku, data, updated_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (id) DO UPDATE SET sku = EXCLUDED.sku, data = EXCLUDED.data, updated_at = NOW() WHERE ims_bulk_stock.company_id = $2`, [id, cid, rec.sku || '', JSON.stringify(rec)]);
                        } else if (colName === 'transactions') {
                            const ts = rec.timestamp && !isNaN(Date.parse(rec.timestamp)) ? new Date(rec.timestamp) : new Date();
                            await client.query(`INSERT INTO ims_transactions (id, company_id, timestamp, data) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET timestamp = EXCLUDED.timestamp, data = EXCLUDED.data WHERE ims_transactions.company_id = $2`, [id, cid, ts, JSON.stringify(rec)]);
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
                            await client.query(`INSERT INTO ims_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [settingDbKey(cid, sk), JSON.stringify(data[sk])]);
                        }
                    }
                }
                await client.query('COMMIT');
                return res.json({ success: true, message: 'Synced to Neon Multi-Tenant PostgreSQL.' });
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        }

        const t = getLocalTenant(cid);
        const allowedKeys = isAdmin
            ? ['assets', 'vendors', 'employees', 'maintenance', 'transactions', 'categories', 'departments', 'dispatches', 'bulkStock', 'companySettings']
            : ['assets', 'maintenance', 'transactions', 'dispatches', 'bulkStock'];
        for (const k of allowedKeys) {
            if (data[k] !== undefined) t[k] = data[k];
        }
        saveLocalStore();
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
        console.log('DATABASE MODE: Cloud — Neon Multi-Company Relational PostgreSQL.');
    } else {
        console.log(`DATABASE MODE: Local Office Server (Multi-Company) — ${LOCAL_DB_PATH}`);
    }
    console.log('=============================================================\n');
});
