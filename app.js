// IMS IT Asset & Inventory Manager - Core Application Engine (Upgraded v2.0)

// Global state holding database records and authentication role
let state = {
    assets: [],
    vendors: [],
    employees: [],
    maintenance: [],
    transactions: [],
    dispatches: [],
    bulkStock: [],
    companySettings: {
        companyName: 'Integrated Marketing Services Ltd.',
        shortName: 'IMS',
        subtitle: 'IT Asset & Storage Inventory',
        currencySymbol: '৳',
        currencyLocale: 'en-IN',
        address: 'Dhaka, Bangladesh',
        phone: '',
        email: '',
        logoDataUrl: ''
    },
    categories: ['Laptop', 'Computer', 'Printer', 'UPS', 'Accessory', 'Monitor', 'Scanner'],
    departments: ['IT Consultant', 'Studio', 'Human Resources', 'Finance & Accounts', 'IT', 'Operations', 'Business Development', 'Outsourcing', 'CLAN'],
    theme: 'dark',
    role: 'guest', // 'guest', 'admin', 'storekeeper', 'viewer'
    isAdmin: false,
    canOperate: false,
    currentUser: null,
    company: { id: 'default', slug: 'ims', name: 'Integrated Marketing Services Ltd.' },
    serverMode: 'local-browser', // 'neon-postgresql', 'local-server', 'local-browser'
    mediaStorage: { enabled: false, provider: 'inline-compressed', label: 'Database Inline (Auto-Compressed)' },
    lanUrls: [],
    authToken: '',
    adminPassword: 'queenbee',
    staffPassword: 'ims'
};

// Cloud database connectivity flags
window.IMS_NEON_ACTIVE = false;
let neonCloudInitialSyncDone = false;

// Global Chart instance references
let categoryChart = null;
let departmentChart = null;

// Table Sort configuration
let sortConfig = {
    column: 'tag',
    direction: 'asc'
};

// Pagination configurations
let paginationConfig = {
    currentPage: 1,
    pageSize: 20
};

let dashboardMaintPagination = {
    currentPage: 1,
    pageSize: 5
};

let logsPagination = {
    currentPage: 1,
    pageSize: 50
};

// Dashboard active maintenance tab ('logs' or 'cost')
let activeMaintTab = 'logs';

// Temporary Base64/URL stores for file attachments inside forms
let tempAttachedPhotos = [];
let tempAttachedInvoice = '';
let tempMaintInvoice = '';
let pendingMediaUploads = 0;
let activeDrawerAssetId = '';
let activeDrawerPhotoIndex = 0;
const MAX_ASSET_PHOTOS = 12;

function getAssetPhotos(asset) {
    if (!asset) return [];
    const list = [];
    if (Array.isArray(asset.attachedPhotos)) {
        asset.attachedPhotos.forEach(p => {
            if (p && typeof p === 'string' && !list.includes(p)) list.push(p);
        });
    }
    if (asset.attachedPhoto && typeof asset.attachedPhoto === 'string' && !list.includes(asset.attachedPhoto)) {
        list.unshift(asset.attachedPhoto);
    }
    return list;
}

function setAssetPhotos(asset, photosArr) {
    if (!asset) return;
    const clean = [];
    (Array.isArray(photosArr) ? photosArr : []).forEach(p => {
        if (p && typeof p === 'string' && !clean.includes(p)) clean.push(p);
    });
    asset.attachedPhotos = clean.slice(0, MAX_ASSET_PHOTOS);
    asset.attachedPhoto = asset.attachedPhotos[0] || '';
}

// ================= SECURITY / ESCAPING HELPERS =================
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getCompanySettings() {
    return Object.assign({
        companyName: 'Integrated Marketing Services Ltd.',
        shortName: 'IMS',
        subtitle: 'IT Asset & Storage Inventory',
        currencySymbol: '৳',
        currencyLocale: 'en-IN',
        address: 'Dhaka, Bangladesh',
        phone: '',
        email: '',
        logoDataUrl: ''
    }, state.companySettings || {});
}

function getActiveLogoSrc(absoluteForPrint = false) {
    const cs = getCompanySettings();
    if (cs.logoDataUrl) return cs.logoDataUrl;
    const localLogo = localStorage.getItem('ims_custom_logo');
    if (localLogo) return localLogo;
    return absoluteForPrint ? `${window.location.origin}/image/IMS-Logo-C.png` : 'image/IMS-Logo-C.png';
}

function formatTaka(val) {
    const cs = getCompanySettings();
    const num = parseFloat(val) || 0;
    return cs.currencySymbol + num.toLocaleString(cs.currencyLocale || 'en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatCurrencyInt(val) {
    const cs = getCompanySettings();
    const num = Math.round(parseFloat(val) || 0);
    return cs.currencySymbol + num.toLocaleString(cs.currencyLocale || 'en-IN');
}

function getCurrentOperatorLabel() {
    if (state.currentUser && state.currentUser.fullName) {
        return `${state.currentUser.fullName} (${String(state.role || 'user').toUpperCase()})`;
    }
    return `Operator (${String(state.role || 'admin').toUpperCase()})`;
}

function getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (state.authToken) {
        headers['Authorization'] = `Bearer ${state.authToken}`;
    }
    return headers;
}

// ================= DOM ELEMENT REFERENCES =================
const DOM = {
    // Auth elements
    loginOverlay: document.getElementById('login-overlay'),
    loginForm: document.getElementById('login-form'),
    loginUsername: document.getElementById('login-username'),
    loginPassword: document.getElementById('login-password'),
    loginErrorMsg: document.getElementById('login-error-msg'),
    loginSubmitBtn: document.getElementById('login-submit-btn'),
    logoutBtn: document.getElementById('logout-btn'),
    appWrapper: document.getElementById('app-wrapper'),
    roleDisplayBadge: document.getElementById('role-display-badge'),

    // Navigation
    tabButtons: document.querySelectorAll('.tab-btn'),
    tabContents: document.querySelectorAll('.tab-content'),
    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    themeIconPath: document.getElementById('theme-icon-path'),

    // Settings Operations
    settingsSeedBtn: document.getElementById('settings-seed-btn'),
    settingsResetBtn: document.getElementById('settings-reset-btn'),
    changePasswordForm: document.getElementById('change-password-form'),
    changePasswordRole: document.getElementById('change-password-role'),
    oldPasswordInput: document.getElementById('old-password'),
    newPasswordInput: document.getElementById('new-password'),
    confirmPasswordInput: document.getElementById('confirm-password'),
    neonSyncDetails: document.getElementById('neon-sync-details'),
    btnNeonPull: document.getElementById('btn-neon-pull'),
    btnNeonPush: document.getElementById('btn-neon-push'),

    // Cloud Sync Badge
    syncStatusBadge: document.getElementById('sync-status-badge'),

    // Dashboard KPIs
    dashLiveSummary: document.getElementById('dash-live-summary'),
    pillAvailableStock: document.getElementById('pill-available-stock'),
    pillAvailableText: document.getElementById('pill-available-text'),
    pillDispatchedStock: document.getElementById('pill-dispatched-stock'),
    pillDispatchedText: document.getElementById('pill-dispatched-text'),
    pillWarrantyAlerts: document.getElementById('pill-warranty-alerts'),
    pillWarrantyText: document.getElementById('pill-warranty-text'),
    dashQuickDispatchBtn: document.getElementById('dash-quick-dispatch-btn'),
    dashQuickAddBtn: document.getElementById('dash-quick-add-btn'),
    dashQuickExportBtn: document.getElementById('dash-quick-export-btn'),
    kpiWorkstations: document.getElementById('kpi-workstations'),
    kpiDeploymentRate: document.getElementById('kpi-deployment-rate'),
    kpiDeploymentBar: document.getElementById('kpi-deployment-bar'),
    kpiDeploymentSub: document.getElementById('kpi-deployment-sub'),
    kpiMaintenance: document.getElementById('kpi-maintenance'),
    kpiVendors: document.getElementById('kpi-vendors'),
    kpiTotalValue: document.getElementById('kpi-total-value'),
    kpiUnpaidCost: document.getElementById('kpi-unpaid-cost'),
    kpiUnpaidCount: document.getElementById('kpi-unpaid-count'),
    dashboardMaintContainer: document.getElementById('dashboard-maint-container'),
    dashboardMaintPagination: document.getElementById('dashboard-maint-pagination'),
    dashboardMaintInfo: document.getElementById('dashboard-maint-info'),
    btnDashMaintPrev: document.getElementById('btn-dash-maint-prev'),
    btnDashMaintNext: document.getElementById('btn-dash-maint-next'),
    btnMaintTabLogs: document.getElementById('btn-maint-tab-logs'),
    btnMaintTabCost: document.getElementById('btn-maint-tab-cost'),
    dashboardMaintCostContainer: document.getElementById('dashboard-maint-cost-container'),

    // Inventory Controls
    inventorySearch: document.getElementById('inventory-search'),
    filterCategory: document.getElementById('filter-category'),
    filterDepartment: document.getElementById('filter-department'),
    filterStatus: document.getElementById('filter-status'),
    filterWarranty: document.getElementById('filter-warranty'),
    btnClearFilters: document.getElementById('btn-clear-filters'),
    inventoryTableBody: document.getElementById('inventory-table-body'),
    inventoryEmptyState: document.getElementById('inventory-empty-state'),
    inventoryPagination: document.getElementById('inventory-pagination'),
    paginationLimit: document.getElementById('pagination-limit'),
    paginationInfo: document.getElementById('pagination-info'),
    btnPagePrev: document.getElementById('btn-page-prev'),
    btnPageNext: document.getElementById('btn-page-next'),
    paginationPagesContainer: document.getElementById('pagination-pages-container'),
    addAssetBtn: document.getElementById('add-asset-btn'),
    exportCsvBtn: document.getElementById('export-csv-btn'),
    importCsvFile: document.getElementById('import-csv-file'),
    exportVendorsCsvBtn: document.getElementById('export-vendors-csv-btn'),
    importVendorsCsvFile: document.getElementById('import-vendors-csv-file'),
    exportMaintCsvBtn: document.getElementById('export-maint-csv-btn'),
    importMaintCsvFile: document.getElementById('import-maint-csv-file'),

    // Table Headers for sorting
    thTag: document.getElementById('th-tag'),
    thName: document.getElementById('th-name'),
    thCategory: document.getElementById('th-category'),
    thStatus: document.getElementById('th-status'),
    thUser: document.getElementById('th-user'),

    // Drawer Panel
    assetDrawer: document.getElementById('asset-drawer'),
    assetDrawerBackdrop: document.getElementById('asset-drawer-backdrop'),
    drawerCloseBtn: document.getElementById('drawer-close-btn'),
    drawerTag: document.getElementById('drawer-tag'),
    drawerTitle: document.getElementById('drawer-title'),
    drawerStatus: document.getElementById('drawer-status'),
    drawerAssignmentDesc: document.getElementById('drawer-assignment-desc'),
    drawerAssignmentActions: document.getElementById('drawer-assignment-actions'),
    drawerBrandModel: document.getElementById('drawer-brand-model'),
    drawerSerial: document.getElementById('drawer-serial'),
    drawerSpecs: document.getElementById('drawer-specs'),
    drawerPrice: document.getElementById('drawer-price'),
    drawerVendorName: document.getElementById('drawer-vendor-name'),
    drawerVendorMobile: document.getElementById('drawer-vendor-mobile'),
    drawerPurchaseDate: document.getElementById('drawer-purchase-date'),
    drawerWarrantyExpiry: document.getElementById('drawer-warranty-expiry'),
    drawerWarrantyBadge: document.getElementById('drawer-warranty-badge'),
    btnDrawerExtendWarranty: document.getElementById('btn-drawer-extend-warranty'),
    drawerMaintenanceList: document.getElementById('drawer-maintenance-list'),
    drawerEditBtn: document.getElementById('drawer-edit-btn'),
    drawerRetireBtn: document.getElementById('drawer-retire-btn'),
    drawerDeleteBtn: document.getElementById('drawer-delete-btn'),
    drawerPrintHandoverBtn: document.getElementById('drawer-print-handover-btn'),
    drawerPrintQrBtn: document.getElementById('drawer-print-qr-btn'),
    printBulkQrBtn: document.getElementById('print-bulk-qr-btn'),
    btnDrawerAddMaintenance: document.getElementById('btn-drawer-add-maintenance'),

    // Attachments drawer display
    drawerPhotoContainer: document.getElementById('drawer-photo-container'),
    drawerPhotoImg: document.getElementById('drawer-photo-img'),
    drawerInvoiceRow: document.getElementById('drawer-invoice-row'),
    drawerInvoiceDownloadBtn: document.getElementById('drawer-invoice-download-btn'),
    drawerNotesRow: document.getElementById('drawer-notes-row'),
    drawerNotes: document.getElementById('drawer-notes'),

    // Lightbox modal elements
    lightboxOverlay: document.getElementById('lightbox-overlay'),
    lightboxImg: document.getElementById('lightbox-img'),

    // Vendors View
    vendorsSearch: document.getElementById('vendors-search'),
    vendorsGridContainer: document.getElementById('vendors-grid-container'),
    vendorsEmptyState: document.getElementById('vendors-empty-state'),
    addVendorBtn: document.getElementById('add-vendor-btn'),

    // Logs View
    logsSearch: document.getElementById('logs-search'),
    filterLogType: document.getElementById('filter-log-type'),
    logsTableBody: document.getElementById('logs-table-body'),
    logsEmptyState: document.getElementById('logs-empty-state'),
    logsPagination: document.getElementById('logs-pagination'),
    logsPaginationInfo: document.getElementById('logs-pagination-info'),
    btnLogsPrev: document.getElementById('btn-logs-prev'),
    btnLogsNext: document.getElementById('btn-logs-next'),
    clearLogsBtn: document.getElementById('clear-logs-btn'),

    // Asset Modal Elements
    assetModal: document.getElementById('asset-modal'),
    assetForm: document.getElementById('asset-form'),
    assetFormId: document.getElementById('asset-form-id'),
    assetModalTitle: document.getElementById('asset-modal-title'),
    assetNameInput: document.getElementById('asset-name'),
    assetTagPrefix: document.getElementById('asset-tag-prefix'),
    assetTagInput: document.getElementById('asset-tag'),
    assetTagHint: document.getElementById('asset-tag-hint'),
    btnAutoGenerateTag: document.getElementById('btn-auto-generate-tag'),
    assetCategoryInput: document.getElementById('asset-category'),
    assetBrandInput: document.getElementById('asset-brand'),
    assetModelInput: document.getElementById('asset-model'),
    assetSerialInput: document.getElementById('asset-serial'),
    assetSpecsInput: document.getElementById('asset-specs'),
    assetPriceInput: document.getElementById('asset-price'),
    assetVendorSelect: document.getElementById('asset-vendor'),
    assetPurchaseDateInput: document.getElementById('asset-purchase-date'),
    assetWarrantyInput: document.getElementById('asset-warranty'),
    assetNotesInput: document.getElementById('asset-notes'),

    // Upload controls inside form
    assetPhotoInput: document.getElementById('asset-photo-input'),
    assetInvoiceInput: document.getElementById('asset-invoice-input'),
    photoFileStatus: document.getElementById('photo-file-status'),
    invoiceFileStatus: document.getElementById('invoice-file-status'),
    btnRemovePhoto: document.getElementById('btn-remove-photo'),
    btnRemoveInvoice: document.getElementById('btn-remove-invoice'),

    // Assign Modal Elements
    assignModal: document.getElementById('assign-modal'),
    assignForm: document.getElementById('assign-form'),
    assignFormAssetId: document.getElementById('assign-form-asset-id'),
    assignAssetName: document.getElementById('assign-asset-name'),
    assignUserInput: document.getElementById('assign-user'),
    assignDeptSelect: document.getElementById('assign-dept'),
    employeesListDatalist: document.getElementById('employees-list'),

    // Maintenance Modal Elements
    maintenanceModal: document.getElementById('maintenance-modal'),
    maintenanceForm: document.getElementById('maintenance-form'),
    maintenanceFormAssetId: document.getElementById('maintenance-form-asset-id'),
    maintenanceFormLogId: document.getElementById('maintenance-form-log-id'),
    maintenanceModalTitle: document.getElementById('maintenance-modal-title'),
    maintenanceAssetDisplay: document.getElementById('maintenance-asset-display'),
    maintPartInput: document.getElementById('maint-part'),
    maintCostInput: document.getElementById('maint-cost'),
    maintVendorSelect: document.getElementById('maint-vendor'),
    maintDateInput: document.getElementById('maint-date'),
    maintStatusSelect: document.getElementById('maint-status'),
    maintDescInput: document.getElementById('maint-desc'),
    maintReasonInput: document.getElementById('maint-reason'),
    maintInvoiceInput: document.getElementById('maint-invoice-input'),
    maintInvoiceStatus: document.getElementById('maint-invoice-status'),
    btnRemoveMaintInvoice: document.getElementById('btn-remove-maint-invoice'),

    // Vendor Modal Elements
    vendorModal: document.getElementById('vendor-modal'),
    vendorForm: document.getElementById('vendor-form'),
    vendorFormId: document.getElementById('vendor-form-id'),
    vendorModalTitle: document.getElementById('vendor-modal-title'),
    vendorNameInput: document.getElementById('vendor-name'),
    vendorContactInput: document.getElementById('vendor-contact'),
    vendorMobileInput: document.getElementById('vendor-mobile'),
    vendorEmailInput: document.getElementById('vendor-email'),
    vendorAddressInput: document.getElementById('vendor-address'),
    vendorNotesInput: document.getElementById('vendor-notes')
};

// ================= APP INITIALIZATION =================
document.addEventListener('DOMContentLoaded', async () => {
    loadTheme();
    loadState();
    setupEventListeners();
    checkCustomLogo();
    await checkServerStatus();
    await checkActiveSession();
});

// ================= AUTHENTICATION HANDLERS =================
function showLoginError(msg) {
    if (!DOM.loginErrorMsg) return;
    if (msg) {
        DOM.loginErrorMsg.textContent = msg;
        DOM.loginErrorMsg.style.display = 'block';
    } else {
        DOM.loginErrorMsg.textContent = '';
        DOM.loginErrorMsg.style.display = 'none';
    }
}

async function checkServerStatus() {
    const savedSlug = (localStorage.getItem('ims_company_slug') || 'ims').trim().toLowerCase();
    try {
        const res = await fetch(`/api/db/status?company=${encodeURIComponent(savedSlug)}`);
        if (res.ok) {
            const status = await res.json();
            if (status && status.companySettings) {
                state.companySettings = Object.assign({}, getCompanySettings(), status.companySettings);
                applyCompanyBranding();
            }
            state.lanUrls = Array.isArray(status.lanUrls) ? status.lanUrls : [];
            if (status && status.mediaStorage) {
                state.mediaStorage = status.mediaStorage;
            }
            if (status && status.connected && (status.mode === 'neon-postgresql' || status.mode === 'local-server')) {
                window.IMS_NEON_ACTIVE = true;
                state.serverMode = status.mode;
                updateNeonSettingsInfo(true, status.mode, state.lanUrls);
            } else {
                window.IMS_NEON_ACTIVE = false;
                state.serverMode = 'local-browser';
                updateNeonSettingsInfo(false, 'local-browser', []);
            }
        }
    } catch {
        window.IMS_NEON_ACTIVE = false;
        state.serverMode = 'local-browser';
        updateNeonSettingsInfo(false, 'local-browser', []);
    }
    const desktopBtn = document.getElementById('btn-desktop-server-mode');
    if (desktopBtn && window.imsDesktop) {
        desktopBtn.style.display = 'inline-flex';
    }
}

function updateNeonSettingsInfo(connected, mode = 'local-browser', lanUrls = []) {
    if (DOM.neonSyncDetails) {
        const mediaLine = state.mediaStorage && state.mediaStorage.enabled
            ? '<br>📦 <strong>Media Storage:</strong> <span style="color: var(--color-success); font-weight:600;">Cloudflare R2 Active (10 GB Free)</span> — photos &amp; PDFs stored outside PostgreSQL.'
            : '<br>📦 <strong>Media Storage:</strong> Auto-Compressed Inline (Add Cloudflare R2 keys in Render to unlock <strong>10 GB Free</strong> cloud media).';
        if (connected && mode === 'neon-postgresql') {
            DOM.neonSyncDetails.innerHTML = '☁️ <strong>Cloud Mode — Neon Relational PostgreSQL Active.</strong> Concurrent-safe per-record sync is active across all Windows PCs, browsers, and mobile scanners.' + mediaLine;
        } else if (connected && mode === 'local-server') {
            DOM.neonSyncDetails.innerHTML = '🏢 <strong>Local Office Server Mode Active.</strong> Data is saved persistently on this host PC\'s local database. All office PCs & phones on the same Wi-Fi can connect using the LAN URL below.' + mediaLine;
        } else {
            DOM.neonSyncDetails.innerHTML = '💻 <strong>Offline Browser Cache Mode.</strong> Start the Node server (<code>npm start</code>) for Local Office LAN Mode, or set <code>DATABASE_URL</code> for Neon Cloud Sync.';
        }
    }

    const lanBox = document.getElementById('lan-access-box');
    const lanList = document.getElementById('lan-urls-list');
    if (lanBox && lanList) {
        if (connected && mode === 'local-server' && Array.isArray(lanUrls) && lanUrls.length > 0) {
            lanBox.style.display = 'block';
            lanList.innerHTML = lanUrls.map(u => `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                    <span>${escapeHtml(u)}</span>
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="navigator.clipboard && navigator.clipboard.writeText('${escapeHtml(u)}').then(() => alert('Copied Office LAN URL: ${escapeHtml(u)}'))">Copy</button>
                </div>
            `).join('');
        } else {
            lanBox.style.display = 'none';
        }
    }
}

function getSyncedBadgeText() {
    if (!window.IMS_NEON_ACTIVE) return 'OFFLINE';
    return state.serverMode === 'local-server' ? '🏢 LOCAL' : '☁️ CLOUD';
}

async function checkActiveSession() {
    const savedRole = localStorage.getItem('ims_role');
    const savedToken = localStorage.getItem('ims_auth_token') || '';
    let savedUser = null;
    try { savedUser = JSON.parse(localStorage.getItem('ims_current_user') || 'null'); } catch {}
    state.authToken = savedToken;

    if (savedToken) {
        try {
            const res = await fetch('/api/auth/verify', {
                headers: { 'Authorization': `Bearer ${savedToken}` }
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.valid) {
                    await loginUser(data.role, data.user || savedUser, data.company || null);
                    return;
                }
            } else if (res.status === 401) {
                clearSessionStorage();
                showLoginScreen();
                return;
            }
        } catch {
            if (savedRole && savedRole !== 'guest') {
                await loginUser(savedRole, savedUser);
                return;
            }
        }
    } else if (!window.IMS_NEON_ACTIVE && savedRole && savedRole !== 'guest') {
        await loginUser(savedRole, savedUser);
        return;
    }

    showLoginScreen();
}

function showLoginScreen() {
    applyCompanyBranding();
    DOM.loginOverlay.style.display = 'flex';
    DOM.appWrapper.style.display = 'none';
}

function clearSessionStorage() {
    state.role = 'guest';
    state.isAdmin = false;
    state.canOperate = false;
    state.currentUser = null;
    state.authToken = '';
    localStorage.removeItem('ims_role');
    localStorage.removeItem('ims_current_user');
    localStorage.removeItem('ims_auth_token');
}

async function handleLoginSubmit(e) {
    e.preventDefault();
    showLoginError('');

    const companyInput = document.getElementById('login-company-code');
    const companyCode = (companyInput ? companyInput.value : 'ims').trim().toLowerCase() || 'ims';
    const username = DOM.loginUsername.value.trim().toLowerCase();
    const password = DOM.loginPassword.value.trim();

    if (DOM.loginSubmitBtn) {
        DOM.loginSubmitBtn.disabled = true;
        DOM.loginSubmitBtn.textContent = 'Signing in...';
    }

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ companyCode, username, password })
        });
        const result = await res.json();
        if (res.ok && result && result.success) {
            state.authToken = result.token || '';
            if (state.authToken) {
                localStorage.setItem('ims_auth_token', state.authToken);
            }
            localStorage.setItem('ims_company_slug', (result.company && result.company.slug) || companyCode);
            await loginUser(result.role, result.user, result.company || null);
            return;
        } else {
            showLoginError(result.message || 'Invalid username or password.');
            return;
        }
    } catch {
        // Server genuinely unreachable (offline / opened directly via file://)
        const adminPass = state.adminPassword || 'queenbee';
        const staffPass = state.staffPassword || 'ims';
        if (username === 'admin' && password === adminPass) {
            await loginUser('admin', { username: 'admin', fullName: 'System Administrator', role: 'admin' });
        } else if (username === 'storekeeper' && password === 'store') {
            await loginUser('storekeeper', { username: 'storekeeper', fullName: 'Storage Operator', role: 'storekeeper' });
        } else if (username === 'staff' && password === staffPass) {
            await loginUser('viewer', { username: 'staff', fullName: 'Office Staff', role: 'viewer' });
        } else {
            showLoginError('Invalid username or password.');
        }
    } finally {
        if (DOM.loginSubmitBtn) {
            DOM.loginSubmitBtn.disabled = false;
            DOM.loginSubmitBtn.textContent = 'Sign In';
        }
    }
}

async function loginUser(role, userObj = null, companyObj = null) {
    const normRole = (role === 'admin' || role === 'storekeeper') ? role : 'viewer';
    state.role = normRole;
    state.isAdmin = (normRole === 'admin');
    state.canOperate = (normRole === 'admin' || normRole === 'storekeeper');
    state.currentUser = userObj || { username: normRole, fullName: normRole === 'admin' ? 'Administrator' : (normRole === 'storekeeper' ? 'Storekeeper' : 'Viewer'), role: normRole };
    if (companyObj) {
        state.company = companyObj;
        localStorage.setItem('ims_company_slug', companyObj.slug || 'ims');
    }

    localStorage.setItem('ims_role', normRole);
    localStorage.setItem('ims_current_user', JSON.stringify(state.currentUser));

    DOM.loginOverlay.style.display = 'none';
    DOM.appWrapper.style.display = 'flex';

    const badge = DOM.roleDisplayBadge;
    const displayName = state.currentUser.fullName || state.currentUser.username || normRole;
    const shortUser = state.currentUser.username ? state.currentUser.username.toUpperCase() : normRole.toUpperCase();
    const wsTag = state.company && state.company.slug && state.company.slug !== 'ims' ? `${state.company.slug.toUpperCase()} • ` : '';
    badge.textContent = shortUser === normRole.toUpperCase() ? `${wsTag}${normRole.toUpperCase()}` : `${wsTag}${shortUser} (${normRole.toUpperCase()})`;
    badge.title = `${displayName} — Role: ${normRole.toUpperCase()}`;
    badge.className = normRole === 'admin' ? 'role-badge' : 'role-badge role-staff';

    applyPrivilegeRestrictions();

    let loadedFromCloud = false;
    if (window.IMS_NEON_ACTIVE && state.authToken) {
        loadedFromCloud = await pullFromNeonCloud(false);
    }
    neonCloudInitialSyncDone = true;

    if (!loadedFromCloud && (!state.company || state.company.id === 'default')) {
        const hasOldMockData = state.assets.some(a => a.tag === 'IMS-LAP-001' && a.name === 'Dell XPS 15');
        if ((state.assets.length === 0 && state.vendors.length === 0) || hasOldMockData) {
            seedDemoData(false);
            return;
        }
    }
    applyCompanyBranding();
    renderAll();
    if (state.isAdmin && window.IMS_NEON_ACTIVE) {
        loadTeamUsers();
    }
}

function logoutUser() {
    clearSessionStorage();
    DOM.loginUsername.value = '';
    DOM.loginPassword.value = '';
    showLoginError('');
    showLoginScreen();
}

function applyPrivilegeRestrictions() {
    document.body.classList.remove('role-admin', 'role-storekeeper', 'role-viewer', 'staff-mode');
    document.body.classList.add(`role-${state.role}`);
    if (!state.canOperate) document.body.classList.add('staff-mode');

    const adminElements = document.querySelectorAll('.admin-only');
    adminElements.forEach(el => {
        if (state.isAdmin) el.classList.remove('staff-restricted');
        else el.classList.add('staff-restricted');
    });

    const operatorElements = document.querySelectorAll('.operator-only');
    operatorElements.forEach(el => {
        if (state.canOperate) el.classList.remove('staff-restricted');
        else el.classList.add('staff-restricted');
    });

    const logsTabBtn = document.querySelector('.tab-btn[data-tab="logs-tab"]');
    const settingsTabBtn = document.querySelector('.tab-btn[data-tab="settings-tab"]');
    if (logsTabBtn) logsTabBtn.style.display = state.canOperate ? 'flex' : 'none';
    if (settingsTabBtn) settingsTabBtn.style.display = state.isAdmin ? 'flex' : 'none';

    const platformCompaniesCard = document.getElementById('platform-companies-card');
    if (platformCompaniesCard) {
        platformCompaniesCard.style.display = (typeof isPlatformAdmin === 'function' && isPlatformAdmin()) ? 'block' : 'none';
    }

    const activeTab = document.querySelector('.tab-btn.active');
    if (activeTab) {
        const activeId = activeTab.getAttribute('data-tab');
        if ((activeId === 'settings-tab' && !state.isAdmin) || (activeId === 'logs-tab' && !state.canOperate)) {
            switchTab('dashboard-tab');
        }
    }

    if (window.IMS_NEON_ACTIVE) {
        showSyncStatus('success', getSyncedBadgeText());
    } else {
        showSyncStatus('disabled', 'OFFLINE MODE');
    }
}

// ================= SMART AUTO-GENERATED ASSET TAG ENGINE =================
function getCategorySeriesConfig(prefix, category) {
    const p = (prefix || 'IMS').toUpperCase();
    const cat = (category || '').toLowerCase();

    // Matches your company's real numbering series from IMS production records
    if (p === 'IMS') {
        if (cat.includes('laptop')) return { min: 1000, max: 1999, start: 1001, pad: 4 };
        if (cat.includes('computer') || cat.includes('desktop') || cat.includes('pc')) return { min: 3000, max: 3999, start: 3001, pad: 4 };
        if (cat.includes('monitor')) return { min: 4000, max: 4999, start: 4001, pad: 4 };
        if (cat.includes('accessory') || cat.includes('spare')) return { min: 300, max: 999, start: 301, pad: 3 };
        if (cat.includes('printer') || cat.includes('scanner')) return { min: 5000, max: 5999, start: 5001, pad: 4 };
        if (cat.includes('ups')) return { min: 6000, max: 6999, start: 6001, pad: 4 };
        return { min: 1000, max: 9999, start: 1001, pad: 4 };
    }
    if (p === 'STU') {
        if (cat.includes('monitor')) return { min: 4000, max: 4999, start: 4001, pad: 4 };
        if (cat.includes('ups')) return { min: 5000, max: 5999, start: 5001, pad: 4 };
        return { min: 2000, max: 2999, start: 2001, pad: 4 };
    }
    if (p === 'OUT') {
        return { min: 2000, max: 2999, start: 2001, pad: 4 };
    }
    if (p === 'CLAN') {
        if (cat.includes('accessory') || cat.includes('spare')) return { min: 300, max: 399, start: 301, pad: 3 };
        if (cat.includes('monitor')) return { min: 400, max: 499, start: 401, pad: 3 };
        if (cat.includes('ups')) return { min: 500, max: 599, start: 501, pad: 3 };
        return { min: 200, max: 299, start: 201, pad: 3 };
    }
    if (p === 'ACC') {
        return { min: 100, max: 999, start: 101, pad: 3 };
    }
    return { min: 1000, max: 9999, start: 1001, pad: 4 };
}

function generateNextAssetTag(prefix, category) {
    const p = (prefix || 'IMS').toUpperCase();
    const series = getCategorySeriesConfig(p, category);
    const regex = new RegExp(`^${p}-(\\d+)$`, 'i');

    let highest = 0;
    let lastFoundTag = null;

    state.assets.forEach(a => {
        if (!a.tag) return;
        const m = a.tag.trim().toUpperCase().match(regex);
        if (m) {
            const num = parseInt(m[1], 10);
            if (num >= series.min && num <= series.max && num > highest) {
                highest = num;
                lastFoundTag = a.tag.trim().toUpperCase();
            }
        }
    });

    let nextNum = highest > 0 ? highest + 1 : series.start;
    let candidate = `${p}-${String(nextNum).padStart(series.pad, '0')}`;

    // Guarantee uniqueness against all existing tags
    while (state.assets.some(a => (a.tag || '').toUpperCase() === candidate)) {
        nextNum++;
        candidate = `${p}-${String(nextNum).padStart(series.pad, '0')}`;
    }

    return { tag: candidate, lastTag: lastFoundTag };
}

function applyAutoGeneratedTag() {
    const prefix = DOM.assetTagPrefix ? DOM.assetTagPrefix.value : 'IMS';
    const category = DOM.assetCategoryInput ? DOM.assetCategoryInput.value : 'Laptop';
    const { tag, lastTag } = generateNextAssetTag(prefix, category);

    if (DOM.assetTagInput) DOM.assetTagInput.value = tag;
    if (DOM.assetTagHint) {
        DOM.assetTagHint.textContent = lastTag
            ? `Last used in series: ${lastTag}`
            : `Starting new ${prefix} series`;
    }
}

// ================= EVENT LISTENERS =================
function setupEventListeners() {
    DOM.loginForm.addEventListener('submit', handleLoginSubmit);
    DOM.logoutBtn.addEventListener('click', logoutUser);

    DOM.tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetTab = btn.getAttribute('data-tab');
            if (targetTab === 'inventory-tab') {
                resetInventoryFilters();
            }
            switchTab(targetTab);
        });
    });

    DOM.themeToggleBtn.addEventListener('click', toggleTheme);

    // Settings actions
    if (DOM.settingsSeedBtn) DOM.settingsSeedBtn.addEventListener('click', () => seedDemoData(true));
    if (DOM.settingsResetBtn) DOM.settingsResetBtn.addEventListener('click', confirmResetDatabase);
    if (DOM.changePasswordForm) DOM.changePasswordForm.addEventListener('submit', handlePasswordChange);

    // Neon manual sync controls
    if (DOM.btnNeonPull) DOM.btnNeonPull.addEventListener('click', () => pullFromNeonCloud(true));
    if (DOM.btnNeonPush) DOM.btnNeonPush.addEventListener('click', () => triggerNeonCloudSync(true, true));
    if (DOM.syncStatusBadge) {
        DOM.syncStatusBadge.addEventListener('click', () => {
            if (window.IMS_NEON_ACTIVE && state.isAdmin && DOM.syncStatusBadge.classList.contains('sync-error')) {
                triggerNeonCloudSync(true, true);
            }
        });
    }

    // Modal Tabs
    document.querySelectorAll('.modal-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchModalTab(btn.getAttribute('data-modal-tab')));
    });

    // Smart Auto-Tag Controls
    if (DOM.btnAutoGenerateTag) {
        DOM.btnAutoGenerateTag.addEventListener('click', applyAutoGeneratedTag);
    }
    if (DOM.assetTagPrefix) {
        DOM.assetTagPrefix.addEventListener('change', () => {
            if (!DOM.assetFormId.value) applyAutoGeneratedTag();
        });
    }
    if (DOM.assetCategoryInput) {
        DOM.assetCategoryInput.addEventListener('change', () => {
            if (!DOM.assetFormId.value) {
                // Auto-suggest ACC prefix when choosing Accessory if currently on IMS
                if (DOM.assetCategoryInput.value === 'Accessory' && DOM.assetTagPrefix.value === 'IMS') {
                    DOM.assetTagPrefix.value = 'ACC';
                }
                applyAutoGeneratedTag();
            }
        });
    }

    // Search and Filter Listeners
    DOM.inventorySearch.addEventListener('input', () => {
        paginationConfig.currentPage = 1;
        renderInventoryTable();
    });
    DOM.filterCategory.addEventListener('change', () => {
        paginationConfig.currentPage = 1;
        renderInventoryTable();
    });
    if (DOM.filterDepartment) {
        DOM.filterDepartment.addEventListener('change', () => {
            paginationConfig.currentPage = 1;
            renderInventoryTable();
        });
    }
    DOM.filterStatus.addEventListener('change', () => {
        paginationConfig.currentPage = 1;
        renderInventoryTable();
    });
    if (DOM.filterWarranty) {
        DOM.filterWarranty.addEventListener('change', () => {
            paginationConfig.currentPage = 1;
            renderInventoryTable();
        });
    }
    if (DOM.btnClearFilters) {
        DOM.btnClearFilters.addEventListener('click', resetInventoryFilters);
    }

    // Inventory Pagination Listeners
    if (DOM.paginationLimit) {
        DOM.paginationLimit.addEventListener('change', (e) => {
            paginationConfig.pageSize = parseInt(e.target.value, 10);
            paginationConfig.currentPage = 1;
            renderInventoryTable();
        });
    }
    if (DOM.btnPagePrev) {
        DOM.btnPagePrev.addEventListener('click', () => {
            if (paginationConfig.currentPage > 1) {
                paginationConfig.currentPage--;
                renderInventoryTable();
            }
        });
    }
    if (DOM.btnPageNext) {
        DOM.btnPageNext.addEventListener('click', () => {
            paginationConfig.currentPage++;
            renderInventoryTable();
        });
    }

    // Vendors & Logs filters
    DOM.vendorsSearch.addEventListener('input', renderVendors);
    DOM.logsSearch.addEventListener('input', () => {
        logsPagination.currentPage = 1;
        renderLogs();
    });
    DOM.filterLogType.addEventListener('change', () => {
        logsPagination.currentPage = 1;
        renderLogs();
    });
    if (DOM.btnLogsPrev) {
        DOM.btnLogsPrev.addEventListener('click', () => {
            if (logsPagination.currentPage > 1) {
                logsPagination.currentPage--;
                renderLogs();
            }
        });
    }
    if (DOM.btnLogsNext) {
        DOM.btnLogsNext.addEventListener('click', () => {
            logsPagination.currentPage++;
            renderLogs();
        });
    }

    // Add Trigger Buttons
    DOM.addAssetBtn.addEventListener('click', () => openAssetModal());
    DOM.addVendorBtn.addEventListener('click', () => openVendorModal());
    DOM.clearLogsBtn.addEventListener('click', clearLogs);

    // Sort Listeners on Headers
    DOM.thTag.addEventListener('click', () => handleSort('tag'));
    DOM.thName.addEventListener('click', () => handleSort('name'));
    DOM.thCategory.addEventListener('click', () => handleSort('category'));
    DOM.thStatus.addEventListener('click', () => handleSort('status'));
    if (DOM.thUser) DOM.thUser.addEventListener('click', () => handleSort('assignedUser'));

    // Drawer Closer
    DOM.drawerCloseBtn.addEventListener('click', closeDrawer);
    DOM.assetDrawerBackdrop.addEventListener('click', closeDrawer);

    // Drawer Maintenance Logger Button
    DOM.btnDrawerAddMaintenance.addEventListener('click', () => {
        const assetId = DOM.maintenanceFormAssetId.value;
        closeDrawer();
        openMaintenanceModal(assetId);
    });

    // File Upload, Camera Capture & Removal Triggers
    DOM.assetPhotoInput.addEventListener('change', (e) => handleFileUpload(e, 'photo'));
    DOM.assetInvoiceInput.addEventListener('change', (e) => handleFileUpload(e, 'invoice'));
    const assetPhotoCam = document.getElementById('asset-photo-camera');
    if (assetPhotoCam) assetPhotoCam.addEventListener('change', (e) => handleFileUpload(e, 'photo'));
    const assetInvCam = document.getElementById('asset-invoice-camera');
    if (assetInvCam) assetInvCam.addEventListener('change', (e) => handleFileUpload(e, 'invoice'));
    if (DOM.maintInvoiceInput) {
        DOM.maintInvoiceInput.addEventListener('change', (e) => handleFileUpload(e, 'maint-invoice'));
    }
    const maintInvCam = document.getElementById('maint-invoice-camera');
    if (maintInvCam) maintInvCam.addEventListener('change', (e) => handleFileUpload(e, 'maint-invoice'));

    // 1-Tap Quick Camera Snap & Multi-Photo Upload right inside the Asset Drawer
    const drawerSnapPhoto = document.getElementById('drawer-snap-photo-input');
    if (drawerSnapPhoto) drawerSnapPhoto.addEventListener('change', (e) => handleDrawerQuickSnap(e, 'photo'));
    const drawerGalleryPhoto = document.getElementById('drawer-gallery-photo-input');
    if (drawerGalleryPhoto) drawerGalleryPhoto.addEventListener('change', (e) => handleDrawerQuickSnap(e, 'photo'));
    const drawerSnapVoucher = document.getElementById('drawer-snap-voucher-input');
    if (drawerSnapVoucher) drawerSnapVoucher.addEventListener('change', (e) => handleDrawerQuickSnap(e, 'invoice'));

    if (DOM.btnRemovePhoto) {
        DOM.btnRemovePhoto.addEventListener('click', () => {
            tempAttachedPhotos = [];
            DOM.assetPhotoInput.value = '';
            if (assetPhotoCam) assetPhotoCam.value = '';
            renderFormPhotoGallery();
        });
    }
    if (DOM.btnRemoveInvoice) {
        DOM.btnRemoveInvoice.addEventListener('click', () => {
            tempAttachedInvoice = '';
            DOM.assetInvoiceInput.value = '';
            if (assetInvCam) assetInvCam.value = '';
            DOM.invoiceFileStatus.textContent = 'None';
            DOM.invoiceFileStatus.style.color = 'var(--text-muted)';
            DOM.btnRemoveInvoice.style.display = 'none';
            const prev = document.getElementById('invoice-upload-preview');
            if (prev) { prev.src = ''; prev.style.display = 'none'; }
        });
    }
    if (DOM.btnRemoveMaintInvoice) {
        DOM.btnRemoveMaintInvoice.addEventListener('click', () => {
            tempMaintInvoice = '';
            if (DOM.maintInvoiceInput) DOM.maintInvoiceInput.value = '';
            if (DOM.maintInvoiceStatus) {
                DOM.maintInvoiceStatus.textContent = 'None';
                DOM.maintInvoiceStatus.style.color = 'var(--text-muted)';
            }
            DOM.btnRemoveMaintInvoice.style.display = 'none';
        });
    }

    // Form Submissions
    DOM.assetForm.addEventListener('submit', handleAssetSubmit);
    DOM.assignForm.addEventListener('submit', handleAssignSubmit);
    DOM.maintenanceForm.addEventListener('submit', handleMaintenanceSubmit);
    DOM.vendorForm.addEventListener('submit', handleVendorSubmit);

    // Custom Configuration Manager Submit Listeners
    const catForm = document.getElementById('settings-category-form');
    if (catForm) catForm.addEventListener('submit', handleCategoryAdd);
    const deptForm = document.getElementById('settings-dept-form');
    if (deptForm) deptForm.addEventListener('submit', handleDeptAdd);

    // CSV Controls
    DOM.exportCsvBtn.addEventListener('click', exportInventoryToCSV);
    DOM.importCsvFile.addEventListener('change', importInventoryFromCSV);
    if (DOM.exportVendorsCsvBtn) DOM.exportVendorsCsvBtn.addEventListener('click', exportVendorsToCSV);
    if (DOM.importVendorsCsvFile) DOM.importVendorsCsvFile.addEventListener('change', importVendorsFromCSV);
    if (DOM.exportMaintCsvBtn) DOM.exportMaintCsvBtn.addEventListener('click', exportMaintenanceToCSV);
    if (DOM.importMaintCsvFile) DOM.importMaintCsvFile.addEventListener('change', importMaintenanceFromCSV);

    // Complete System Backup Controls
    const btnFullExport = document.getElementById('btn-export-full-backup');
    if (btnFullExport) btnFullExport.addEventListener('click', exportFullSystemBackup);
    const inputFullImport = document.getElementById('input-import-full-backup');
    if (inputFullImport) inputFullImport.addEventListener('change', importFullSystemBackup);

    // Interactive Logo Customizer Triggers
    document.querySelectorAll('.clickable-logo').forEach(el => {
        el.addEventListener('click', () => {
            if (state.role === 'admin') {
                document.getElementById('logo-file-input').click();
            }
        });
    });
    document.getElementById('logo-file-input').addEventListener('change', handleLogoUpload);

    // Dashboard Maintenance Pagination Listeners
    if (DOM.btnDashMaintPrev) {
        DOM.btnDashMaintPrev.addEventListener('click', () => {
            if (dashboardMaintPagination.currentPage > 1) {
                dashboardMaintPagination.currentPage--;
                renderDashboardMaintenanceLogs();
            }
        });
    }
    if (DOM.btnDashMaintNext) {
        DOM.btnDashMaintNext.addEventListener('click', () => {
            const totalPages = Math.ceil(state.maintenance.length / dashboardMaintPagination.pageSize);
            if (dashboardMaintPagination.currentPage < totalPages) {
                dashboardMaintPagination.currentPage++;
                renderDashboardMaintenanceLogs();
            }
        });
    }

    // Dashboard Maintenance Tab Listeners
    if (DOM.btnMaintTabLogs) DOM.btnMaintTabLogs.addEventListener('click', () => switchMaintTab('logs'));
    if (DOM.btnMaintTabCost) DOM.btnMaintTabCost.addEventListener('click', () => switchMaintTab('cost'));

    // Close modals on backdrop click
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay && overlay.id !== 'lightbox-overlay') {
                closeModal(overlay.id);
            }
        });
    });

    // Dashboard Quick Actions, Health Pills & Clickable KPIs
    if (DOM.dashQuickDispatchBtn) {
        DOM.dashQuickDispatchBtn.addEventListener('click', () => {
            switchTab('dispatch-tab');
            const inp = document.getElementById('dispatch-scan-input');
            if (inp) setTimeout(() => inp.focus(), 100);
        });
    }
    if (DOM.dashQuickAddBtn) DOM.dashQuickAddBtn.addEventListener('click', () => openAssetModal());
    if (DOM.dashQuickExportBtn) DOM.dashQuickExportBtn.addEventListener('click', exportInventoryToCSV);
    if (DOM.pillAvailableStock) {
        DOM.pillAvailableStock.addEventListener('click', () => navigateToFilteredInventory({ status: 'Available' }));
    }
    if (DOM.pillDispatchedStock) {
        DOM.pillDispatchedStock.addEventListener('click', () => switchTab('dispatch-tab'));
    }
    if (DOM.pillWarrantyAlerts) {
        DOM.pillWarrantyAlerts.addEventListener('click', () => navigateToFilteredInventory({ warranty: 'alerts' }));
    }

    // Bulk QR Label Print button in Inventory Grid
    if (DOM.printBulkQrBtn) {
        DOM.printBulkQrBtn.addEventListener('click', () => {
            const list = getFilteredInventoryAssets();
            if (list.length === 0) {
                alert('No assets match the current filter to print QR labels.');
                return;
            }
            printQRLabels(list);
        });
    }

    setupDispatchEventListeners();
    setupStage3EventListeners();

    const kpiWorkCard = document.getElementById('kpi-card-workstations');
    if (kpiWorkCard) kpiWorkCard.addEventListener('click', () => navigateToFilteredInventory({}));
    const kpiDeployCard = document.getElementById('kpi-card-deployment');
    if (kpiDeployCard) kpiDeployCard.addEventListener('click', () => navigateToFilteredInventory({ status: 'Assigned' }));
    const kpiMaintCard = document.getElementById('kpi-card-maintenance');
    if (kpiMaintCard) kpiMaintCard.addEventListener('click', () => navigateToFilteredInventory({ status: 'Maintenance' }));
    const kpiVendorsCard = document.getElementById('kpi-card-vendors');
    if (kpiVendorsCard) kpiVendorsCard.addEventListener('click', () => switchTab('vendors-tab'));
    const kpiValueCard = document.getElementById('kpi-card-value');
    if (kpiValueCard) kpiValueCard.addEventListener('click', () => navigateToFilteredInventory({}));
    const kpiUnpaidCard = document.getElementById('kpi-card-unpaid');
    if (kpiUnpaidCard) kpiUnpaidCard.addEventListener('click', () => {
        switchMaintTab('logs');
        if (DOM.dashboardMaintContainer) {
            DOM.dashboardMaintContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    });

    // Global Escape key to close drawer and modals
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeDrawer();
            document.querySelectorAll('.modal-overlay.active').forEach(m => closeModal(m.id));
        }
    });
}

function resetInventoryFilters() {
    if (DOM.inventorySearch) DOM.inventorySearch.value = '';
    if (DOM.filterStatus) DOM.filterStatus.value = 'all';
    if (DOM.filterCategory) DOM.filterCategory.value = 'all';
    if (DOM.filterDepartment) DOM.filterDepartment.value = 'all';
    if (DOM.filterWarranty) DOM.filterWarranty.value = 'all';
    paginationConfig.currentPage = 1;
    renderInventoryTable();
}

function navigateToFilteredInventory({ status = 'all', category = 'all', department = 'all', warranty = 'all' } = {}) {
    populateCategoriesAndDepartments();
    if (DOM.inventorySearch) DOM.inventorySearch.value = '';
    if (DOM.filterStatus) {
        DOM.filterStatus.value = [...DOM.filterStatus.options].some(o => o.value === status) ? status : 'all';
    }
    if (DOM.filterCategory) {
        DOM.filterCategory.value = [...DOM.filterCategory.options].some(o => o.value === category) ? category : 'all';
    }
    if (DOM.filterDepartment) {
        DOM.filterDepartment.value = [...DOM.filterDepartment.options].some(o => o.value === department) ? department : 'all';
    }
    if (DOM.filterWarranty) {
        DOM.filterWarranty.value = [...DOM.filterWarranty.options].some(o => o.value === warranty) ? warranty : 'all';
    }
    paginationConfig.currentPage = 1;
    switchTab('inventory-tab');
    renderInventoryTable();
}

// ================= THEME CONTROLLER =================
function loadTheme() {
    const savedTheme = localStorage.getItem('ims_theme') || 'dark';
    state.theme = savedTheme;
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeIcon(savedTheme);
}

function toggleTheme() {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    state.theme = nextTheme;
    document.documentElement.setAttribute('data-theme', nextTheme);
    localStorage.setItem('ims_theme', nextTheme);
    updateThemeIcon(nextTheme);
    renderDashboardCharts();
}

function updateThemeIcon(theme) {
    if (theme === 'dark') {
        DOM.themeIconPath.setAttribute('d', 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m0-12.728l.707.707m11.314 11.314l.707-.707M12 8a4 4 0 100 8 4 4 0 000-8z');
    } else {
        DOM.themeIconPath.setAttribute('d', 'M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z');
    }
}

// ================= FILE UPLOAD & AUTO-COMPRESSION CONTROLLERS =================
function formatBytesCompact(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function estimateDataUrlBytes(dataUrl) {
    if (!dataUrl || !dataUrl.includes(',')) return 0;
    const b64 = dataUrl.split(',')[1] || '';
    return Math.round((b64.length * 3) / 4);
}

function compressImageFile(file, { maxDim = 1024, quality = 0.78, preserveAlpha = false } = {}) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read selected image.'));
        reader.onload = (evt) => {
            const rawDataUrl = evt.target.result;
            // Keep crisp vector SVGs untouched
            if (file.type === 'image/svg+xml') {
                return resolve({ dataUrl: rawDataUrl, outBytes: file.size });
            }
            const img = new Image();
            img.onerror = () => resolve({ dataUrl: rawDataUrl, outBytes: file.size });
            img.onload = () => {
                let w = img.naturalWidth || img.width;
                let h = img.naturalHeight || img.height;
                if (w > maxDim || h > maxDim) {
                    const scale = Math.min(maxDim / w, maxDim / h);
                    w = Math.max(1, Math.round(w * scale));
                    h = Math.max(1, Math.round(h * scale));
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!preserveAlpha) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, w, h);
                }
                ctx.drawImage(img, 0, 0, w, h);

                let mime = preserveAlpha && (file.type === 'image/png' || file.type === 'image/webp') ? 'image/png' : 'image/jpeg';
                let outUrl = mime === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
                let outBytes = estimateDataUrlBytes(outUrl);

                // If alpha PNG is still heavy (> 350KB), re-encode smoothly as high-quality WebP or JPEG
                if (mime === 'image/png' && outBytes > 350000) {
                    const webpUrl = canvas.toDataURL('image/webp', 0.85);
                    if (webpUrl.startsWith('data:image/webp') && estimateDataUrlBytes(webpUrl) < outBytes) {
                        outUrl = webpUrl;
                        outBytes = estimateDataUrlBytes(outUrl);
                    }
                }
                // Step down JPEG quality gently if an unusually detailed photo is still > 350KB
                if (mime === 'image/jpeg' && outBytes > 350000) {
                    outUrl = canvas.toDataURL('image/jpeg', 0.65);
                    outBytes = estimateDataUrlBytes(outUrl);
                }
                resolve({ dataUrl: outUrl, outBytes });
            };
            img.src = rawDataUrl;
        };
        reader.readAsDataURL(file);
    });
}

function setUploadFormBusy(busy) {
    const assetSubmit = DOM.assetForm ? DOM.assetForm.querySelector('button[type="submit"]') : null;
    const maintSubmit = DOM.maintenanceForm ? DOM.maintenanceForm.querySelector('button[type="submit"]') : null;
    if (assetSubmit) {
        assetSubmit.disabled = busy;
        assetSubmit.textContent = busy ? '⏳ Uploading...' : 'Save Asset';
    }
    if (maintSubmit) {
        maintSubmit.disabled = busy;
        maintSubmit.textContent = busy ? '⏳ Uploading...' : 'Save Maintenance Record';
    }
}

async function uploadMediaToCloudIfEnabled(dataUrl, folder) {
    if (!window.IMS_NEON_ACTIVE || !state.authToken || !state.mediaStorage || !state.mediaStorage.enabled) {
        return { url: dataUrl, storage: 'inline' };
    }
    try {
        const res = await fetch('/api/media/upload', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ dataUrl, folder })
        });
        const result = await res.json();
        if (res.ok && result.success && result.url) {
            return { url: result.url, storage: result.storage || 'r2' };
        }
        console.warn('[R2 Upload] Server rejected upload, falling back to inline:', result.error);
    } catch (err) {
        console.warn('[R2 Upload] Network error, falling back to inline:', err.message);
    }
    return { url: dataUrl, storage: 'inline' };
}

function isImageMediaUrl(src) {
    if (!src) return false;
    if (src.startsWith('data:image/')) return true;
    return /\.(jpe?g|png|webp|gif|svg)(\?.*)?$/i.test(src);
}

function showFormUploadPreview(type, src) {
    if (type === 'photo') {
        renderFormPhotoGallery();
        return;
    }
    const prevId = type === 'invoice' ? 'invoice-upload-preview' : '';
    if (!prevId) return;
    const prev = document.getElementById(prevId);
    if (!prev) return;
    if (src && isImageMediaUrl(src)) {
        prev.src = src;
        prev.style.display = 'block';
    } else {
        prev.src = '';
        prev.style.display = 'none';
    }
}

function renderFormPhotoGallery() {
    const galleryEl = document.getElementById('photo-upload-gallery');
    const count = tempAttachedPhotos.length;

    if (DOM.photoFileStatus) {
        if (count > 0) {
            DOM.photoFileStatus.textContent = `${count} photo${count > 1 ? 's' : ''} attached ✓`;
            DOM.photoFileStatus.style.color = 'var(--color-success)';
        } else {
            DOM.photoFileStatus.textContent = 'None';
            DOM.photoFileStatus.style.color = 'var(--text-muted)';
        }
    }
    if (DOM.btnRemovePhoto) {
        DOM.btnRemovePhoto.style.display = count > 0 ? 'inline-flex' : 'none';
    }
    if (!galleryEl) return;

    if (count === 0) {
        galleryEl.innerHTML = '';
        galleryEl.style.display = 'none';
        return;
    }

    galleryEl.style.display = 'flex';
    galleryEl.innerHTML = tempAttachedPhotos.map((src, idx) => `
        <div class="photo-thumb-item" onclick="openFormPhotoPreview(${idx})" title="Tap to enlarge photo ${idx + 1}">
            <img src="${escapeHtml(src)}" alt="Photo ${idx + 1}">
            <button type="button" class="photo-thumb-remove" title="Remove photo" onclick="event.stopPropagation(); removeFormPhoto(${idx})">&times;</button>
        </div>
    `).join('');
}

window.removeFormPhoto = function(idx) {
    if (idx < 0 || idx >= tempAttachedPhotos.length) return;
    tempAttachedPhotos.splice(idx, 1);
    renderFormPhotoGallery();
};

window.openFormPhotoPreview = function(idx) {
    if (!tempAttachedPhotos.length) return;
    const safeIdx = Math.max(0, Math.min(idx, tempAttachedPhotos.length - 1));
    const tag = (DOM.assetTagInput && DOM.assetTagInput.value) || 'Asset';
    openMediaViewerModal(
        tempAttachedPhotos[safeIdx],
        `📷 Device Photo — ${tag}`,
        `IMS_Photo_${tag}_${safeIdx + 1}`,
        { items: tempAttachedPhotos.slice(), index: safeIdx, titleBase: `📷 Device Photo — ${tag}`, downloadBase: `IMS_Photo_${tag}` }
    );
};

async function handleFileUpload(e, type) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const r2Active = Boolean(state.mediaStorage && state.mediaStorage.enabled);
    const maxPdfBytes = r2Active ? 10 * 1024 * 1024 : 2 * 1024 * 1024;
    const statusEl = type === 'photo'
        ? DOM.photoFileStatus
        : (type === 'invoice' ? DOM.invoiceFileStatus : DOM.maintInvoiceStatus);

    // Multi-photo upload flow for Device Pictures
    if (type === 'photo') {
        const remaining = MAX_ASSET_PHOTOS - tempAttachedPhotos.length;
        if (remaining <= 0) {
            alert(`Maximum ${MAX_ASSET_PHOTOS} photos per asset reached. Remove one before adding more.`);
            e.target.value = '';
            return;
        }
        const batch = files.slice(0, remaining);
        if (files.length > remaining) {
            alert(`Only adding the first ${remaining} photo(s) to stay within the ${MAX_ASSET_PHOTOS}-photo limit per asset.`);
        }

        pendingMediaUploads++;
        setUploadFormBusy(true);
        let added = 0;
        try {
            for (let i = 0; i < batch.length; i++) {
                const file = batch[i];
                if (!file.type || !file.type.startsWith('image/')) continue;
                if (statusEl) {
                    statusEl.textContent = batch.length > 1
                        ? `Uploading photo ${i + 1} of ${batch.length}...`
                        : (r2Active ? 'Compressing & uploading to R2...' : 'Compressing photo...');
                    statusEl.style.color = 'var(--text-muted)';
                }
                const { dataUrl } = await compressImageFile(file, { maxDim: 1024, quality: 0.78, preserveAlpha: false });
                const uploaded = await uploadMediaToCloudIfEnabled(dataUrl, 'photos');
                tempAttachedPhotos.push(uploaded.url);
                added++;
                renderFormPhotoGallery();
            }
            if (added === 0) {
                alert('Please choose valid image files (JPG, PNG, or WebP).');
            }
        } catch (err) {
            alert('Could not process photo: ' + err.message);
            renderFormPhotoGallery();
        } finally {
            e.target.value = '';
            pendingMediaUploads = Math.max(0, pendingMediaUploads - 1);
            if (pendingMediaUploads === 0) setUploadFormBusy(false);
        }
        return;
    }

    // Single file upload flow for Purchase Voucher / Maintenance Repair Bill
    const file = files[0];
    const isImage = file.type && file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

    if (!isImage && !isPdf) {
        alert('Unsupported file type. Please upload an image (JPG/PNG/WebP) or PDF.');
        e.target.value = '';
        return;
    }

    if (isPdf && file.size > maxPdfBytes) {
        alert(`PDF exceeds the ${r2Active ? '10 MB' : '2 MB'} limit. Please upload a smaller PDF or snap a photo of the voucher.`);
        e.target.value = '';
        return;
    }

    if (statusEl) {
        statusEl.textContent = isImage ? 'Compressing...' : 'Preparing PDF...';
        statusEl.style.color = 'var(--text-muted)';
    }

    pendingMediaUploads++;
    setUploadFormBusy(true);

    try {
        let processedDataUrl = '';
        let sizeNote = '';

        if (isImage) {
            const { dataUrl, outBytes } = await compressImageFile(file, { maxDim: 1400, quality: 0.82, preserveAlpha: false });
            processedDataUrl = dataUrl;
            sizeNote = `${formatBytesCompact(file.size)} → ${formatBytesCompact(outBytes)}`;
        } else {
            processedDataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onerror = () => reject(new Error('Failed to read PDF.'));
                reader.onload = (evt) => resolve(evt.target.result);
                reader.readAsDataURL(file);
            });
            sizeNote = formatBytesCompact(file.size);
        }

        if (r2Active && statusEl) statusEl.textContent = 'Uploading to 10GB R2...';
        const folder = type === 'maint-invoice' ? 'maintenance' : 'invoices';
        const uploaded = await uploadMediaToCloudIfEnabled(processedDataUrl, folder);
        const finalUrl = uploaded.url;
        const badgeLabel = uploaded.storage === 'r2'
            ? `☁️ R2 Saved ✓ (${sizeNote})`
            : `Attached ✓ (${sizeNote})`;

        if (type === 'invoice') {
            tempAttachedInvoice = finalUrl;
            if (DOM.invoiceFileStatus) {
                DOM.invoiceFileStatus.textContent = badgeLabel;
                DOM.invoiceFileStatus.style.color = 'var(--color-success)';
            }
            if (DOM.btnRemoveInvoice) DOM.btnRemoveInvoice.style.display = 'inline-flex';
            showFormUploadPreview('invoice', finalUrl);
        } else if (type === 'maint-invoice') {
            tempMaintInvoice = finalUrl;
            if (DOM.maintInvoiceStatus) {
                DOM.maintInvoiceStatus.textContent = badgeLabel;
                DOM.maintInvoiceStatus.style.color = 'var(--color-success)';
            }
            if (DOM.btnRemoveMaintInvoice) DOM.btnRemoveMaintInvoice.style.display = 'inline-flex';
        }
    } catch (err) {
        alert('Could not process attached file: ' + err.message);
        if (statusEl) statusEl.textContent = 'None';
        e.target.value = '';
    } finally {
        pendingMediaUploads = Math.max(0, pendingMediaUploads - 1);
        if (pendingMediaUploads === 0) setUploadFormBusy(false);
    }
}

// 1-Tap Quick Mobile Camera Snap & Multi-Photo Upload directly inside Asset Drawer
async function handleDrawerQuickSnap(e, kind) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !activeDrawerAssetId || !state.canOperate) return;

    const asset = state.assets.find(a => a.id === activeDrawerAssetId);
    if (!asset) return;

    const statusEl = document.getElementById('drawer-quick-upload-status');

    try {
        if (kind === 'photo') {
            const existing = getAssetPhotos(asset);
            const remaining = MAX_ASSET_PHOTOS - existing.length;
            if (remaining <= 0) {
                alert(`Maximum ${MAX_ASSET_PHOTOS} photos per asset reached. Delete an existing photo to add a new one.`);
                return;
            }
            const batch = files.slice(0, remaining);
            let totalOutBytes = 0;
            let lastStorage = 'inline';
            let addedCount = 0;

            for (let i = 0; i < batch.length; i++) {
                const file = batch[i];
                if (!file.type || !file.type.startsWith('image/')) continue;
                if (statusEl) {
                    statusEl.style.display = 'block';
                    statusEl.textContent = batch.length > 1
                        ? `📷 Uploading photo ${i + 1} of ${batch.length}...`
                        : '📷 Compressing & saving device photo...';
                }
                const { dataUrl, outBytes } = await compressImageFile(file, { maxDim: 1024, quality: 0.78, preserveAlpha: false });
                const uploaded = await uploadMediaToCloudIfEnabled(dataUrl, 'photos');
                existing.push(uploaded.url);
                totalOutBytes += outBytes;
                lastStorage = uploaded.storage;
                addedCount++;
            }

            if (addedCount === 0) {
                alert('Please select valid image files.');
                return;
            }

            setAssetPhotos(asset, existing);
            activeDrawerPhotoIndex = existing.length - 1;
            logTransaction('Status Change', asset.tag, asset.name, `Added ${addedCount} device photo${addedCount > 1 ? 's' : ''} (${formatBytesCompact(totalOutBytes)} total).`);

            if (window.IMS_NEON_ACTIVE && state.authToken) {
                try {
                    await fetch('/api/records/assets/upsert', {
                        method: 'POST',
                        headers: getAuthHeaders(),
                        body: JSON.stringify(asset)
                    });
                } catch {}
            }
            saveState();
            openDrawer(asset.id, activeDrawerPhotoIndex);

            if (statusEl) {
                statusEl.style.display = 'block';
                statusEl.textContent = lastStorage === 'r2'
                    ? `✅ Added ${addedCount} photo${addedCount > 1 ? 's' : ''} to 10 GB R2 (${existing.length} total)!`
                    : `✅ Added ${addedCount} photo${addedCount > 1 ? 's' : ''} (${existing.length} total)!`;
                setTimeout(() => { if (statusEl) statusEl.style.display = 'none'; }, 3500);
            }
            return;
        }

        // Voucher quick snap (single voucher image)
        const file = files[0];
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.textContent = '🧾 Compressing & saving voucher photo...';
        }
        const { dataUrl, outBytes } = await compressImageFile(file, { maxDim: 1400, quality: 0.82, preserveAlpha: false });
        const uploaded = await uploadMediaToCloudIfEnabled(dataUrl, 'invoices');
        asset.attachedInvoice = uploaded.url;
        logTransaction('Status Change', asset.tag, asset.name, `Purchase voucher captured via camera (${formatBytesCompact(outBytes)}).`);

        if (window.IMS_NEON_ACTIVE && state.authToken) {
            try {
                await fetch('/api/records/assets/upsert', {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    body: JSON.stringify(asset)
                });
            } catch {}
        }
        saveState();
        openDrawer(asset.id, activeDrawerPhotoIndex);

        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.textContent = uploaded.storage === 'r2'
                ? `✅ Saved voucher to 10 GB R2 (${formatBytesCompact(outBytes)})!`
                : `✅ Voucher saved (${formatBytesCompact(outBytes)})!`;
            setTimeout(() => { if (statusEl) statusEl.style.display = 'none'; }, 3500);
        }
    } catch (err) {
        alert('Could not save photo: ' + err.message);
        if (statusEl) statusEl.style.display = 'none';
    } finally {
        e.target.value = '';
    }
}

let activeLightboxBlobUrl = '';
let activeLightboxRawSrc = '';
let activeLightboxDownloadName = 'IMS_Attachment';
let lightboxZoomLevel = 1;

window.downloadMediaAttachment = function(src, baseName = 'IMS_Attachment') {
    if (!src) return;
    const cleanBase = String(baseName || 'IMS_Attachment').replace(/[^a-zA-Z0-9._-]/g, '_');

    // Cross-origin Cloudflare R2 or server media URL -> use server attachment proxy for 100% reliable download on desktop & mobile!
    if (/^https?:\/\//i.test(src) || src.startsWith('/api/media/')) {
        const dlUrl = `/api/media/download?url=${encodeURIComponent(src)}&name=${encodeURIComponent(cleanBase)}`;
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = cleanBase;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
    }

    // Inline Base64 Data URI -> convert to Blob & trigger instant file download
    if (src.startsWith('data:')) {
        try {
            const parts = src.split(',');
            const mimeMatch = parts[0].match(/:(.*?);/);
            const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
            let ext = 'jpg';
            if (mimeType.includes('pdf')) ext = 'pdf';
            else if (mimeType.includes('png')) ext = 'png';
            else if (mimeType.includes('webp')) ext = 'webp';
            const bin = atob(parts[1]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = `${cleanBase}.${ext}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
        } catch (err) {
            alert('Could not download file: ' + err.message);
        }
    }
};

let lightboxBaseFitWidth = 0;
let lightboxGesturesBound = false;
let lightboxJustDragged = false;

function computeLightboxBaseFitWidth() {
    const imgEl = document.getElementById('lightbox-img');
    const stage = document.getElementById('lightbox-stage');
    if (!imgEl || !stage) return 320;
    const stageW = Math.max(240, stage.clientWidth - 24);
    const stageH = Math.max(240, stage.clientHeight - 24);
    const natW = imgEl.naturalWidth || stageW;
    const natH = imgEl.naturalHeight || stageH;
    const scale = Math.min(stageW / natW, stageH / natH, 1.5);
    return Math.max(220, Math.round(natW * scale));
}

function applyLightboxZoom(nextZoom, preserveCenter = true) {
    const prevZoom = lightboxZoomLevel || 1;
    lightboxZoomLevel = Math.max(1, Math.min(5, Math.round(nextZoom * 100) / 100));
    const imgEl = document.getElementById('lightbox-img');
    const stage = document.getElementById('lightbox-stage');
    const resetBtn = document.getElementById('btn-lightbox-zoom-reset');
    if (resetBtn) resetBtn.textContent = `${Math.round(lightboxZoomLevel * 100)}%`;
    if (!imgEl || !stage) return;

    if (!lightboxBaseFitWidth || lightboxZoomLevel <= 1) {
        lightboxBaseFitWidth = computeLightboxBaseFitWidth();
    }

    // Record current viewport center ratio before resizing
    const centerRatioX = stage.scrollWidth > 0 ? (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth : 0.5;
    const centerRatioY = stage.scrollHeight > 0 ? (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight : 0.5;

    const targetWidthPx = Math.round(lightboxBaseFitWidth * lightboxZoomLevel);
    imgEl.style.maxWidth = 'none';
    imgEl.style.maxHeight = 'none';
    imgEl.style.width = `${targetWidthPx}px`;
    imgEl.style.height = 'auto';
    imgEl.style.cursor = lightboxZoomLevel > 1 ? 'grab' : 'zoom-in';

    if (lightboxZoomLevel <= 1) {
        stage.scrollLeft = 0;
        stage.scrollTop = 0;
    } else if (preserveCenter && prevZoom !== lightboxZoomLevel) {
        requestAnimationFrame(() => {
            stage.scrollLeft = Math.max(0, Math.round(centerRatioX * stage.scrollWidth - stage.clientWidth / 2));
            stage.scrollTop = Math.max(0, Math.round(centerRatioY * stage.scrollHeight - stage.clientHeight / 2));
        });
    }
}

function bindLightboxGestures() {
    if (lightboxGesturesBound) return;
    const stage = document.getElementById('lightbox-stage');
    const imgEl = document.getElementById('lightbox-img');
    if (!stage || !imgEl) return;
    lightboxGesturesBound = true;

    // 1. Mobile 2-finger pinch-to-zoom
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    stage.addEventListener('touchstart', (e) => {
        if (imgEl.style.display === 'none') return;
        if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchStartDist = Math.hypot(dx, dy);
            pinchStartZoom = lightboxZoomLevel;
        }
    }, { passive: true });

    stage.addEventListener('touchmove', (e) => {
        if (imgEl.style.display === 'none') return;
        if (e.touches.length === 2 && pinchStartDist > 10) {
            e.preventDefault();
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            const ratio = dist / pinchStartDist;
            applyLightboxZoom(pinchStartZoom * ratio, true);
        }
    }, { passive: false });

    stage.addEventListener('touchend', () => {
        pinchStartDist = 0;
    }, { passive: true });

    // 2. Desktop mouse-wheel zoom
    stage.addEventListener('wheel', (e) => {
        if (imgEl.style.display === 'none') return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.35 : -0.35;
        applyLightboxZoom(lightboxZoomLevel + delta, true);
    }, { passive: false });

    // 3. Desktop click-and-drag pan when zoomed in
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let scrollStartX = 0;
    let scrollStartY = 0;
    stage.addEventListener('mousedown', (e) => {
        if (lightboxZoomLevel <= 1 || imgEl.style.display === 'none') return;
        isDragging = true;
        lightboxJustDragged = false;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        scrollStartX = stage.scrollLeft;
        scrollStartY = stage.scrollTop;
        imgEl.style.cursor = 'grabbing';
        e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) lightboxJustDragged = true;
        stage.scrollLeft = scrollStartX - dx;
        stage.scrollTop = scrollStartY - dy;
    });
    window.addEventListener('mouseup', () => {
        if (!isDragging) return;
        isDragging = false;
        if (imgEl) imgEl.style.cursor = lightboxZoomLevel > 1 ? 'grab' : 'zoom-in';
        setTimeout(() => { lightboxJustDragged = false; }, 60);
    });
}

let activeLightboxGallery = null;

window.stepLightboxGallery = function(delta) {
    if (!activeLightboxGallery || !Array.isArray(activeLightboxGallery.items) || activeLightboxGallery.items.length < 2) return;
    const len = activeLightboxGallery.items.length;
    const nextIdx = (activeLightboxGallery.index + delta + len) % len;
    activeLightboxGallery.index = nextIdx;
    const nextSrc = activeLightboxGallery.items[nextIdx];
    const titleBase = activeLightboxGallery.titleBase || '📷 Device Photo';
    const downloadBase = activeLightboxGallery.downloadBase || 'IMS_Photo';
    openMediaViewerModal(
        nextSrc,
        `${titleBase} (${nextIdx + 1}/${len})`,
        `${downloadBase}_${nextIdx + 1}`,
        activeLightboxGallery
    );
};

window.openMediaViewerModal = function(src, title = 'Attachment Preview', downloadName = 'IMS_Attachment', galleryOptions = null) {
    if (!src) return;
    if (activeLightboxBlobUrl) {
        try { URL.revokeObjectURL(activeLightboxBlobUrl); } catch {}
        activeLightboxBlobUrl = '';
    }
    activeLightboxRawSrc = src;
    activeLightboxDownloadName = downloadName;
    lightboxBaseFitWidth = 0;
    activeLightboxGallery = (galleryOptions && Array.isArray(galleryOptions.items) && galleryOptions.items.length > 1)
        ? galleryOptions
        : null;

    const titleEl = document.getElementById('lightbox-title');
    const canvasEl = document.getElementById('lightbox-canvas');
    const imgEl = document.getElementById('lightbox-img');
    const pdfEl = document.getElementById('lightbox-pdf-frame');
    const errEl = document.getElementById('lightbox-error-msg');
    const zoomGroup = document.getElementById('lightbox-zoom-controls');
    const galleryGroup = document.getElementById('lightbox-gallery-controls');
    const galleryCounter = document.getElementById('lightbox-gallery-counter');
    const prevBtn = document.getElementById('btn-lightbox-prev');
    const nextBtn = document.getElementById('btn-lightbox-next');
    const hintEl = document.getElementById('lightbox-hint');
    const dlBtn = document.getElementById('btn-lightbox-download');
    const printBtn = document.getElementById('btn-lightbox-print');
    const openRawBtn = document.getElementById('btn-lightbox-open-raw');
    const zIn = document.getElementById('btn-lightbox-zoom-in');
    const zOut = document.getElementById('btn-lightbox-zoom-out');
    const zReset = document.getElementById('btn-lightbox-zoom-reset');

    if (galleryGroup) {
        if (activeLightboxGallery) {
            galleryGroup.style.display = 'inline-flex';
            if (galleryCounter) galleryCounter.textContent = `${activeLightboxGallery.index + 1} / ${activeLightboxGallery.items.length}`;
            if (prevBtn) prevBtn.onclick = () => stepLightboxGallery(-1);
            if (nextBtn) nextBtn.onclick = () => stepLightboxGallery(1);
        } else {
            galleryGroup.style.display = 'none';
        }
    }

    if (titleEl) titleEl.textContent = title;
    if (imgEl) { imgEl.style.display = 'none'; imgEl.onload = null; imgEl.onerror = null; imgEl.src = ''; }
    if (canvasEl) canvasEl.style.display = 'none';
    if (pdfEl) { pdfEl.style.display = 'none'; pdfEl.src = 'about:blank'; }
    if (errEl) errEl.style.display = 'none';

    let viewUrl = src;
    let isPdf = /\.pdf(\?.*)?$/i.test(src) || src.startsWith('data:application/pdf');

    if (src.startsWith('data:')) {
        try {
            const parts = src.split(',');
            const mimeMatch = parts[0].match(/:(.*?);/);
            const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
            if (mimeType.includes('pdf')) isPdf = true;
            const bin = atob(parts[1]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            activeLightboxBlobUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
            viewUrl = activeLightboxBlobUrl;
        } catch {}
    }

    if (dlBtn) dlBtn.onclick = () => downloadMediaAttachment(activeLightboxRawSrc, activeLightboxDownloadName);
    if (openRawBtn) openRawBtn.onclick = () => window.open(viewUrl, '_blank', 'noopener');
    if (printBtn) {
        printBtn.onclick = () => {
            if (isPdf) {
                window.open(viewUrl, '_blank', 'noopener');
            } else {
                const pw = window.open('', '_blank', 'width=860,height=740');
                if (pw) {
                    pw.document.write(`<!DOCTYPE html><html><head><title>${escapeHtml(title)}</title><style>body{margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#fff;}img{max-width:100%;height:auto;}</style></head><body><img src="${viewUrl}" onload="setTimeout(()=>window.print(),150)"></body></html>`);
                    pw.document.close();
                }
            }
        };
    }

    openModal('lightbox-overlay');
    bindLightboxGestures();

    if (isPdf && pdfEl) {
        if (zoomGroup) zoomGroup.style.display = 'none';
        if (hintEl) hintEl.textContent = 'PDF Document Preview — tap ⬇️ Download to save to your device.';
        pdfEl.src = viewUrl;
        pdfEl.style.display = 'block';
    } else if (imgEl) {
        if (zoomGroup) zoomGroup.style.display = 'inline-flex';
        if (canvasEl) canvasEl.style.display = 'flex';
        if (hintEl) hintEl.textContent = activeLightboxGallery
            ? 'Use ◀ / ▶ to switch photos • Pinch, tap image, or press 🔍+ to enlarge up to 500%.'
            : 'Pinch with 2 fingers, tap image, scroll wheel, or press 🔍+ to enlarge up to 500%.';
        imgEl.onclick = () => {
            if (lightboxJustDragged) return;
            applyLightboxZoom(lightboxZoomLevel > 1.1 ? 1 : 2.25, true);
        };
        if (zIn) zIn.onclick = () => applyLightboxZoom(lightboxZoomLevel + 0.6, true);
        if (zOut) zOut.onclick = () => applyLightboxZoom(lightboxZoomLevel - 0.6, true);
        if (zReset) zReset.onclick = () => applyLightboxZoom(1, false);
        imgEl.onload = () => {
            lightboxBaseFitWidth = 0;
            applyLightboxZoom(1, false);
        };
        imgEl.onerror = () => {
            imgEl.style.display = 'none';
            if (canvasEl) canvasEl.style.display = 'none';
            if (errEl) errEl.style.display = 'block';
        };
        imgEl.style.display = 'block';
        imgEl.src = viewUrl;
        if (imgEl.complete && imgEl.naturalWidth > 0) {
            requestAnimationFrame(() => {
                lightboxBaseFitWidth = 0;
                applyLightboxZoom(1, false);
            });
        }
    }
};

document.addEventListener('keydown', (e) => {
    const lb = document.getElementById('lightbox-overlay');
    if (!lb || !lb.classList.contains('active')) return;
    if (e.key === 'ArrowLeft') stepLightboxGallery(-1);
    else if (e.key === 'ArrowRight') stepLightboxGallery(1);
});

window.openPhotoLightbox = function() {
    const asset = state.assets.find(a => a.id === activeDrawerAssetId);
    const photos = getAssetPhotos(asset);
    const tag = (asset && asset.tag) || (DOM.drawerTag ? DOM.drawerTag.textContent : 'Asset');
    if (photos.length > 0) {
        const safeIdx = Math.max(0, Math.min(activeDrawerPhotoIndex, photos.length - 1));
        const label = photos.length > 1 ? `📷 Device Photo — ${tag} (${safeIdx + 1}/${photos.length})` : `📷 Device Photo — ${tag}`;
        openMediaViewerModal(
            photos[safeIdx],
            label,
            `IMS_Photo_${tag}_${safeIdx + 1}`,
            photos.length > 1 ? { items: photos, index: safeIdx, titleBase: `📷 Device Photo — ${tag}`, downloadBase: `IMS_Photo_${tag}` } : null
        );
        return;
    }
    const src = DOM.drawerPhotoImg ? DOM.drawerPhotoImg.getAttribute('src') : '';
    if (!src) return;
    openMediaViewerModal(src, `📷 Device Photo — ${tag}`, `IMS_Photo_${tag}`);
};

// ================= STATE & STORAGE HANDLERS =================
function saveState() {
    // Cap transaction history at 500 entries to prevent storage bloat
    if (state.transactions.length > 500) {
        state.transactions = state.transactions.slice(0, 500);
    }
    saveStateLocally();
    triggerNeonCloudSync(false, false);
}

function saveStateLocally() {
    try {
        localStorage.setItem('ims_assets', JSON.stringify(state.assets));
        localStorage.setItem('ims_vendors', JSON.stringify(state.vendors));
        localStorage.setItem('ims_employees', JSON.stringify(state.employees));
        localStorage.setItem('ims_maintenance', JSON.stringify(state.maintenance));
        localStorage.setItem('ims_transactions', JSON.stringify(state.transactions));
        localStorage.setItem('ims_dispatches', JSON.stringify(state.dispatches || []));
        localStorage.setItem('ims_bulk_stock', JSON.stringify(state.bulkStock || []));
        localStorage.setItem('ims_company_settings', JSON.stringify(getCompanySettings()));
        localStorage.setItem('ims_categories', JSON.stringify(state.categories));
        localStorage.setItem('ims_departments', JSON.stringify(state.departments));
    } catch (err) {
        console.warn('LocalStorage quota warning:', err);
    }
}

function loadState() {
    try {
        state.assets = JSON.parse(localStorage.getItem('ims_assets')) || [];
        state.vendors = JSON.parse(localStorage.getItem('ims_vendors')) || [];
        state.employees = JSON.parse(localStorage.getItem('ims_employees')) || [];
        state.maintenance = JSON.parse(localStorage.getItem('ims_maintenance')) || [];
        state.transactions = JSON.parse(localStorage.getItem('ims_transactions')) || [];
        state.dispatches = JSON.parse(localStorage.getItem('ims_dispatches')) || [];
        state.bulkStock = JSON.parse(localStorage.getItem('ims_bulk_stock')) || [];
        const savedBrand = JSON.parse(localStorage.getItem('ims_company_settings') || 'null');
        if (savedBrand) state.companySettings = Object.assign({}, getCompanySettings(), savedBrand);
        state.categories = JSON.parse(localStorage.getItem('ims_categories')) || ['Laptop', 'Computer', 'Printer', 'UPS', 'Accessory', 'Monitor', 'Scanner'];
        state.departments = JSON.parse(localStorage.getItem('ims_departments')) || ['IT Consultant', 'Studio', 'Human Resources', 'Finance & Accounts', 'IT', 'Operations', 'Business Development', 'Outsourcing', 'CLAN'];
    } catch {
        state.assets = [];
        state.dispatches = [];
        state.bulkStock = [];
    }

    state.adminPassword = localStorage.getItem('ims_admin_password') || 'queenbee';
    state.staffPassword = localStorage.getItem('ims_staff_password') || 'ims';
}

function seedDemoData(notifyUser = true) {
    if (notifyUser && !confirm('This will replace your current inventory with the bundled baseline dataset (95 assets & 6 vendors). Continue?')) {
        return;
    }
    if (window.IMS_SEED_DATA) {
        state.vendors = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.vendors || []));
        state.employees = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.employees || []));
        state.assets = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.assets || []));
        state.maintenance = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.maintenance || []));
        state.transactions = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.transactions || []));
        if (window.IMS_SEED_DATA.categories) {
            state.categories = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.categories));
        }
        if (window.IMS_SEED_DATA.departments) {
            state.departments = JSON.parse(JSON.stringify(window.IMS_SEED_DATA.departments));
        }

        saveState();
        renderAll();

        if (notifyUser) {
            alert(`Baseline database restored: ${state.assets.length} assets, ${state.maintenance.length} maintenance records, and ${state.vendors.length} vendors loaded.`);
        }
    } else {
        alert('Error: Baseline database engine (demo-data.js) failed to load.');
    }
}

function confirmResetDatabase() {
    if (confirm('WARNING: Are you sure you want to wipe the Asset database? This deletes all computers, laptops, parts, vendors, dispatches, bulk stock, and assignments!')) {
        state.assets = [];
        state.vendors = [];
        state.employees = [];
        state.maintenance = [];
        state.transactions = [];
        state.dispatches = [];
        state.bulkStock = [];
        saveState();
        renderAll();
        alert('Database wiped. Starting with an empty asset management console.');
    }
}

// ================= GENERAL UI CONTROLLER =================
function switchTab(tabId) {
    if (typeof stopAllCameraScanners === 'function') stopAllCameraScanners();
    if (typeof closeMobileDrawer === 'function') closeMobileDrawer();
    DOM.tabButtons.forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });
    DOM.tabContents.forEach(content => {
        content.classList.toggle('active', content.id === tabId);
    });
    document.querySelectorAll('[data-mobile-tab]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-mobile-tab') === tabId);
    });
    document.querySelectorAll('[data-mobile-nav]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-mobile-nav') === tabId);
    });
    if (window.innerWidth <= 768) {
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (tabId === 'dashboard-tab') {
        renderDashboardCharts();
    } else if (tabId === 'dispatch-tab') {
        renderDispatchTab();
    } else if (tabId === 'bulk-stock-tab') {
        renderBulkStockTab();
    } else if (tabId === 'settings-tab' && state.isAdmin) {
        populateBrandingForm();
        if (window.IMS_NEON_ACTIVE) {
            loadTeamUsers();
            loadRegisteredCompanies();
        }
    }
}

function renderAll() {
    populateCategoriesAndDepartments();
    populateVendorDropdowns();
    populateEmployeeDatalist();

    renderDashboardKPIs();
    renderDashboardCharts();
    if (activeMaintTab === 'logs') {
        renderDashboardMaintenanceLogs();
    } else {
        renderDashboardMonthlyCost();
    }

    renderInventoryTable();
    renderDispatchTab();
    renderBulkStockTab();
    renderVendors();
    renderLogs();
    renderSettingsManagers();
}

function populateVendorDropdowns() {
    const prevAssetVendor = DOM.assetVendorSelect ? DOM.assetVendorSelect.value : '';
    const prevMaintVendor = DOM.maintVendorSelect ? DOM.maintVendorSelect.value : '';

    let assetOptions = '<option value="">None / Unknown Vendor</option>';
    let maintOptions = '<option value="" disabled selected>Choose a Supplier...</option>';
    state.vendors.forEach(v => {
        const label = `${escapeHtml(v.name)}${v.mobile ? ' (' + escapeHtml(v.mobile) + ')' : ''}`;
        const option = `<option value="${escapeHtml(v.id)}">${label}</option>`;
        assetOptions += option;
        maintOptions += option;
    });
    if (DOM.assetVendorSelect) {
        DOM.assetVendorSelect.innerHTML = assetOptions;
        if (prevAssetVendor) DOM.assetVendorSelect.value = prevAssetVendor;
    }
    if (DOM.maintVendorSelect) {
        DOM.maintVendorSelect.innerHTML = maintOptions;
        if (prevMaintVendor) DOM.maintVendorSelect.value = prevMaintVendor;
    }
}

function populateEmployeeDatalist() {
    let listItems = '';
    state.employees.forEach(emp => {
        listItems += `<option value="${escapeHtml(emp.name)}">${escapeHtml(emp.department)}</option>`;
    });
    DOM.employeesListDatalist.innerHTML = listItems;
}

function logTransaction(type, assetTag, assetName, details) {
    const transaction = {
        id: 't-' + Date.now() + Math.floor(Math.random() * 100),
        timestamp: new Date().toISOString(),
        type,
        assetTag,
        assetName,
        details,
        operator: getCurrentOperatorLabel()
    };
    state.transactions.unshift(transaction);
    saveState();
    renderLogs();
    renderDashboardKPIs();
}

// ================= WARRANTY HELPER =================
function getWarrantyStatus(expiryDateStr) {
    if (!expiryDateStr) return null;
    const expiry = new Date(expiryDateStr + 'T23:59:59');
    if (isNaN(expiry.getTime())) return null;

    const now = new Date();
    const diffDays = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
        return { label: 'Expired', cls: 'warranty-expired' };
    }
    if (diffDays <= 30) {
        return { label: `Expiring (${diffDays}d)`, cls: 'warranty-expiring' };
    }
    return { label: 'Active', cls: 'warranty-active' };
}

// ================= DASHBOARD CONTROLLERS =================
function renderDashboardKPIs() {
    const activeAssets = state.assets.filter(a => a.status !== 'Retired');
    const workstations = activeAssets.filter(a => a.category === 'Computer' || a.category === 'Laptop').length;
    DOM.kpiWorkstations.textContent = workstations;

    const totalAssets = activeAssets.length;
    const assignedAssets = activeAssets.filter(a => a.status === 'Assigned').length;
    const availableAssets = activeAssets.filter(a => a.status === 'Available').length;
    const rate = totalAssets > 0 ? Math.round((assignedAssets / totalAssets) * 100) : 0;
    DOM.kpiDeploymentRate.textContent = `${rate}%`;
    if (DOM.kpiDeploymentBar) {
        DOM.kpiDeploymentBar.style.width = `${rate}%`;
    }
    if (DOM.kpiDeploymentSub) {
        DOM.kpiDeploymentSub.textContent = `${assignedAssets} of ${totalAssets} assigned`;
    }

    const maintenanceCount = state.assets.filter(a => a.status === 'Maintenance').length;
    DOM.kpiMaintenance.textContent = maintenanceCount;

    DOM.kpiVendors.textContent = state.vendors.length;

    // Total Inventory Valuation (excluding Retired)
    const totalValuation = activeAssets.reduce((sum, a) => sum + (parseFloat(a.price) || 0), 0);
    if (DOM.kpiTotalValue) {
        DOM.kpiTotalValue.textContent = formatCurrencyInt(totalValuation);
        DOM.kpiTotalValue.title = formatTaka(totalValuation);
    }

    // Unpaid Maintenance Dues
    const unpaidLogs = state.maintenance.filter(m => m.status === 'Unpaid');
    const unpaidTotal = unpaidLogs.reduce((sum, m) => sum + (parseFloat(m.cost) || 0), 0);
    if (DOM.kpiUnpaidCost) {
        DOM.kpiUnpaidCost.textContent = formatCurrencyInt(unpaidTotal);
        DOM.kpiUnpaidCost.title = formatTaka(unpaidTotal);
    }
    if (DOM.kpiUnpaidCount) {
        DOM.kpiUnpaidCount.textContent = `${unpaidLogs.length} pending ${unpaidLogs.length === 1 ? 'bill' : 'bills'}`;
    }

    // Hero Strip Live Summary & Health Pills
    const cs = getCompanySettings();
    if (DOM.dashLiveSummary) {
        const retiredCount = state.assets.filter(a => a.status === 'Retired').length;
        const retiredPart = retiredCount > 0 ? ` • ${retiredCount} retired` : '';
        DOM.dashLiveSummary.textContent = `${cs.companyName} • ${totalAssets} active assets across ${state.departments.length} departments${retiredPart}`;
    }
    if (DOM.pillAvailableText) {
        DOM.pillAvailableText.textContent = `${availableAssets} Ready in Stock`;
    }
    if (DOM.pillDispatchedText) {
        const dispatchedCount = activeAssets.filter(a => a.status === 'Dispatched').length;
        DOM.pillDispatchedText.textContent = `${dispatchedCount} Out on Dispatch`;
    }
    const lowBulkPill = document.getElementById('pill-low-bulk-stock');
    const lowBulkText = document.getElementById('pill-low-bulk-text');
    if (lowBulkPill && lowBulkText) {
        const lowCount = (state.bulkStock || []).filter(b => Number(b.availableQty) <= Number(b.minAlert || 0)).length;
        if (lowCount > 0) {
            lowBulkPill.style.display = 'inline-flex';
            lowBulkText.textContent = `${lowCount} Low Bulk Stock`;
        } else {
            lowBulkPill.style.display = 'none';
        }
    }
    if (DOM.pillWarrantyText && DOM.pillWarrantyAlerts) {
        let expiredCount = 0;
        let expiringSoonCount = 0;
        activeAssets.forEach(a => {
            const w = getWarrantyStatus(a.warrantyExpiry);
            if (!w) return;
            if (w.cls === 'warranty-expired') expiredCount++;
            else if (w.cls === 'warranty-expiring') expiringSoonCount++;
        });
        const totalAlerts = expiredCount + expiringSoonCount;
        DOM.pillWarrantyAlerts.className = 'health-pill ' + (expiredCount > 0 ? 'health-pill-danger' : (expiringSoonCount > 0 ? 'health-pill-warning' : 'health-pill-success'));
        DOM.pillWarrantyText.textContent = totalAlerts > 0
            ? `${expiredCount} Expired / ${expiringSoonCount} Expiring Warranties`
            : 'All Warranties Healthy';
    }
}

function renderDashboardMaintenanceLogs() {
    const container = DOM.dashboardMaintContainer;
    if (!container) return;
    container.innerHTML = '';

    if (state.maintenance.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">🔧</div>
                <p style="font-size: 13px;">No hardware upgrades or repairs logged yet.</p>
            </div>`;
        if (DOM.dashboardMaintPagination) DOM.dashboardMaintPagination.style.display = 'none';
        return;
    }

    const sortedLogs = [...state.maintenance].sort((a, b) => new Date(b.date) - new Date(a.date));
    const totalItems = sortedLogs.length;
    const totalPages = Math.ceil(totalItems / dashboardMaintPagination.pageSize);

    if (dashboardMaintPagination.currentPage > totalPages && totalPages > 0) {
        dashboardMaintPagination.currentPage = totalPages;
    }
    if (dashboardMaintPagination.currentPage < 1) {
        dashboardMaintPagination.currentPage = 1;
    }

    const startIdx = (dashboardMaintPagination.currentPage - 1) * dashboardMaintPagination.pageSize;
    const endIdx = Math.min(startIdx + dashboardMaintPagination.pageSize, totalItems);
    const pageLogs = sortedLogs.slice(startIdx, endIdx);

    pageLogs.forEach(log => {
        const linkedAsset = state.assets.find(a => a.id === log.assetId);
        const displayName = linkedAsset ? linkedAsset.name : (log.assetName || 'Removed Asset');
        const displayTag = linkedAsset ? linkedAsset.tag : (log.assetTag || 'N/A');

        const div = document.createElement('div');
        div.className = 'alert-item';
        div.style.cursor = linkedAsset ? 'pointer' : 'default';
        div.style.flexDirection = 'column';
        div.style.alignItems = 'stretch';
        div.style.gap = '8px';
        if (linkedAsset) {
            div.addEventListener('click', () => openDrawer(linkedAsset.id));
        }

        let statusBadgeClass = 'maint-in-progress';
        if (log.status === 'Awaiting Parts') statusBadgeClass = 'maint-awaiting-parts';
        else if (log.status === 'Unpaid') statusBadgeClass = 'maint-unpaid';
        else if (log.status === 'Completed') statusBadgeClass = 'maint-completed';

        const costDisplay = log.cost ? ` (${formatTaka(log.cost)})` : '';

        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                <div>
                    <strong style="color:var(--text-primary); font-size:13.5px;">${escapeHtml(displayName)}</strong>
                    <span class="asset-tag-pill" style="font-size: 10px; padding: 1px 4px; margin-left: 6px;">${escapeHtml(displayTag)}</span>
                </div>
                <span class="status-badge ${statusBadgeClass}" style="padding:2px 6px; font-size:9.5px; font-weight:700;">${escapeHtml(log.status || 'Completed')}</span>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; width:100%; border-top:1px dashed rgba(255,255,255,0.05); padding-top:6px; margin-top:2px;">
                <p style="font-size: 11.5px; color: var(--text-secondary); margin:0;">
                    <strong>${escapeHtml(log.partReplaced)}</strong>${costDisplay} — ${escapeHtml(log.description)}
                </p>
                <div style="font-size: 11px; color: var(--text-muted); font-weight:600; font-family:monospace; flex-shrink:0; margin-left:8px;">
                    ${escapeHtml(log.date)}
                </div>
            </div>
        `;
        container.appendChild(div);
    });

    if (DOM.dashboardMaintPagination) {
        if (totalItems > dashboardMaintPagination.pageSize) {
            DOM.dashboardMaintPagination.style.display = 'flex';
            DOM.dashboardMaintInfo.textContent = `Page ${dashboardMaintPagination.currentPage} of ${totalPages}`;
            DOM.btnDashMaintPrev.disabled = (dashboardMaintPagination.currentPage === 1);
            DOM.btnDashMaintNext.disabled = (dashboardMaintPagination.currentPage === totalPages);
        } else {
            DOM.dashboardMaintPagination.style.display = 'none';
        }
    }
}

function switchMaintTab(tab) {
    activeMaintTab = tab;
    if (tab === 'logs') {
        DOM.btnMaintTabLogs.classList.add('active');
        DOM.btnMaintTabCost.classList.remove('active');
        DOM.dashboardMaintContainer.style.display = 'block';
        DOM.dashboardMaintCostContainer.style.display = 'none';
        renderDashboardMaintenanceLogs();
    } else {
        DOM.btnMaintTabCost.classList.add('active');
        DOM.btnMaintTabLogs.classList.remove('active');
        DOM.dashboardMaintContainer.style.display = 'none';
        DOM.dashboardMaintCostContainer.style.display = 'block';
        if (DOM.dashboardMaintPagination) DOM.dashboardMaintPagination.style.display = 'none';
        renderDashboardMonthlyCost();
    }
}

function renderDashboardMonthlyCost() {
    const container = DOM.dashboardMaintCostContainer;
    if (!container) return;
    container.innerHTML = '';

    if (state.maintenance.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">💰</div>
                <p style="font-size: 13px;">No maintenance costs recorded yet.</p>
            </div>`;
        return;
    }

    const monthlyCosts = {};
    let grandTotal = 0;

    state.maintenance.forEach(log => {
        if (!log.date) return;
        const dateObj = new Date(log.date);
        if (isNaN(dateObj.getTime())) return;

        const year = dateObj.getFullYear();
        const monthName = dateObj.toLocaleString('default', { month: 'long' });
        const key = `${monthName} ${year}`;
        const sortKey = `${year}-${String(dateObj.getMonth() + 1).padStart(2, '0')}`;
        const costVal = parseFloat(log.cost || 0);

        if (!monthlyCosts[key]) {
            monthlyCosts[key] = { cost: 0, sortKey };
        }
        monthlyCosts[key].cost += costVal;
        grandTotal += costVal;
    });

    const sortedCosting = Object.entries(monthlyCosts)
        .map(([label, data]) => ({ label, cost: data.cost, sortKey: data.sortKey }))
        .sort((a, b) => b.sortKey.localeCompare(a.sortKey));

    const totalDiv = document.createElement('div');
    totalDiv.style.background = 'rgba(var(--color-primary-rgb), 0.05)';
    totalDiv.style.border = '1px solid rgba(var(--color-primary-rgb), 0.15)';
    totalDiv.style.padding = '12px';
    totalDiv.style.borderRadius = 'var(--radius-sm)';
    totalDiv.style.marginBottom = '16px';
    totalDiv.style.textAlign = 'center';
    totalDiv.innerHTML = `
        <span style="font-size:11px; color:var(--text-secondary); text-transform:uppercase; letter-spacing:1px; font-weight:600;">Total Hardware Costing</span>
        <h3 style="font-size:22px; color:var(--text-primary); margin-top:4px; font-family:var(--font-header); font-weight:700;">${formatTaka(grandTotal)}</h3>
    `;
    container.appendChild(totalDiv);

    sortedCosting.forEach(item => {
        const div = document.createElement('div');
        div.className = 'alert-item';
        div.style.justifyContent = 'space-between';
        div.style.alignItems = 'center';
        div.style.padding = '12px';
        div.style.marginBottom = '8px';
        div.innerHTML = `
            <span style="font-weight:600; color:var(--text-primary); font-size:13.5px;">${escapeHtml(item.label)}</span>
            <span style="font-weight:700; color:var(--color-primary); font-family:monospace; font-size:14.5px;">${formatTaka(item.cost)}</span>
        `;
        container.appendChild(div);
    });
}

function renderDashboardCharts() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textPrimaryColor = isDark ? '#f1f5f9' : '#0f172a';

    // 1. Dynamic Category Chart & Accurate Status Breakdown (Fixed: Available / Retired)
    const counts = {};
    const statusBreakdown = {};
    state.categories.forEach(cat => {
        counts[cat] = 0;
        statusBreakdown[cat] = { Assigned: 0, Available: 0, Dispatched: 0, Maintenance: 0, Retired: 0 };
    });

    state.assets.forEach(a => {
        const cat = a.category || 'Other';
        if (counts[cat] === undefined) {
            counts[cat] = 0;
            statusBreakdown[cat] = { Assigned: 0, Available: 0, Dispatched: 0, Maintenance: 0, Retired: 0 };
        }
        counts[cat]++;
        const st = a.status || 'Available';
        statusBreakdown[cat][st] = (statusBreakdown[cat][st] || 0) + 1;
    });

    // Sort categories highest -> lowest so top categories appear first
    const sortedCatEntries = Object.entries(counts)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1]);

    const categoryLabels = sortedCatEntries.map(e => e[0]);
    const categoryData = sortedCatEntries.map(e => e[1]);
    const coreColors = ['#3b82f6', '#ec2028', '#f97316', '#8b5cf6', '#f59e0b', '#10b981', '#06b6d4', '#6e6f71'];
    const categoryColors = categoryLabels.map((_, i) => coreColors[i % coreColors.length]);
    const grandAssetTotal = state.assets.length || 1;

    // Fleet Status Micro-Cards beneath the Doughnut (fills lower-left with useful live status tiles)
    const fleetContainer = document.getElementById('category-fleet-status');
    if (fleetContainer) {
        const totals = { Assigned: 0, Available: 0, Dispatched: 0, Maintenance: 0, Retired: 0 };
        state.assets.forEach(a => {
            const st = a.status || 'Available';
            if (totals[st] !== undefined) totals[st]++;
        });
        const fleetCards = [
            { label: 'Assigned', count: totals.Assigned, color: '#3b82f6', filter: { status: 'Assigned' } },
            { label: 'In Stock', count: totals.Available, color: '#10b981', filter: { status: 'Available' } },
            { label: 'Dispatched', count: totals.Dispatched, color: '#06b6d4', filter: { status: 'Dispatched' } },
            { label: 'Repair / Retired', count: totals.Maintenance + totals.Retired, color: '#f59e0b', filter: { status: totals.Maintenance > 0 ? 'Maintenance' : 'Retired' } }
        ];
        fleetContainer.innerHTML = '';
        fleetCards.forEach(fc => {
            const pct = Math.round((fc.count / grandAssetTotal) * 100);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fleet-stat-tile';
            btn.title = `Click to view ${fc.label} assets`;
            btn.innerHTML = `
                <div class="fleet-stat-top">
                    <span class="fleet-dot" style="background:${fc.color};"></span>
                    <span class="fleet-label">${fc.label}</span>
                </div>
                <div class="fleet-stat-bottom">
                    <strong class="fleet-num">${fc.count}</strong>
                    <span class="fleet-pct">${pct}%</span>
                </div>
            `;
            btn.addEventListener('click', () => navigateToFilteredInventory(fc.filter));
            fleetContainer.appendChild(btn);
        });
    }

    const detailsContainer = document.getElementById('category-details-list');
    if (detailsContainer) {
        detailsContainer.innerHTML = '';
        let renderedRows = 0;
        categoryLabels.forEach((cat, index) => {
            const total = counts[cat];
            if (total === 0) return;
            renderedRows++;

            const breakdown = statusBreakdown[cat];
            const color = categoryColors[index % categoryColors.length];
            const sharePct = Math.round((total / grandAssetTotal) * 100);

            const parts = [];
            if (breakdown.Assigned > 0) parts.push(`<span style="color: var(--text-primary); font-weight:600;">${breakdown.Assigned}</span> Assigned`);
            if (breakdown.Available > 0) parts.push(`<span style="color: var(--color-success); font-weight:600;">${breakdown.Available}</span> Available`);
            if (breakdown.Dispatched > 0) parts.push(`<span style="color: #0284c7; font-weight:600;">${breakdown.Dispatched}</span> Out`);
            if (breakdown.Maintenance > 0) parts.push(`<span style="color: var(--color-warning); font-weight:600;">${breakdown.Maintenance}</span> Repair`);
            if (breakdown.Retired > 0) parts.push(`<span style="color: var(--color-danger); font-weight:600;">${breakdown.Retired}</span> Retired`);

            const statusString = parts.length > 0 ? parts.join(' • ') : 'No items';

            const rowEl = document.createElement('div');
            rowEl.className = 'category-row-item';
            rowEl.title = `Filter inventory by ${cat}`;
            rowEl.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <span style="font-weight:600; font-size:12.5px; display:flex; align-items:center; gap:7px; color:var(--text-primary); min-width:0;">
                        <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background-color:${color}; flex-shrink:0;"></span>
                        <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(cat)}</span>
                    </span>
                    <span style="display:inline-flex; align-items:center; gap:6px; flex-shrink:0;">
                        <span style="font-weight:700; font-size:12px; color:var(--text-primary);">${total}</span>
                        <span class="cat-share-pill">${sharePct}%</span>
                    </span>
                </div>
                <div class="cat-share-track">
                    <div class="cat-share-fill" style="width:${Math.max(4, sharePct)}%; background:${color};"></div>
                </div>
                <div style="font-size:11px; color:var(--text-secondary); line-height: 1.3;">
                    ${statusString}
                </div>
            `;
            rowEl.addEventListener('click', () => navigateToFilteredInventory({ category: cat }));
            detailsContainer.appendChild(rowEl);
        });
        if (renderedRows === 0) {
            detailsContainer.innerHTML = '<div style="font-size:12px; color:var(--text-muted); text-align:center; padding-top:20px;">No categories recorded</div>';
        }
    }

    if (categoryChart) categoryChart.destroy();
    const canvas = document.getElementById('category-chart');
    if (canvas && typeof Chart !== 'undefined') {
        const ctx = canvas.getContext('2d');
        categoryChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: categoryLabels,
                datasets: [{
                    data: categoryData,
                    backgroundColor: categoryColors,
                    borderWidth: isDark ? 2 : 1,
                    borderColor: isDark ? '#101625' : '#ffffff',
                    hoverOffset: 10
                }]
            },
            plugins: [{
                id: 'centerText',
                beforeDraw(chart) {
                    const { ctx, chartArea } = chart;
                    if (!chartArea) return;
                    const { left, right, top, bottom } = chartArea;
                    const centerX = (left + right) / 2;
                    const centerY = (top + bottom) / 2;
                    ctx.save();
                    ctx.font = 'bold 20px Inter';
                    ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(state.assets.length.toString(), centerX, centerY - 6);
                    ctx.font = '600 9px Inter';
                    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
                    ctx.fillText('TOTAL ASSETS', centerX, centerY + 12);
                    ctx.restore();
                }
            }],
            options: {
                responsive: true,
                maintainAspectRatio: false,
                onClick: (_evt, elements) => {
                    if (elements && elements.length > 0) {
                        const clickedCat = categoryLabels[elements[0].index];
                        if (clickedCat) navigateToFilteredInventory({ category: clickedCat });
                    }
                },
                onHover: (evt, elements) => {
                    if (evt.native && evt.native.target) {
                        evt.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                    }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: isDark ? '#0c1221' : '#ffffff',
                        titleColor: textPrimaryColor,
                        bodyColor: textPrimaryColor,
                        borderColor: 'rgba(236, 32, 40, 0.2)',
                        borderWidth: 1,
                        padding: 10,
                        callbacks: {
                            label(context) {
                                const label = context.label || '';
                                const val = context.raw || 0;
                                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                                const pct = total > 0 ? Math.round((val / total) * 100) : 0;
                                return ` ${label}: ${val} units (${pct}%)`;
                            }
                        }
                    }
                },
                cutout: '75%'
            }
        });
    }

    // 2. Department Chart (Sorted Highest -> Lowest, Click-to-Filter)
    const deptCounts = {};
    state.departments.forEach(dept => { deptCounts[dept] = 0; });

    let unassignedCount = 0;
    state.assets.forEach(a => {
        if (a.status === 'Retired') return;
        if (a.assignedUser && a.department) {
            deptCounts[a.department] = (deptCounts[a.department] || 0) + 1;
        } else {
            unassignedCount++;
        }
    });

    const sortedDeptEntries = Object.entries(deptCounts).sort((a, b) => b[1] - a[1]);
    if (unassignedCount > 0) {
        sortedDeptEntries.push(['Unassigned', unassignedCount]);
    }

    const deptLabels = sortedDeptEntries.map(e => e[0]);
    const deptData = sortedDeptEntries.map(e => e[1]);
    const deptColors = deptLabels.map((label, i) => {
        if (label === 'Unassigned') return isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(100, 116, 139, 0.25)';
        return coreColors[(i + 1) % coreColors.length];
    });

    if (departmentChart) departmentChart.destroy();
    const deptCanvas = document.getElementById('department-chart');
    if (deptCanvas && typeof Chart !== 'undefined') {
        const deptCtx = deptCanvas.getContext('2d');
        departmentChart = new Chart(deptCtx, {
            type: 'bar',
            data: {
                labels: deptLabels,
                datasets: [{
                    label: 'Assets Count',
                    data: deptData,
                    indexAxis: 'y',
                    backgroundColor: deptColors,
                    borderWidth: 0,
                    borderRadius: 6,
                    maxBarThickness: 18
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: 'y',
                onClick: (_evt, elements) => {
                    if (elements && elements.length > 0) {
                        const clickedDept = deptLabels[elements[0].index];
                        if (clickedDept === 'Unassigned') {
                            navigateToFilteredInventory({ department: '__unassigned__' });
                        } else if (clickedDept) {
                            navigateToFilteredInventory({ department: clickedDept });
                        }
                    }
                },
                onHover: (evt, elements) => {
                    if (evt.native && evt.native.target) {
                        evt.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                    }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: isDark ? '#0c1221' : '#ffffff',
                        titleColor: textPrimaryColor,
                        bodyColor: textPrimaryColor,
                        borderColor: 'rgba(236, 32, 40, 0.2)',
                        borderWidth: 1,
                        padding: 10
                    }
                },
                scales: {
                    x: {
                        grid: { color: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)' },
                        ticks: { color: textPrimaryColor, font: { family: 'Inter', size: 11 }, stepSize: 1, precision: 0 }
                    },
                    y: {
                        grid: { display: false },
                        ticks: { color: textPrimaryColor, font: { family: 'Inter', size: 11, weight: 500 } }
                    }
                }
            }
        });
    }
}

// ================= SORT & TABLE HELPERS =================
function handleSort(column) {
    if (sortConfig.column === column) {
        sortConfig.direction = sortConfig.direction === 'asc' ? 'desc' : 'asc';
    } else {
        sortConfig.column = column;
        sortConfig.direction = 'asc';
    }

    const headers = [
        { el: DOM.thTag, col: 'tag', name: 'Asset Tag' },
        { el: DOM.thName, col: 'name', name: 'Asset Name' },
        { el: DOM.thCategory, col: 'category', name: 'Category' },
        { el: DOM.thStatus, col: 'status', name: 'Status' },
        { el: DOM.thUser, col: 'assignedUser', name: 'Assigned User' }
    ];

    headers.forEach(h => {
        if (!h.el) return;
        let suffix = '\u00A0⇅';
        if (h.col === column) {
            suffix = sortConfig.direction === 'asc' ? '\u00A0▲' : '\u00A0▼';
        }
        h.el.textContent = h.name + suffix;
    });

    renderInventoryTable();
}

function sortAssets(assetsList) {
    const col = sortConfig.column;
    const dir = sortConfig.direction === 'asc' ? 1 : -1;

    return [...assetsList].sort((a, b) => {
        const valA = String(a[col] || '');
        const valB = String(b[col] || '');
        return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
}

function renderPaginationControls(totalPages) {
    const container = DOM.paginationPagesContainer;
    if (!container) return;
    container.innerHTML = '';

    const currentPage = paginationConfig.currentPage;
    const maxVisible = 5;

    let startPage = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    let endPage = Math.min(totalPages, startPage + maxVisible - 1);
    if (endPage - startPage + 1 < maxVisible) {
        startPage = Math.max(1, endPage - maxVisible + 1);
    }

    if (startPage > 1) {
        createPageButton(1);
        if (startPage > 2) createEllipsis();
    }
    for (let i = startPage; i <= endPage; i++) {
        createPageButton(i);
    }
    if (endPage < totalPages) {
        if (endPage < totalPages - 1) createEllipsis();
        createPageButton(totalPages);
    }

    function createPageButton(pageNum) {
        const btn = document.createElement('button');
        btn.className = 'btn-page-num' + (pageNum === currentPage ? ' active' : '');
        btn.textContent = pageNum;
        btn.addEventListener('click', () => {
            paginationConfig.currentPage = pageNum;
            renderInventoryTable();
        });
        container.appendChild(btn);
    }

    function createEllipsis() {
        const span = document.createElement('span');
        span.style.cssText = 'color: var(--text-muted); font-size: 13px; padding: 0 4px; display: inline-flex; align-items: center;';
        span.textContent = '...';
        container.appendChild(span);
    }
}

// ================= INVENTORY TABLE CONTROLLER =================
function getFilteredInventoryAssets() {
    const query = (DOM.inventorySearch ? DOM.inventorySearch.value : '').trim().toLowerCase();
    const catFilter = (DOM.filterCategory && DOM.filterCategory.value) || 'all';
    const deptFilter = (DOM.filterDepartment && DOM.filterDepartment.value) || 'all';
    const statFilter = (DOM.filterStatus && DOM.filterStatus.value) || 'all';
    const warrantyFilter = (DOM.filterWarranty && DOM.filterWarranty.value) || 'all';

    let filtered = state.assets.filter(asset => {
        if (catFilter !== 'all' && asset.category !== catFilter) return false;
        if (deptFilter !== 'all') {
            if (deptFilter === '__unassigned__') {
                if (asset.department) return false;
            } else if (asset.department !== deptFilter) {
                return false;
            }
        }
        if (statFilter !== 'all' && asset.status !== statFilter) return false;

        if (warrantyFilter !== 'all') {
            const w = getWarrantyStatus(asset.warrantyExpiry);
            if (warrantyFilter === 'alerts') {
                if (asset.status === 'Retired' || !w || (w.cls !== 'warranty-expired' && w.cls !== 'warranty-expiring')) return false;
            } else if (warrantyFilter === 'expired') {
                if (!w || w.cls !== 'warranty-expired') return false;
            } else if (warrantyFilter === 'expiring') {
                if (!w || w.cls !== 'warranty-expiring') return false;
            } else if (warrantyFilter === 'active') {
                if (!w || w.cls !== 'warranty-active') return false;
            } else if (warrantyFilter === 'none') {
                if (w) return false;
            }
        }

        if (query) {
            return (
                (asset.name || '').toLowerCase().includes(query) ||
                (asset.tag || '').toLowerCase().includes(query) ||
                (asset.model || '').toLowerCase().includes(query) ||
                (asset.brand || '').toLowerCase().includes(query) ||
                (asset.assignedUser || '').toLowerCase().includes(query) ||
                (asset.department || '').toLowerCase().includes(query) ||
                (asset.serial || '').toLowerCase().includes(query)
            );
        }
        return true;
    });

    return sortAssets(filtered);
}

function renderInventoryTable() {
    const tableBody = DOM.inventoryTableBody;
    const query = (DOM.inventorySearch ? DOM.inventorySearch.value : '').trim().toLowerCase();
    const catFilter = (DOM.filterCategory && DOM.filterCategory.value) || 'all';
    const deptFilter = (DOM.filterDepartment && DOM.filterDepartment.value) || 'all';
    const statFilter = (DOM.filterStatus && DOM.filterStatus.value) || 'all';
    const warrantyFilter = (DOM.filterWarranty && DOM.filterWarranty.value) || 'all';

    // Show/hide 1-click Clear Filters button whenever any filter is active
    const hasActiveFilters = Boolean(query) || catFilter !== 'all' || deptFilter !== 'all' || statFilter !== 'all' || warrantyFilter !== 'all';
    if (DOM.btnClearFilters) {
        DOM.btnClearFilters.style.display = hasActiveFilters ? 'inline-flex' : 'none';
    }

    tableBody.innerHTML = '';

    const filtered = getFilteredInventoryAssets();

    if (filtered.length === 0) {
        DOM.inventoryEmptyState.style.display = 'flex';
        if (DOM.inventoryPagination) DOM.inventoryPagination.style.display = 'none';
        return;
    } else {
        DOM.inventoryEmptyState.style.display = 'none';
        if (DOM.inventoryPagination) DOM.inventoryPagination.style.display = 'flex';
    }

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / paginationConfig.pageSize);
    if (paginationConfig.currentPage > totalPages && totalPages > 0) paginationConfig.currentPage = totalPages;
    if (paginationConfig.currentPage < 1) paginationConfig.currentPage = 1;

    const startIdx = (paginationConfig.currentPage - 1) * paginationConfig.pageSize;
    const endIdx = Math.min(startIdx + paginationConfig.pageSize, totalItems);

    if (DOM.paginationInfo) {
        DOM.paginationInfo.textContent = `Showing ${totalItems > 0 ? startIdx + 1 : 0}-${endIdx} of ${totalItems} assets`;
    }
    if (DOM.btnPagePrev) DOM.btnPagePrev.disabled = (paginationConfig.currentPage === 1);
    if (DOM.btnPageNext) DOM.btnPageNext.disabled = (paginationConfig.currentPage === totalPages || totalPages === 0);

    renderPaginationControls(totalPages);
    const pageAssets = filtered.slice(startIdx, endIdx);

    pageAssets.forEach(asset => {
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', (e) => {
            if (e.target.closest('.action-prevent-drawer')) return;
            openDrawer(asset.id);
        });

        const safeId = escapeHtml(asset.id);
        const statusClass = `status-${(asset.status || 'available').toLowerCase()}`;
        const userDisplay = asset.assignedUser
            ? `<div style="font-weight: 600;">${escapeHtml(asset.assignedUser)}</div><div style="font-size:11px; color:var(--text-muted);">${escapeHtml(asset.department || '')}</div>`
            : `<span style="color: var(--text-muted);">Unassigned</span>`;

        const warrantyInfo = getWarrantyStatus(asset.warrantyExpiry);
        const warrantyPill = warrantyInfo && warrantyInfo.cls !== 'warranty-active'
            ? `<span class="warranty-badge ${warrantyInfo.cls}" style="margin-left:6px;">${warrantyInfo.label}</span>`
            : '';

        const assetUpgrades = state.maintenance.filter(m => m.assetId === asset.id);
        const upgradesTitle = assetUpgrades.map(u => `${u.partReplaced} (${u.status || 'Completed'})`).join(', ');
        const upgradesText = assetUpgrades.length > 0
            ? escapeHtml(upgradesTitle)
            : `<span style="color:var(--text-muted); font-size:12px;">None</span>`;

        let actionsHtml = '';
        if (state.isAdmin) {
            if (asset.status === 'Available') {
                actionsHtml = `<button class="btn btn-primary btn-sm" onclick="openAssignModal('${safeId}')">Assign</button>`;
            } else if (asset.status === 'Assigned') {
                actionsHtml = `<button class="btn btn-secondary btn-sm" onclick="returnAsset('${safeId}')">Return</button>`;
            }
        }

        tr.innerHTML = `
            <td><span class="asset-tag-pill">${escapeHtml(asset.tag)}</span></td>
            <td>
                <div style="font-weight:600; color:var(--text-primary);">${escapeHtml(asset.name)}${warrantyPill}</div>
                <div style="font-size:12px; color:var(--text-secondary);">${escapeHtml(asset.brand || '-')} ${escapeHtml(asset.model || '')}</div>
            </td>
            <td style="color:var(--text-secondary); font-size:13.5px;">${escapeHtml(asset.category)}</td>
            <td style="font-size:12px; color:var(--text-muted); max-width:260px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(asset.specs || 'None')}">
                ${escapeHtml(asset.specs || 'N/A')}
            </td>
            <td><span class="status-badge ${statusClass}">${escapeHtml(asset.status)}</span></td>
            <td>${userDisplay}</td>
            <td style="font-size:12px; color:var(--text-secondary); max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(upgradesTitle)}">
                ${upgradesText}
            </td>
            <td style="text-align: right;" class="action-prevent-drawer">
                <div style="display:flex; justify-content:flex-end; gap:6px;">
                    ${actionsHtml}
                    <button class="btn btn-secondary btn-sm" style="padding: 5px 8px;" onclick="openDrawer('${safeId}')" title="Inspect Asset">🔎</button>
                </div>
            </td>
        `;
        tableBody.appendChild(tr);
    });
}

// ================= DETAIL DRAWER CONTROLLERS =================
function renderDrawerPhotoGallery(asset) {
    const photos = getAssetPhotos(asset);
    const photoDlBtn = document.getElementById('drawer-photo-download-btn');
    const photoRmBtn = document.getElementById('drawer-photo-remove-btn');
    const counterEl = document.getElementById('drawer-photo-counter');
    const prevBtn = document.getElementById('btn-drawer-photo-prev');
    const nextBtn = document.getElementById('btn-drawer-photo-next');
    const thumbsEl = document.getElementById('drawer-photo-thumbs');
    const captionEl = document.getElementById('drawer-photo-caption');

    if (photos.length === 0) {
        DOM.drawerPhotoImg.src = '';
        DOM.drawerPhotoContainer.style.display = 'none';
        if (thumbsEl) { thumbsEl.innerHTML = ''; thumbsEl.style.display = 'none'; }
        return;
    }

    activeDrawerPhotoIndex = Math.max(0, Math.min(activeDrawerPhotoIndex, photos.length - 1));
    const currentSrc = photos[activeDrawerPhotoIndex];

    DOM.drawerPhotoImg.onerror = () => {
        DOM.drawerPhotoImg.alt = 'Photo could not load (check R2 public URL or re-snap photo)';
    };
    DOM.drawerPhotoImg.src = currentSrc;
    DOM.drawerPhotoContainer.style.display = 'block';

    if (counterEl) {
        if (photos.length > 1) {
            counterEl.textContent = `${activeDrawerPhotoIndex + 1} / ${photos.length}`;
            counterEl.style.display = 'inline-block';
        } else {
            counterEl.style.display = 'none';
        }
    }
    if (prevBtn) prevBtn.style.display = photos.length > 1 ? 'flex' : 'none';
    if (nextBtn) nextBtn.style.display = photos.length > 1 ? 'flex' : 'none';
    if (captionEl) {
        captionEl.textContent = photos.length > 1
            ? `Photo ${activeDrawerPhotoIndex + 1} of ${photos.length} • Tap to zoom`
            : 'Tap photo to zoom';
    }

    if (photoDlBtn) {
        photoDlBtn.onclick = () => downloadMediaAttachment(currentSrc, `IMS_Photo_${asset.tag || 'Device'}_${activeDrawerPhotoIndex + 1}`);
    }
    if (photoRmBtn) {
        photoRmBtn.style.display = state.canOperate ? 'inline-flex' : 'none';
        photoRmBtn.onclick = () => removeDrawerPhoto(activeDrawerPhotoIndex);
    }

    if (thumbsEl) {
        if (photos.length > 1) {
            thumbsEl.style.display = 'flex';
            thumbsEl.innerHTML = photos.map((src, idx) => `
                <div class="photo-thumb-item ${idx === activeDrawerPhotoIndex ? 'active' : ''}" onclick="selectDrawerPhoto(${idx})" title="View photo ${idx + 1}">
                    <img src="${escapeHtml(src)}" alt="Thumb ${idx + 1}">
                    ${state.canOperate ? `<button type="button" class="photo-thumb-remove" title="Remove photo" onclick="event.stopPropagation(); removeDrawerPhoto(${idx})">&times;</button>` : ''}
                </div>
            `).join('');
        } else {
            thumbsEl.innerHTML = '';
            thumbsEl.style.display = 'none';
        }
    }
}

window.selectDrawerPhoto = function(idx) {
    const asset = state.assets.find(a => a.id === activeDrawerAssetId);
    if (!asset) return;
    activeDrawerPhotoIndex = idx;
    renderDrawerPhotoGallery(asset);
};

window.stepDrawerPhoto = function(delta) {
    const asset = state.assets.find(a => a.id === activeDrawerAssetId);
    if (!asset) return;
    const photos = getAssetPhotos(asset);
    if (photos.length < 2) return;
    activeDrawerPhotoIndex = (activeDrawerPhotoIndex + delta + photos.length) % photos.length;
    renderDrawerPhotoGallery(asset);
};

window.removeDrawerPhoto = async function(idx) {
    if (!state.canOperate) return;
    const asset = state.assets.find(a => a.id === activeDrawerAssetId);
    if (!asset) return;
    const photos = getAssetPhotos(asset);
    if (idx < 0 || idx >= photos.length) return;
    if (!confirm(`Remove photo ${idx + 1} of ${photos.length} from ${asset.tag}?`)) return;

    photos.splice(idx, 1);
    setAssetPhotos(asset, photos);
    activeDrawerPhotoIndex = Math.max(0, Math.min(idx, photos.length - 1));
    logTransaction('Status Change', asset.tag, asset.name, `Removed device photo (${photos.length} remaining).`);

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            await fetch('/api/records/assets/upsert', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(asset)
            });
        } catch {}
    }
    saveState();
    renderDrawerPhotoGallery(asset);
};

function openDrawer(assetId, photoIdx = 0) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    const safeId = escapeHtml(asset.id);
    DOM.drawerTag.textContent = asset.tag;
    DOM.drawerTitle.textContent = asset.name;
    DOM.drawerBrandModel.textContent = `${asset.brand || 'Generic'} ${asset.model || ''}`.trim();
    DOM.drawerSerial.textContent = asset.serial || 'N/A';
    DOM.drawerSpecs.textContent = asset.specs || 'None Specified';
    DOM.drawerPrice.textContent = formatTaka(asset.price || 0);
    DOM.drawerPurchaseDate.textContent = asset.purchaseDate || 'N/A';
    DOM.drawerWarrantyExpiry.textContent = asset.warrantyExpiry || 'No Warranty Recorded';

    // Warranty badge + Extend button
    if (DOM.drawerWarrantyBadge) {
        const wInfo = getWarrantyStatus(asset.warrantyExpiry);
        if (wInfo) {
            DOM.drawerWarrantyBadge.className = `warranty-badge ${wInfo.cls}`;
            DOM.drawerWarrantyBadge.textContent = wInfo.label;
            DOM.drawerWarrantyBadge.style.display = 'inline-flex';
        } else {
            DOM.drawerWarrantyBadge.style.display = 'none';
        }
    }
    if (DOM.btnDrawerExtendWarranty) {
        DOM.btnDrawerExtendWarranty.style.display = state.isAdmin ? 'inline-flex' : 'none';
        DOM.btnDrawerExtendWarranty.onclick = (e) => extendWarranty(asset.id, e);
    }

    DOM.drawerStatus.className = `status-badge status-${(asset.status || 'available').toLowerCase()}`;
    DOM.drawerStatus.textContent = asset.status;
    activeDrawerAssetId = asset.id;
    activeDrawerPhotoIndex = typeof photoIdx === 'number' ? photoIdx : 0;

    DOM.maintenanceFormAssetId.value = asset.id;
    DOM.maintenanceAssetDisplay.value = `${asset.name} (${asset.tag})`;

    // Multi-Photo Gallery preview, navigation & 1-tap direct download
    renderDrawerPhotoGallery(asset);

    // Invoice preview & 1-tap direct download
    const directDlBtn = document.getElementById('drawer-invoice-direct-download-btn');
    if (asset.attachedInvoice) {
        DOM.drawerInvoiceRow.style.display = 'flex';
        DOM.drawerInvoiceDownloadBtn.onclick = () => openInvoice(asset.attachedInvoice, asset.tag);
        if (directDlBtn) {
            directDlBtn.onclick = () => downloadMediaAttachment(asset.attachedInvoice, `IMS_Voucher_${asset.tag || 'Bill'}`);
        }
    } else {
        DOM.drawerInvoiceRow.style.display = 'none';
    }

    // Notes display
    if (asset.notes) {
        DOM.drawerNotes.textContent = asset.notes;
        DOM.drawerNotesRow.style.display = 'flex';
    } else {
        DOM.drawerNotes.textContent = 'None';
        DOM.drawerNotesRow.style.display = 'none';
    }

    const vendor = state.vendors.find(v => v.id === asset.vendorId);
    if (vendor) {
        DOM.drawerVendorName.textContent = vendor.name;
        DOM.drawerVendorMobile.textContent = vendor.mobile || '-';
    } else {
        DOM.drawerVendorName.textContent = 'Unknown / None';
        DOM.drawerVendorMobile.textContent = '-';
    }

    const assignActions = DOM.drawerAssignmentActions;
    assignActions.innerHTML = '';

    if (state.isAdmin) {
        if (asset.status === 'Retired') {
            DOM.drawerAssignmentDesc.innerHTML = '<span style="color:var(--color-danger);">Retired / Out of service</span>';
            assignActions.innerHTML = `<button class="btn btn-secondary btn-sm" onclick="toggleRetireAsset('${safeId}')">Restore Stock</button>`;
        } else if (asset.status === 'Dispatched') {
            const activeDsp = (state.dispatches || []).find(d => d.id === asset.activeDispatchId) || (state.dispatches || []).find(d => d.status !== 'Returned' && d.items.some(i => i.assetId === asset.id && !i.returned));
            const dspLabel = activeDsp ? `${escapeHtml(activeDsp.eventName)} (${escapeHtml(activeDsp.handler)})` : 'Out from Storage House';
            DOM.drawerAssignmentDesc.innerHTML = `<span style="color:#06b6d4; font-weight:600;">🚚 Dispatched:</span> ${dspLabel}`;
            assignActions.innerHTML = activeDsp
                ? `<button class="btn btn-primary btn-sm" onclick="closeDrawer(); openReturnScanModal('${escapeHtml(activeDsp.id)}')">📥 Check In</button>`
                : `<button class="btn btn-primary btn-sm" onclick="setAssetAvailable('${safeId}'); closeDrawer();">Return to Stock</button>`;
        } else if (asset.status === 'Assigned') {
            DOM.drawerAssignmentDesc.innerHTML = `Assigned to <strong>${escapeHtml(asset.assignedUser)}</strong> (${escapeHtml(asset.department)})`;
            assignActions.innerHTML = `<button class="btn btn-secondary btn-sm" onclick="returnAsset('${safeId}'); closeDrawer();">Return Stock</button>`;
        } else if (asset.status === 'Maintenance') {
            const userSubtext = asset.assignedUser
                ? ` — Assigned to <strong>${escapeHtml(asset.assignedUser)}</strong> (${escapeHtml(asset.department)})`
                : '';
            DOM.drawerAssignmentDesc.innerHTML = `<span style="color:var(--color-warning);">Under repair / Parts Replacement</span>${userSubtext}`;
            assignActions.innerHTML = `<button class="btn btn-primary btn-sm" onclick="setAssetAvailable('${safeId}'); closeDrawer();">Mark Ready</button>`;
        } else {
            if (asset.assignedUser) {
                DOM.drawerAssignmentDesc.innerHTML = `Assigned to <strong>${escapeHtml(asset.assignedUser)}</strong> (${escapeHtml(asset.department)})`;
                assignActions.innerHTML = `<button class="btn btn-secondary btn-sm" onclick="returnAsset('${safeId}'); closeDrawer();">Return Stock</button>`;
            } else {
                DOM.drawerAssignmentDesc.textContent = 'Device is available for assignment';
                assignActions.innerHTML = `<button class="btn btn-primary btn-sm" onclick="closeDrawer(); openAssignModal('${safeId}')">Deploy Workstation</button>`;
            }
        }
        DOM.drawerEditBtn.style.display = 'inline-flex';
        DOM.drawerDeleteBtn.style.display = 'inline-flex';
        DOM.btnDrawerAddMaintenance.style.display = 'inline-flex';
        if (DOM.drawerRetireBtn) {
            DOM.drawerRetireBtn.style.display = 'inline-flex';
            DOM.drawerRetireBtn.textContent = asset.status === 'Retired' ? '♻️ Restore to Stock' : '📦 Mark Retired';
            DOM.drawerRetireBtn.onclick = () => toggleRetireAsset(asset.id);
        }
    } else {
        if (asset.status === 'Retired') {
            DOM.drawerAssignmentDesc.innerHTML = '<span style="color:var(--color-danger);">Retired / Out of service</span>';
        } else if (asset.status === 'Assigned') {
            DOM.drawerAssignmentDesc.innerHTML = `Assigned to <strong>${escapeHtml(asset.assignedUser)}</strong> (${escapeHtml(asset.department)})`;
        } else if (asset.status === 'Maintenance') {
            const userSubtext = asset.assignedUser
                ? ` — Assigned to <strong>${escapeHtml(asset.assignedUser)}</strong> (${escapeHtml(asset.department)})`
                : '';
            DOM.drawerAssignmentDesc.innerHTML = `<span style="color:var(--color-warning);">Under Maintenance Repair</span>${userSubtext}`;
        } else {
            DOM.drawerAssignmentDesc.textContent = asset.assignedUser
                ? `Assigned to ${asset.assignedUser} (${asset.department})`
                : 'Device is available';
        }
        DOM.drawerEditBtn.style.display = 'none';
        DOM.drawerDeleteBtn.style.display = 'none';
        DOM.btnDrawerAddMaintenance.style.display = 'none';
        if (DOM.drawerRetireBtn) DOM.drawerRetireBtn.style.display = 'none';
    }

    // Print Handover & QR Label buttons
    if (DOM.drawerPrintHandoverBtn) {
        DOM.drawerPrintHandoverBtn.onclick = () => printAssetHandover(asset.id);
    }
    if (DOM.drawerPrintQrBtn) {
        DOM.drawerPrintQrBtn.onclick = () => printQRLabels([asset]);
    }

    // Maintenance history list
    const maintList = DOM.drawerMaintenanceList;
    maintList.innerHTML = '';
    const assetUpgrades = state.maintenance.filter(m => m.assetId === asset.id);

    if (assetUpgrades.length === 0) {
        maintList.innerHTML = `<p style="font-size:12.5px; color:var(--text-muted); font-style:italic; padding: 10px 0;">No hardware repairs or upgrades recorded.</p>`;
    } else {
        assetUpgrades.forEach(upg => {
            const vInfo = state.vendors.find(v => v.id === upg.vendorId);
            const vMob = vInfo ? (vInfo.mobile || 'N/A') : 'N/A';
            const safeUpgId = escapeHtml(upg.id);
            const logItem = document.createElement('div');
            logItem.className = 'upgrade-log-item';

            let statusBadgeClass = 'maint-in-progress';
            if (upg.status === 'Awaiting Parts') statusBadgeClass = 'maint-awaiting-parts';
            else if (upg.status === 'Unpaid') statusBadgeClass = 'maint-unpaid';
            else if (upg.status === 'Completed') statusBadgeClass = 'maint-completed';

            let adminToggleHtml = '';
            if (state.isAdmin) {
                if (upg.status !== 'Completed') {
                    const statusButtons = [];
                    if (upg.status !== 'In Progress') {
                        statusButtons.push(`<button class="btn btn-secondary btn-sm" style="padding:2px 6px; font-size:10.5px;" onclick="changeMaintStatus('${safeUpgId}', 'In Progress', event)">In Progress</button>`);
                    }
                    if (upg.status !== 'Awaiting Parts') {
                        statusButtons.push(`<button class="btn btn-secondary btn-sm" style="padding:2px 6px; font-size:10.5px;" onclick="changeMaintStatus('${safeUpgId}', 'Awaiting Parts', event)">Awaiting Parts</button>`);
                    }
                    if (upg.status !== 'Unpaid') {
                        statusButtons.push(`<button class="btn btn-secondary btn-sm" style="padding:2px 6px; font-size:10.5px;" onclick="changeMaintStatus('${safeUpgId}', 'Unpaid', event)">Unpaid</button>`);
                    }
                    statusButtons.push(`<button class="btn btn-primary btn-sm" style="padding:2px 6px; font-size:10.5px;" onclick="changeMaintStatus('${safeUpgId}', 'Completed', event)">Complete</button>`);

                    adminToggleHtml = `
                        <div style="margin-top:6px; display:flex; gap:6px; align-items:center; flex-wrap:wrap; width: 100%;">
                            <span style="font-size:11px; color:var(--text-muted);">Shift status:</span>
                            ${statusButtons.join('')}
                            <button class="btn btn-secondary btn-sm" style="padding:2px 6px; font-size:10.5px; margin-left: auto;" onclick="closeDrawer(); openEditMaintenanceModal('${safeUpgId}', event)">✏️ Edit</button>
                        </div>
                    `;
                } else if (!upg.completedEdits || upg.completedEdits < 1) {
                    adminToggleHtml = `
                        <div style="margin-top:6px; display:flex; gap:6px; align-items:center; width: 100%;">
                            <span style="font-size:11px; color:var(--text-muted); font-style:italic;">Completed (Can be edited 1 time):</span>
                            <button class="btn btn-secondary btn-sm" style="padding:2px 6px; font-size:10.5px; margin-left: auto;" onclick="closeDrawer(); openEditMaintenanceModal('${safeUpgId}', event)">✏️ Edit</button>
                        </div>
                    `;
                }
            }

            const billBtnHtml = upg.attachedInvoice
                ? `<div style="margin-top:6px; display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 8px; font-size:10.5px;" onclick="openMaintenanceInvoice('${safeUpgId}', event)">👁️ View Bill</button>
                        <button type="button" class="btn btn-primary btn-sm" style="padding:3px 8px; font-size:10.5px;" onclick="downloadMaintenanceInvoice('${safeUpgId}', event)">⬇️ Download Bill</button>
                   </div>`
                : '';

            logItem.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <div class="upgrade-log-date">${escapeHtml(upg.date)} — Cost: ${formatTaka(upg.cost)}</div>
                    <span class="status-badge ${statusBadgeClass}" style="padding:2px 6px; font-size:9.5px; font-weight:700;">${escapeHtml(upg.status || 'Completed')}</span>
                </div>
                <div class="upgrade-log-desc"><strong>${escapeHtml(upg.partReplaced)}</strong>: ${escapeHtml(upg.description)}</div>
                <div class="upgrade-log-vendor">
                    <span>Vendor: ${escapeHtml(upg.vendorName || 'Unknown')}</span>
                    <span style="font-family:monospace; color:var(--color-primary);">${escapeHtml(vMob)}</span>
                </div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:4px; border-top:1px dashed rgba(255,255,255,0.05); padding-top:4px;">
                    Reason: ${escapeHtml(upg.reason)}
                </div>
                ${billBtnHtml}
                ${adminToggleHtml}
            `;
            maintList.appendChild(logItem);
        });
    }

    renderAssignmentTimeline(asset);

    DOM.drawerEditBtn.onclick = () => {
        closeDrawer();
        openAssetModal(asset.id);
    };
    DOM.drawerDeleteBtn.onclick = () => {
        closeDrawer();
        deleteAsset(asset.id);
    };

    DOM.assetDrawerBackdrop.classList.add('active');
    DOM.assetDrawer.classList.add('active');
}

function closeDrawer() {
    DOM.assetDrawerBackdrop.classList.remove('active');
    DOM.assetDrawer.classList.remove('active');
}

// ================= PRINTABLE HANDOVER / GATE PASS =================
window.printAssetHandover = function(assetId) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    const vendor = state.vendors.find(v => v.id === asset.vendorId);
    const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const logoSrc = getActiveLogoSrc(true);

    const printHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>IMS Asset Handover - ${escapeHtml(asset.tag)}</title>
<style>
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #111827; padding: 32px 40px; max-width: 820px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #ec2028; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { display: flex; align-items: center; gap: 14px; }
    .brand img { height: 50px; width: auto; object-fit: contain; }
    .brand h1 { margin: 0; font-size: 20px; color: #111827; }
    .brand p { margin: 2px 0 0; font-size: 12px; color: #4b5563; text-transform: uppercase; letter-spacing: 0.6px; }
    .doc-meta { text-align: right; font-size: 12.5px; color: #374151; }
    .doc-meta strong { color: #ec2028; font-size: 14px; display: block; margin-bottom: 4px; }
    .section-title { font-size: 13px; text-transform: uppercase; letter-spacing: 0.8px; color: #ec2028; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin: 22px 0 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    td { padding: 9px 12px; border: 1px solid #d1d5db; vertical-align: top; }
    td.label { width: 26%; background: #f9fafb; font-weight: 600; color: #374151; }
    .terms { margin-top: 22px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px 16px; font-size: 12px; color: #374151; line-height: 1.55; }
    .sig-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 28px; margin-top: 56px; text-align: center; }
    .sig-box { border-top: 1px solid #374151; padding-top: 8px; font-size: 12.5px; }
    .sig-box small { display: block; color: #6b7280; font-size: 11px; margin-top: 2px; }
    @media print { body { padding: 16px; } .no-print { display: none; } }
</style>
</head>
<body>
    <div class="header">
        <div class="brand">
            <img src="${logoSrc}" alt="IMS Logo" onerror="this.style.display='none'">
            <div>
                <h1>Integrated Marketing Services Ltd.</h1>
                <p>IT Asset Handover &amp; Equipment Gate Pass</p>
            </div>
        </div>
        <div class="doc-meta">
            <strong>TAG: ${escapeHtml(asset.tag)}</strong>
            Date: ${todayStr}<br>
            Status: ${escapeHtml(asset.status)}
        </div>
    </div>

    <div class="section-title">1. Equipment / Asset Information</div>
    <table>
        <tr><td class="label">Asset Name</td><td>${escapeHtml(asset.name)}</td><td class="label">Category</td><td>${escapeHtml(asset.category)}</td></tr>
        <tr><td class="label">Brand &amp; Model</td><td>${escapeHtml(asset.brand || '-')} ${escapeHtml(asset.model || '')}</td><td class="label">Serial Number</td><td>${escapeHtml(asset.serial || 'N/A')}</td></tr>
        <tr><td class="label">Specifications</td><td colspan="3">${escapeHtml(asset.specs || 'N/A')}</td></tr>
        <tr><td class="label">Valuation Cost</td><td>${formatTaka(asset.price || 0)}</td><td class="label">Supplier / Vendor</td><td>${escapeHtml(vendor ? vendor.name : 'N/A')}</td></tr>
        <tr><td class="label">Purchase Date</td><td>${escapeHtml(asset.purchaseDate || 'N/A')}</td><td class="label">Warranty Expiry</td><td>${escapeHtml(asset.warrantyExpiry || 'N/A')}</td></tr>
        ${asset.notes ? `<tr><td class="label">Remarks / Condition</td><td colspan="3">${escapeHtml(asset.notes)}</td></tr>` : ''}
    </table>

    <div class="section-title">2. Custodian / Assignment Details</div>
    <table>
        <tr><td class="label">Assigned Employee</td><td><strong>${escapeHtml(asset.assignedUser || 'Unassigned / Event Pool')}</strong></td><td class="label">Department</td><td>${escapeHtml(asset.department || 'N/A')}</td></tr>
    </table>

    <div class="terms">
        <strong>Custodian Acknowledgement:</strong> I confirm receipt of the above company IT asset in good working condition. I agree to take reasonable care of the equipment, use it strictly for Integrated Marketing Services Ltd. duties/events, report any damage or malfunction promptly to IT, and return the asset upon request or separation.
    </div>

    <div class="sig-grid">
        <div class="sig-box">
            <strong>${escapeHtml(asset.assignedUser || 'Employee / Custodian')}</strong>
            <small>Received By (Signature &amp; Date)</small>
        </div>
        <div class="sig-box">
            <strong>IT Department</strong>
            <small>Issued / Verified By</small>
        </div>
        <div class="sig-box">
            <strong>Operations / HR</strong>
            <small>Authorized Approval</small>
        </div>
    </div>

    <div class="no-print" style="margin-top:32px; text-align:center;">
        <button onclick="window.print()" style="padding:10px 22px; background:#ec2028; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; font-size:14px;">🖨️ Print / Save as PDF</button>
    </div>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=750');
    if (win) {
        win.document.open();
        win.document.write(printHtml);
        win.document.close();
        win.focus();
    } else {
        alert('Popup blocked! Please allow popups for this site to print the Handover / Gate Pass.');
    }
};

// ================= ASSET STATUS & LIFECYCLE ACTIONS =================
window.returnAsset = function(assetId) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    const oldUser = asset.assignedUser;
    const oldDept = asset.department;

    asset.status = 'Available';
    asset.assignedUser = '';
    asset.department = '';

    saveState();
    logTransaction('Return', asset.tag, asset.name, `Device returned to base stock. Formerly used by ${oldUser} (${oldDept}).`);
    renderAll();
};

window.setAssetAvailable = function(assetId) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    asset.status = asset.assignedUser ? 'Assigned' : 'Available';
    saveState();
    logTransaction('Status Change', asset.tag, asset.name, `Device marked ${asset.status} (released from Maintenance repair).`);
    renderAll();
};

window.toggleRetireAsset = function(assetId) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    if (asset.status === 'Retired') {
        asset.status = asset.assignedUser ? 'Assigned' : 'Available';
        saveState();
        logTransaction('Status Change', asset.tag, asset.name, `Asset restored from Retired to [${asset.status}].`);
    } else {
        if (!confirm(`Mark "${asset.name}" (${asset.tag}) as Retired / Out of Service? Its history will be preserved.`)) return;
        const prevUser = asset.assignedUser ? ` (formerly assigned to ${asset.assignedUser})` : '';
        asset.status = 'Retired';
        asset.assignedUser = '';
        asset.department = '';
        saveState();
        logTransaction('Status Change', asset.tag, asset.name, `Asset marked as Retired / Out of Service${prevUser}.`);
    }
    renderAll();
    openDrawer(asset.id);
};

function deleteAsset(assetId) {
    const index = state.assets.findIndex(a => a.id === assetId);
    if (index === -1) return;

    const asset = state.assets[index];
    const linkedLogsCount = state.maintenance.filter(m => m.assetId === asset.id).length;
    const extraMsg = linkedLogsCount > 0 ? `\n\nThis will also remove ${linkedLogsCount} linked maintenance record(s).` : '';

    if (confirm(`Are you absolutely sure you want to permanently delete ${asset.name} (${asset.tag})?${extraMsg}\n\nTip: Use "Mark Retired" instead if you want to keep its history.`)) {
        state.assets.splice(index, 1);
        if (linkedLogsCount > 0) {
            state.maintenance = state.maintenance.filter(m => m.assetId !== asset.id);
        }
        saveState();
        logTransaction('Status Change', asset.tag, asset.name, `Asset permanently deleted from IMS records.`);
        renderAll();
    }
}

// ================= VENDORS RENDERER =================
function renderVendors() {
    const grid = DOM.vendorsGridContainer;
    const query = DOM.vendorsSearch.value.trim().toLowerCase();
    grid.innerHTML = '';

    const filtered = state.vendors.filter(v => {
        if (!query) return true;
        return (
            (v.name || '').toLowerCase().includes(query) ||
            (v.contactPerson || '').toLowerCase().includes(query) ||
            (v.mobile || '').toLowerCase().includes(query) ||
            (v.address || '').toLowerCase().includes(query)
        );
    });

    if (filtered.length === 0) {
        DOM.vendorsEmptyState.style.display = 'flex';
        return;
    } else {
        DOM.vendorsEmptyState.style.display = 'none';
    }

    filtered.forEach(vendor => {
        const card = document.createElement('div');
        card.className = 'card-vendor';
        const safeVId = escapeHtml(vendor.id);
        const countSupplied = state.assets.filter(a => a.vendorId === vendor.id).length;

        // Fix duplicate "(Sales Manager)" label
        const contactDisplay = (vendor.contactPerson || '').includes('(')
            ? vendor.contactPerson
            : `${vendor.contactPerson || 'N/A'} (Sales Manager)`;

        let actionsHtml = '';
        if (state.isAdmin) {
            actionsHtml = `
                <div style="display:flex; gap:6px;">
                    <button class="btn btn-secondary btn-sm" style="padding:4px 8px;" onclick="openVendorModal('${safeVId}')" title="Edit supplier profile">✏️</button>
                    <button class="btn btn-danger btn-sm" style="padding:4px 8px;" onclick="deleteVendor('${safeVId}')" title="Delete supplier">🗑️</button>
                </div>
            `;
        }

        card.innerHTML = `
            <div class="vendor-title">
                <div>
                    <h3 class="vendor-name">${escapeHtml(vendor.name)}</h3>
                    <span style="font-size:11px; background:rgba(168, 85, 247, 0.15); border:1px solid rgba(168, 85, 247, 0.3); color:var(--color-secondary); padding: 2px 6px; border-radius:var(--radius-full); font-weight:600; text-transform:uppercase; margin-top: 6px; display:inline-block;">
                        ${countSupplied} assets supplied
                    </span>
                </div>
                ${actionsHtml}
            </div>
            <div class="vendor-contact-details">
                <div class="vendor-detail-row">
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>
                    <span>${escapeHtml(contactDisplay)}</span>
                </div>
                <div class="vendor-detail-row">
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 5a2 2 0 012-2h3.28a1 1 0 01.94.725l.548 2.2a1 1 0 01-.321.988l-1.305.98a10.582 10.582 0 004.872 4.872l.98-1.305a1 1 0 01.988-.321l2.2.548a1 1 0 01.725.94V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
                    <a href="tel:${escapeHtml(vendor.mobile)}" style="font-family:monospace; font-weight:600; color:var(--color-primary); text-decoration:none;" title="Click to call vendor">${escapeHtml(vendor.mobile || 'N/A')}</a>
                </div>
                <div class="vendor-detail-row">
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>
                    <span>${escapeHtml(vendor.email || 'N/A')}</span>
                </div>
                <div class="vendor-detail-row">
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                    <span style="font-size:12.5px;">${escapeHtml(vendor.address || 'N/A')}</span>
                </div>
            </div>
            ${vendor.notes ? `<div class="vendor-notes">${escapeHtml(vendor.notes)}</div>` : ''}
        `;
        grid.appendChild(card);
    });
}

window.deleteVendor = function(vendorId) {
    const linked = state.assets.some(a => a.vendorId === vendorId);
    if (linked) {
        alert('Cannot delete vendor. This vendor is currently linked to physical assets in your inventory. Re-assign those assets to another supplier first.');
        return;
    }
    if (confirm('Are you sure you want to remove this vendor from IMS records?')) {
        const idx = state.vendors.findIndex(v => v.id === vendorId);
        if (idx !== -1) {
            state.vendors.splice(idx, 1);
            saveState();
            renderAll();
        }
    }
};

// ================= LOGS RENDERING (WITH PAGINATION) =================
function renderLogs() {
    if (!state.isAdmin) return;

    const tableBody = DOM.logsTableBody;
    const query = DOM.logsSearch.value.trim().toLowerCase();
    const typeFilter = DOM.filterLogType.value;
    tableBody.innerHTML = '';

    const filtered = state.transactions.filter(log => {
        if (typeFilter !== 'all' && log.type !== typeFilter) return false;
        if (query) {
            return (
                (log.assetName || '').toLowerCase().includes(query) ||
                (log.assetTag || '').toLowerCase().includes(query) ||
                (log.type || '').toLowerCase().includes(query) ||
                (log.details || '').toLowerCase().includes(query)
            );
        }
        return true;
    });

    if (filtered.length === 0) {
        DOM.logsEmptyState.style.display = 'flex';
        if (DOM.logsPagination) DOM.logsPagination.style.display = 'none';
        return;
    } else {
        DOM.logsEmptyState.style.display = 'none';
    }

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / logsPagination.pageSize);
    if (logsPagination.currentPage > totalPages) logsPagination.currentPage = totalPages;
    if (logsPagination.currentPage < 1) logsPagination.currentPage = 1;

    const startIdx = (logsPagination.currentPage - 1) * logsPagination.pageSize;
    const endIdx = Math.min(startIdx + logsPagination.pageSize, totalItems);
    const pageLogs = filtered.slice(startIdx, endIdx);

    pageLogs.forEach(log => {
        const tr = document.createElement('tr');
        let actionClass = 'status-badge ';
        if (log.type === 'Purchase') actionClass += 'status-available';
        else if (log.type === 'Assignment') actionClass += 'status-assigned';
        else if (log.type === 'Return') actionClass += 'status-available';
        else if (log.type === 'Maintenance') actionClass += 'status-maintenance';
        else actionClass += 'status-retired';

        const date = new Date(log.timestamp).toLocaleString();
        tr.innerHTML = `
            <td style="color:var(--text-muted); font-size:12.5px; font-family:monospace;">${escapeHtml(date)}</td>
            <td><span class="${actionClass}">${escapeHtml(log.type)}</span></td>
            <td><span class="asset-tag-pill">${escapeHtml(log.assetTag)}</span></td>
            <td style="font-weight:600;">${escapeHtml(log.assetName)}</td>
            <td style="font-size:13px; color:var(--text-secondary); max-width:320px;">${escapeHtml(log.details)}</td>
            <td style="font-size:12px; color:var(--text-muted); font-weight:500;">${escapeHtml(log.operator)}</td>
        `;
        tableBody.appendChild(tr);
    });

    if (DOM.logsPagination) {
        if (totalItems > logsPagination.pageSize) {
            DOM.logsPagination.style.display = 'flex';
            DOM.logsPaginationInfo.textContent = `Showing ${startIdx + 1}-${endIdx} of ${totalItems} logs (Page ${logsPagination.currentPage}/${totalPages})`;
            DOM.btnLogsPrev.disabled = (logsPagination.currentPage === 1);
            DOM.btnLogsNext.disabled = (logsPagination.currentPage === totalPages);
        } else {
            DOM.logsPagination.style.display = 'none';
        }
    }
}

function clearLogs() {
    if (confirm('Are you sure you want to empty the activity trail logs?')) {
        state.transactions = [];
        saveState();
        renderLogs();
    }
}

// ================= MODAL OPEN/CLOSE UTILITIES =================
window.openModal = function(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.add('active');
};

window.closeModal = function(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.remove('active');
};

function switchModalTab(tabId) {
    document.querySelectorAll('.modal-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-modal-tab') === tabId);
    });
    document.querySelectorAll('.modal-tab-content').forEach(content => {
        content.classList.toggle('active', content.id === tabId);
    });
}

function openAssetModal(assetId = null) {
    DOM.assetForm.reset();
    populateVendorDropdowns();
    switchModalTab('modal-tab-info');

    tempAttachedPhotos = [];
    tempAttachedInvoice = '';
    DOM.photoFileStatus.textContent = 'None';
    DOM.photoFileStatus.style.color = 'var(--text-muted)';
    DOM.invoiceFileStatus.textContent = 'None';
    DOM.invoiceFileStatus.style.color = 'var(--text-muted)';
    if (DOM.btnRemovePhoto) DOM.btnRemovePhoto.style.display = 'none';
    if (DOM.btnRemoveInvoice) DOM.btnRemoveInvoice.style.display = 'none';
    renderFormPhotoGallery();
    showFormUploadPreview('invoice', '');

    if (assetId) {
        const asset = state.assets.find(a => a.id === assetId);
        if (!asset) return;

        DOM.assetFormId.value = asset.id;
        DOM.assetModalTitle.textContent = 'Edit Asset Details';
        DOM.assetNameInput.value = asset.name;
        DOM.assetTagInput.value = asset.tag;

        // Detect existing prefix for the prefix selector
        if (DOM.assetTagPrefix && asset.tag) {
            const pMatch = asset.tag.match(/^([A-Z]+)-/i);
            if (pMatch) {
                const pVal = pMatch[1].toUpperCase();
                if ([...DOM.assetTagPrefix.options].some(o => o.value === pVal)) {
                    DOM.assetTagPrefix.value = pVal;
                }
            }
        }
        if (DOM.assetTagHint) DOM.assetTagHint.textContent = 'Editing existing asset tag';

        DOM.assetCategoryInput.value = asset.category;
        DOM.assetBrandInput.value = asset.brand || '';
        DOM.assetModelInput.value = asset.model || '';
        DOM.assetSerialInput.value = asset.serial || '';
        DOM.assetSpecsInput.value = asset.specs || '';
        DOM.assetPriceInput.value = asset.price || 0;
        DOM.assetVendorSelect.value = asset.vendorId || '';
        DOM.assetPurchaseDateInput.value = asset.purchaseDate || '';
        DOM.assetWarrantyInput.value = asset.warrantyExpiry || '';
        DOM.assetNotesInput.value = asset.notes || '';

        tempAttachedPhotos = getAssetPhotos(asset);
        renderFormPhotoGallery();
        if (asset.attachedInvoice) {
            tempAttachedInvoice = asset.attachedInvoice;
            DOM.invoiceFileStatus.textContent = 'Has Invoice ✓';
            DOM.invoiceFileStatus.style.color = 'var(--color-success)';
            if (DOM.btnRemoveInvoice) DOM.btnRemoveInvoice.style.display = 'inline-flex';
            showFormUploadPreview('invoice', asset.attachedInvoice);
        }
    } else {
        DOM.assetFormId.value = '';
        DOM.assetModalTitle.textContent = 'Register New IMS Asset';
        DOM.assetPurchaseDateInput.value = new Date().toISOString().split('T')[0];
        DOM.assetNotesInput.value = '';
        if (DOM.assetTagPrefix) DOM.assetTagPrefix.value = 'IMS';
        // Auto-generate next sequential Asset Tag immediately!
        applyAutoGeneratedTag();
    }

    openModal('asset-modal');
}

window.openAssignModal = function(assetId) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    DOM.assignForm.reset();
    DOM.assignFormAssetId.value = asset.id;
    DOM.assignAssetName.textContent = `${asset.name} (${asset.tag})`;
    openModal('assign-modal');
};

function openMaintenanceModal(assetId) {
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    DOM.maintenanceForm.reset();
    populateVendorDropdowns();

    tempMaintInvoice = '';
    if (DOM.maintInvoiceStatus) {
        DOM.maintInvoiceStatus.textContent = 'None';
        DOM.maintInvoiceStatus.style.color = 'var(--text-muted)';
    }
    if (DOM.btnRemoveMaintInvoice) DOM.btnRemoveMaintInvoice.style.display = 'none';

    DOM.maintenanceFormAssetId.value = asset.id;
    DOM.maintenanceFormLogId.value = '';
    DOM.maintenanceModalTitle.textContent = 'Log Hardware Upgrade / Replacement';
    DOM.maintenanceAssetDisplay.value = `${asset.name} (${asset.tag})`;
    DOM.maintVendorSelect.value = asset.vendorId || '';
    DOM.maintDateInput.value = new Date().toISOString().split('T')[0];

    openModal('maintenance-modal');
}

window.openEditMaintenanceModal = function(logId, event) {
    if (event) event.stopPropagation();
    const log = state.maintenance.find(m => m.id === logId);
    if (!log) return;

    if (log.status === 'Completed' && log.completedEdits >= 1) {
        alert('This completed record has already been edited once and cannot be modified again.');
        return;
    }

    const asset = state.assets.find(a => a.id === log.assetId);
    if (!asset) return;

    DOM.maintenanceForm.reset();
    populateVendorDropdowns();

    DOM.maintenanceFormAssetId.value = log.assetId;
    DOM.maintenanceFormLogId.value = log.id;
    DOM.maintenanceModalTitle.textContent = 'Edit Hardware Upgrade / Replacement';
    DOM.maintenanceAssetDisplay.value = `${asset.name} (${asset.tag})`;
    DOM.maintPartInput.value = log.partReplaced;
    DOM.maintCostInput.value = log.cost;
    DOM.maintVendorSelect.value = log.vendorId || '';
    DOM.maintDateInput.value = log.date;
    DOM.maintStatusSelect.value = log.status;
    DOM.maintDescInput.value = log.description;
    DOM.maintReasonInput.value = log.reason;

    if (log.attachedInvoice) {
        tempMaintInvoice = log.attachedInvoice;
        if (DOM.maintInvoiceStatus) {
            DOM.maintInvoiceStatus.textContent = 'Has Bill ✓';
            DOM.maintInvoiceStatus.style.color = 'var(--color-success)';
        }
        if (DOM.btnRemoveMaintInvoice) DOM.btnRemoveMaintInvoice.style.display = 'inline-flex';
    } else {
        tempMaintInvoice = '';
        if (DOM.maintInvoiceStatus) {
            DOM.maintInvoiceStatus.textContent = 'None';
            DOM.maintInvoiceStatus.style.color = 'var(--text-muted)';
        }
        if (DOM.btnRemoveMaintInvoice) DOM.btnRemoveMaintInvoice.style.display = 'none';
    }

    openModal('maintenance-modal');
};

window.openMaintenanceInvoice = function(logId, event) {
    if (event) event.stopPropagation();
    const log = state.maintenance.find(m => m.id === logId);
    if (log && log.attachedInvoice) {
        openInvoice(log.attachedInvoice, `${log.assetTag || 'REPAIR'}_${log.partReplaced || 'bill'}`);
    }
};

window.downloadMaintenanceInvoice = function(logId, event) {
    if (event) event.stopPropagation();
    const log = state.maintenance.find(m => m.id === logId);
    if (log && log.attachedInvoice) {
        downloadMediaAttachment(log.attachedInvoice, `IMS_Repair_Bill_${log.assetTag || 'REPAIR'}_${log.partReplaced || 'bill'}`);
    }
};

window.openVendorModal = function(vendorId = null) {
    DOM.vendorForm.reset();
    if (vendorId) {
        const vendor = state.vendors.find(v => v.id === vendorId);
        if (!vendor) return;

        DOM.vendorFormId.value = vendor.id;
        DOM.vendorModalTitle.textContent = 'Edit Supplier Details';
        DOM.vendorNameInput.value = vendor.name;
        DOM.vendorContactInput.value = vendor.contactPerson;
        DOM.vendorMobileInput.value = vendor.mobile;
        DOM.vendorEmailInput.value = vendor.email;
        DOM.vendorAddressInput.value = vendor.address || '';
        DOM.vendorNotesInput.value = vendor.notes || '';
    } else {
        DOM.vendorFormId.value = '';
        DOM.vendorModalTitle.textContent = 'Register New Supplier Contact';
    }
    openModal('vendor-modal');
};

// ================= FORM SUBMISSION HANDLERS =================
function handleAssetSubmit(e) {
    e.preventDefault();

    const id = DOM.assetFormId.value;
    const tag = DOM.assetTagInput.value.trim().toUpperCase();
    const name = DOM.assetNameInput.value.trim();
    const category = DOM.assetCategoryInput.value;
    const brand = DOM.assetBrandInput.value.trim();
    const model = DOM.assetModelInput.value.trim();
    const serial = DOM.assetSerialInput.value.trim();
    const specs = DOM.assetSpecsInput.value.trim();
    const price = parseFloat(DOM.assetPriceInput.value) || 0;
    const vendorId = DOM.assetVendorSelect.value;
    const purchaseDate = DOM.assetPurchaseDateInput.value;
    const warrantyExpiry = DOM.assetWarrantyInput.value;
    const notes = DOM.assetNotesInput.value.trim();

    const duplicateTag = state.assets.some(a => (a.tag || '').toUpperCase() === tag && a.id !== id);
    if (duplicateTag) {
        alert(`Duplicate Asset Tag: An asset with the tag "${tag}" is already registered. Click "🔄 Auto" to generate the next available tag.`);
        return;
    }

    if (id) {
        const asset = state.assets.find(a => a.id === id);
        if (!asset) return;

        const oldName = asset.name;
        const oldTag = asset.tag;

        asset.name = name;
        asset.tag = tag;
        asset.category = category;
        asset.brand = brand;
        asset.model = model;
        asset.serial = serial;
        asset.specs = specs;
        asset.price = price;
        asset.vendorId = vendorId;
        asset.purchaseDate = purchaseDate;
        asset.warrantyExpiry = warrantyExpiry;
        asset.notes = notes;
        setAssetPhotos(asset, tempAttachedPhotos);
        asset.attachedInvoice = tempAttachedInvoice;

        // Cascade tag & name updates to all linked maintenance logs
        state.maintenance.forEach(m => {
            if (m.assetId === asset.id) {
                m.assetName = name;
                m.assetTag = tag;
            }
        });

        logTransaction('Status Change', tag, name, `Asset properties modified by administrator. Formerly ${oldName} (${oldTag}).`);
    } else {
        const newAsset = {
            id: 'a-' + Date.now() + Math.floor(Math.random() * 100),
            name,
            tag,
            category,
            brand,
            model,
            serial,
            specs,
            price,
            status: 'Available',
            assignedUser: '',
            department: '',
            vendorId,
            purchaseDate,
            warrantyExpiry,
            notes,
            attachedPhoto: tempAttachedPhotos[0] || '',
            attachedPhotos: tempAttachedPhotos.slice(0, MAX_ASSET_PHOTOS),
            attachedInvoice: tempAttachedInvoice
        };
        state.assets.push(newAsset);
        logTransaction('Purchase', tag, name, `New system hardware registered.`);
    }

    saveState();
    closeModal('asset-modal');
    renderAll();
    if (id && DOM.assetDrawer && DOM.assetDrawer.classList.contains('active')) {
        openDrawer(id);
    }
}

function handleAssignSubmit(e) {
    e.preventDefault();
    const assetId = DOM.assignFormAssetId.value;
    const username = DOM.assignUserInput.value.trim();
    const dept = DOM.assignDeptSelect.value;

    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    asset.status = 'Assigned';
    asset.assignedUser = username;
    asset.department = dept;

    const empExists = state.employees.some(emp => emp.name.toLowerCase() === username.toLowerCase());
    if (!empExists && username) {
        state.employees.push({ name: username, department: dept });
    }

    saveState();
    logTransaction('Assignment', asset.tag, asset.name, `Device successfully assigned to employee ${username} in the ${dept} department.`);
    closeModal('assign-modal');
    renderAll();
}

function handleMaintenanceSubmit(e) {
    e.preventDefault();

    const assetId = DOM.maintenanceFormAssetId.value;
    const logId = DOM.maintenanceFormLogId.value;
    const part = DOM.maintPartInput.value.trim();
    const cost = parseFloat(DOM.maintCostInput.value) || 0;
    const vendorId = DOM.maintVendorSelect.value;
    const date = DOM.maintDateInput.value;
    const status = DOM.maintStatusSelect.value;
    const desc = DOM.maintDescInput.value.trim();
    const reason = DOM.maintReasonInput.value.trim();

    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    const vendor = state.vendors.find(v => v.id === vendorId);
    const vendorName = vendor ? vendor.name : 'Unknown Vendor';

    if (logId) {
        const log = state.maintenance.find(m => m.id === logId);
        if (!log) return;

        if (log.status === 'Completed') {
            if (log.completedEdits >= 1) {
                alert('This completed record has already been edited once and cannot be modified again.');
                return;
            }
            log.completedEdits = (log.completedEdits || 0) + 1;
        }

        const oldPart = log.partReplaced;
        const oldStatus = log.status;

        log.partReplaced = part;
        log.cost = cost;
        log.vendorId = vendorId;
        log.vendorName = vendorName;
        log.date = date;
        log.status = status;
        log.description = desc;
        log.reason = reason;
        log.attachedInvoice = tempMaintInvoice;

        if (status === 'Completed') {
            const activeLogs = state.maintenance.filter(m => m.assetId === asset.id && m.status !== 'Completed');
            if (activeLogs.length === 0) {
                asset.status = asset.assignedUser ? 'Assigned' : 'Available';
            }
        } else {
            asset.status = 'Maintenance';
        }

        logTransaction('Maintenance', asset.tag, asset.name, `Modified hardware upgrade: "${part}" (formerly "${oldPart}"), status [${status}] (formerly [${oldStatus}]) supplied by ${vendorName}.`);
    } else {
        const maintenanceLog = {
            id: 'm-' + Date.now(),
            assetId,
            assetName: asset.name,
            assetTag: asset.tag,
            date,
            partReplaced: part,
            description: desc,
            cost,
            vendorId,
            vendorName,
            status,
            reason,
            attachedInvoice: tempMaintInvoice,
            completedEdits: 0
        };

        state.maintenance.push(maintenanceLog);

        if (status === 'Completed') {
            const activeLogs = state.maintenance.filter(m => m.assetId === asset.id && m.status !== 'Completed');
            if (activeLogs.length === 0) {
                asset.status = asset.assignedUser ? 'Assigned' : 'Available';
            }
        } else {
            asset.status = 'Maintenance';
        }

        logTransaction('Maintenance', asset.tag, asset.name, `Logged hardware upgrade: "${part}" status [${status}] supplied by ${vendorName}. Reason: ${reason}.`);
    }

    saveState();
    closeModal('maintenance-modal');
    dashboardMaintPagination.currentPage = 1;
    renderAll();
}

function handleVendorSubmit(e) {
    e.preventDefault();

    const id = DOM.vendorFormId.value;
    const name = DOM.vendorNameInput.value.trim();
    const contact = DOM.vendorContactInput.value.trim();
    const mobile = DOM.vendorMobileInput.value.trim();
    const email = DOM.vendorEmailInput.value.trim();
    const address = DOM.vendorAddressInput.value.trim();
    const notes = DOM.vendorNotesInput.value.trim();

    if (id) {
        const vendor = state.vendors.find(v => v.id === id);
        if (!vendor) return;
        vendor.name = name;
        vendor.contactPerson = contact;
        vendor.mobile = mobile;
        vendor.email = email;
        vendor.address = address;
        vendor.notes = notes;
    } else {
        state.vendors.push({
            id: 'v-' + Date.now(),
            name,
            contactPerson: contact,
            mobile,
            email,
            address,
            notes
        });
    }

    saveState();
    closeModal('vendor-modal');
    renderAll();
}

// ================= ROBUST RFC-4180 CSV & BLOB DOWNLOAD ENGINE =================
function downloadFileBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Proper RFC-4180 CSV parser supporting multiline quoted fields & escaped quotes
function parseFullCSV(content) {
    const cleanContent = content.replace(/^\uFEFF/, '');
    const rows = [];
    let currentRow = [];
    let currentField = '';
    let insideQuotes = false;

    for (let i = 0; i < cleanContent.length; i++) {
        const char = cleanContent[i];
        const nextChar = cleanContent[i + 1];

        if (char === '"') {
            if (insideQuotes && nextChar === '"') {
                currentField += '"';
                i++;
            } else {
                insideQuotes = !insideQuotes;
            }
        } else if (char === ',' && !insideQuotes) {
            currentRow.push(currentField.trim());
            currentField = '';
        } else if ((char === '\r' || char === '\n') && !insideQuotes) {
            if (char === '\r' && nextChar === '\n') i++;
            currentRow.push(currentField.trim());
            currentField = '';
            if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
                rows.push(currentRow);
            }
            currentRow = [];
        } else {
            currentField += char;
        }
    }

    if (currentField || currentRow.length > 0) {
        currentRow.push(currentField.trim());
        if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
            rows.push(currentRow);
        }
    }
    return rows;
}

function csvCell(val) {
    const s = val === null || val === undefined ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
}

function exportInventoryToCSV() {
    if (state.assets.length === 0) {
        alert('The inventory list is empty. Add assets before exporting.');
        return;
    }
    const headers = ['Asset Tag', 'Asset Name', 'Category', 'Brand', 'Model', 'Serial Number', 'Specs', 'Valuation Cost', 'Status', 'Assigned User', 'Department', 'Purchase Date', 'Warranty Expiry', 'Notes'];
    const csvRows = [headers.join(',')];

    state.assets.forEach(asset => {
        csvRows.push([
            csvCell(asset.tag),
            csvCell(asset.name),
            csvCell(asset.category),
            csvCell(asset.brand || ''),
            csvCell(asset.model || ''),
            csvCell(asset.serial || ''),
            csvCell(asset.specs || ''),
            asset.price || 0,
            csvCell(asset.status),
            csvCell(asset.assignedUser || ''),
            csvCell(asset.department || ''),
            csvCell(asset.purchaseDate || ''),
            csvCell(asset.warrantyExpiry || ''),
            csvCell(asset.notes || '')
        ].join(','));
    });

    downloadFileBlob('\uFEFF' + csvRows.join('\n'), `ims_asset_inventory_${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
}

function importInventoryFromCSV(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const rows = parseFullCSV(evt.target.result);
            if (rows.length <= 1) throw new Error('File empty or invalid.');

            const headerRow = rows[0];
            if (!headerRow.includes('Asset Tag') || !headerRow.includes('Asset Name')) {
                alert("Invalid CSV format. Your CSV file must contain 'Asset Tag' and 'Asset Name' headers.");
                return;
            }

            let addedCount = 0;
            let skippedCount = 0;
            const defaultVendorId = state.vendors.length > 0 ? state.vendors[0].id : 'v-default';

            for (let i = 1; i < rows.length; i++) {
                const cols = rows[i];
                if (cols.length < 2) continue;

                const getVal = (headerName, fallback = '') => {
                    const idx = headerRow.indexOf(headerName);
                    return idx !== -1 && cols[idx] !== undefined ? cols[idx] : fallback;
                };

                const tag = getVal('Asset Tag').toUpperCase();
                const name = getVal('Asset Name');
                if (!tag || !name || state.assets.some(a => (a.tag || '').toUpperCase() === tag)) {
                    skippedCount++;
                    continue;
                }

                const category = getVal('Category', 'Computer');
                const department = getVal('Department', '');
                if (category && !state.categories.includes(category)) state.categories.push(category);
                if (department && !state.departments.includes(department)) state.departments.push(department);

                state.assets.push({
                    id: 'a-' + Date.now() + '-' + i,
                    name,
                    tag,
                    category,
                    brand: getVal('Brand', 'Generic'),
                    model: getVal('Model', ''),
                    serial: getVal('Serial Number', ''),
                    specs: getVal('Specs', ''),
                    price: parseFloat(getVal('Valuation Cost', '0')) || 0,
                    status: getVal('Status', 'Available'),
                    assignedUser: getVal('Assigned User', ''),
                    department,
                    vendorId: defaultVendorId,
                    purchaseDate: getVal('Purchase Date', new Date().toISOString().split('T')[0]),
                    warrantyExpiry: getVal('Warranty Expiry', ''),
                    notes: getVal('Notes', ''),
                    attachedPhoto: '',
                    attachedInvoice: ''
                });
                addedCount++;
            }

            saveState();
            renderAll();
            alert(`CSV Import Finished! Added ${addedCount} new assets. (Skipped ${skippedCount} duplicates/invalid rows)`);
            logTransaction('Status Change', 'CSV-IMP', 'System Bulk Import', `Bulk registered ${addedCount} assets via CSV import file.`);
        } catch (err) {
            console.error(err);
            alert('Error parsing CSV file. Please make sure the structure is correct.');
        }
    };
    reader.readAsText(file);
    DOM.importCsvFile.value = '';
}

function exportVendorsToCSV() {
    if (state.vendors.length === 0) {
        alert('The vendors list is empty. Register vendors before exporting.');
        return;
    }
    const headers = ['Company Name', 'Contact Person', 'Mobile Number', 'Email Address', 'Office Address', 'Services & Notes'];
    const csvRows = [headers.join(',')];

    state.vendors.forEach(vendor => {
        csvRows.push([
            csvCell(vendor.name),
            csvCell(vendor.contactPerson || ''),
            csvCell(vendor.mobile || ''),
            csvCell(vendor.email || ''),
            csvCell(vendor.address || ''),
            csvCell(vendor.notes || '')
        ].join(','));
    });

    downloadFileBlob('\uFEFF' + csvRows.join('\n'), `ims_vendors_list_${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
}

function importVendorsFromCSV(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const rows = parseFullCSV(evt.target.result);
            if (rows.length <= 1) throw new Error('File empty or invalid.');

            const headerRow = rows[0];
            if (!headerRow.includes('Company Name') || !headerRow.includes('Mobile Number')) {
                alert("Invalid CSV format. Your CSV file must contain 'Company Name' and 'Mobile Number' headers.");
                return;
            }

            let addedCount = 0;
            let skippedCount = 0;

            for (let i = 1; i < rows.length; i++) {
                const cols = rows[i];
                if (cols.length < 2) continue;

                const getVal = (headerName, fallback = '') => {
                    const idx = headerRow.indexOf(headerName);
                    return idx !== -1 && cols[idx] !== undefined ? cols[idx] : fallback;
                };

                const name = getVal('Company Name');
                const mobile = getVal('Mobile Number');
                if (!name) {
                    skippedCount++;
                    continue;
                }
                if (state.vendors.some(v => v.name.toLowerCase() === name.toLowerCase() || (mobile && v.mobile === mobile))) {
                    skippedCount++;
                    continue;
                }

                state.vendors.push({
                    id: 'v-' + Date.now() + '-' + i,
                    name,
                    contactPerson: getVal('Contact Person', 'Admin'),
                    mobile,
                    email: getVal('Email Address', ''),
                    address: getVal('Office Address', ''),
                    notes: getVal('Services & Notes', '')
                });
                addedCount++;
            }

            saveState();
            renderAll();
            alert(`CSV Import Finished! Added ${addedCount} new vendors. (Skipped ${skippedCount} duplicates/invalid rows)`);
            logTransaction('Status Change', 'CSV-IMP', 'Vendors Bulk Import', `Bulk registered ${addedCount} vendors via CSV import file.`);
        } catch (err) {
            console.error(err);
            alert('Error parsing CSV file. Please make sure the structure is correct.');
        }
    };
    reader.readAsText(file);
    DOM.importVendorsCsvFile.value = '';
}

function exportMaintenanceToCSV() {
    if (state.maintenance.length === 0) {
        alert('The maintenance list is empty. Log upgrades before exporting.');
        return;
    }
    const headers = ['Asset Tag', 'Part Replaced', 'Cost', 'Supplier/Vendor Name', 'Date Performed', 'Status', 'Description', 'Reason'];
    const csvRows = [headers.join(',')];

    state.maintenance.forEach(maint => {
        const asset = state.assets.find(a => a.id === maint.assetId);
        const tag = asset ? asset.tag : (maint.assetTag || 'UNKNOWN');
        const vendor = state.vendors.find(v => v.id === maint.vendorId);
        const vendorName = vendor ? vendor.name : (maint.vendorName || 'Unknown Vendor');

        csvRows.push([
            csvCell(tag),
            csvCell(maint.partReplaced),
            maint.cost || 0,
            csvCell(vendorName),
            csvCell(maint.date || ''),
            csvCell(maint.status || 'Completed'),
            csvCell(maint.description || ''),
            csvCell(maint.reason || '')
        ].join(','));
    });

    downloadFileBlob('\uFEFF' + csvRows.join('\n'), `ims_maintenance_logs_${new Date().toISOString().split('T')[0]}.csv`, 'text/csv;charset=utf-8;');
}

function importMaintenanceFromCSV(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const rows = parseFullCSV(evt.target.result);
            if (rows.length <= 1) throw new Error('File empty or invalid.');

            const headerRow = rows[0];
            if (!headerRow.includes('Asset Tag') || !headerRow.includes('Part Replaced')) {
                alert("Invalid CSV format. Your CSV file must contain 'Asset Tag' and 'Part Replaced' headers.");
                return;
            }

            let addedCount = 0;
            let skippedCount = 0;
            const newTransactions = [];

            for (let i = 1; i < rows.length; i++) {
                const cols = rows[i];
                if (cols.length < 2) continue;

                const getVal = (headerName, fallback = '') => {
                    const idx = headerRow.indexOf(headerName);
                    return idx !== -1 && cols[idx] !== undefined ? cols[idx] : fallback;
                };

                const tag = getVal('Asset Tag').toUpperCase();
                const part = getVal('Part Replaced');
                const asset = state.assets.find(a => (a.tag || '').toUpperCase() === tag);
                if (!tag || !part || !asset) {
                    skippedCount++;
                    continue;
                }

                const vName = getVal('Supplier/Vendor Name', 'GOTech Computer');
                let vendor = state.vendors.find(v => v.name.toLowerCase() === vName.toLowerCase());
                if (!vendor && state.vendors.length > 0) vendor = state.vendors[0];

                const cost = parseFloat(getVal('Cost', '0')) || 0;
                const status = getVal('Status', 'Completed');
                const date = getVal('Date Performed', new Date().toISOString().split('T')[0]);
                const description = getVal('Description', part);
                const reason = getVal('Reason', 'Upgrade / Repair');

                state.maintenance.push({
                    id: 'm-' + Date.now() + '-' + i,
                    assetId: asset.id,
                    assetName: asset.name,
                    assetTag: asset.tag,
                    partReplaced: part,
                    cost,
                    vendorId: vendor ? vendor.id : '',
                    vendorName: vendor ? vendor.name : vName,
                    date,
                    status,
                    description,
                    reason,
                    completedEdits: 0
                });

                newTransactions.push({
                    id: 't-' + Date.now() + '-' + i,
                    timestamp: new Date().toISOString(),
                    type: 'Maintenance',
                    assetTag: asset.tag,
                    assetName: asset.name,
                    details: `[CSV Import] Logged hardware upgrade: "${part}" status [${status}] supplied by ${vendor ? vendor.name : vName}.`,
                    operator: `IT Admin (${state.role.toUpperCase()})`
                });

                if (status !== 'Completed') asset.status = 'Maintenance';
                addedCount++;
            }

            state.transactions = [...newTransactions, ...state.transactions];
            saveState();
            dashboardMaintPagination.currentPage = 1;
            renderAll();
            alert(`CSV Import Finished! Added ${addedCount} maintenance records. (Skipped ${skippedCount} unmatched rows)`);
        } catch (err) {
            console.error(err);
            alert('Error parsing CSV file. Please make sure the structure is correct.');
        }
    };
    reader.readAsText(file);
    DOM.importMaintCsvFile.value = '';
}

// ================= COMPLETE SYSTEM BACKUP (ALL-IN-ONE JSON) =================
function exportFullSystemBackup() {
    const backupObj = {
        version: '2.1',
        exportedAt: new Date().toISOString(),
        assets: state.assets,
        vendors: state.vendors,
        employees: state.employees,
        maintenance: state.maintenance,
        transactions: state.transactions,
        dispatches: state.dispatches || [],
        categories: state.categories,
        departments: state.departments
    };
    downloadFileBlob(JSON.stringify(backupObj, null, 2), `ims_complete_system_backup_${new Date().toISOString().split('T')[0]}.json`, 'application/json;charset=utf-8;');
}

function importFullSystemBackup(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const data = JSON.parse(evt.target.result);
            if (!Array.isArray(data.assets) || !Array.isArray(data.vendors)) {
                alert('Invalid backup file. The selected file does not contain valid IMS inventory records.');
                return;
            }
            state.assets = data.assets || [];
            state.vendors = data.vendors || [];
            state.employees = data.employees || [];
            state.maintenance = data.maintenance || [];
            state.transactions = data.transactions || [];
            state.dispatches = Array.isArray(data.dispatches) ? data.dispatches : [];
            if (Array.isArray(data.categories)) state.categories = data.categories;
            if (Array.isArray(data.departments)) state.departments = data.departments;

            saveState();
            renderAll();
            alert(`Complete system restored:\n• ${state.assets.length} Assets\n• ${state.vendors.length} Vendors\n• ${state.maintenance.length} Maintenance Logs\n• ${state.dispatches.length} Dispatches\n\nAll records saved and synced!`);
        } catch (err) {
            console.error(err);
            alert('Error reading backup file. Please ensure it is a valid JSON file.');
        }
    };
    reader.readAsText(file);
    e.target.value = '';
}

// ================= CUSTOM CORPORATE LOGO =================
async function handleLogoUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
        alert('Please upload a valid image file (PNG, JPG, SVG, or WebP).');
        e.target.value = '';
        return;
    }

    const statusEl = document.getElementById('brand-logo-status');
    if (statusEl) {
        statusEl.textContent = 'Optimizing logo...';
        statusEl.style.color = 'var(--text-muted)';
    }

    try {
        const { dataUrl: base64, outBytes } = await compressImageFile(file, { maxDim: 512, quality: 0.88, preserveAlpha: true });
        const uploaded = await uploadMediaToCloudIfEnabled(base64, 'logos');
        const logoUrl = uploaded.url;
        state.companySettings = Object.assign({}, getCompanySettings(), { logoDataUrl: logoUrl });
        try { localStorage.setItem('ims_custom_logo', logoUrl); } catch {}
        saveStateLocally();
        applyCustomLogo(logoUrl);

        if (statusEl) {
            statusEl.textContent = uploaded.storage === 'r2'
                ? `☁️ Logo saved to R2 ✓ (${formatBytesCompact(outBytes)})`
                : `Logo uploaded ✓ (${formatBytesCompact(file.size)} → ${formatBytesCompact(outBytes)})`;
            statusEl.style.color = 'var(--color-success)';
        }

        if (window.IMS_NEON_ACTIVE && state.authToken && state.isAdmin) {
            try {
                await fetch('/api/settings/company', {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    body: JSON.stringify(state.companySettings)
                });
            } catch (err) {
                console.warn('[Logo Sync] Could not sync logo to server:', err);
            }
        }
        logTransaction('Status Change', 'LOGO', 'Corporate Branding', 'Corporate logo customized by administrator.');
    } catch (err) {
        alert('Could not optimize logo: ' + err.message);
    } finally {
        e.target.value = '';
    }
}

async function resetCompanyLogo() {
    if (!state.isAdmin) return;
    if (!confirm('Restore the default company logo?')) return;
    state.companySettings = Object.assign({}, getCompanySettings(), { logoDataUrl: '' });
    localStorage.removeItem('ims_custom_logo');
    saveStateLocally();
    applyCustomLogo('image/IMS-Logo-C.png');

    const statusEl = document.getElementById('brand-logo-status');
    if (statusEl) {
        statusEl.textContent = 'Default logo restored';
        statusEl.style.color = 'var(--text-muted)';
    }

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            await fetch('/api/settings/company', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(state.companySettings)
            });
        } catch {}
    }
}

function applyCustomLogo(src) {
    const finalSrc = src || 'image/IMS-Logo-C.png';
    document.querySelectorAll('.clickable-logo').forEach(display => {
        display.innerHTML = `<img src="${finalSrc}" alt="Company Logo" style="width:100%; height:100%; object-fit:contain; border-radius:inherit;">`;
    });
    const preview = document.getElementById('brand-logo-preview');
    if (preview) preview.src = finalSrc;
}

function checkCustomLogo() {
    applyCustomLogo(getActiveLogoSrc(false));
}

// ================= SECURITY & CREDENTIALS UPDATE =================
async function handlePasswordChange(e) {
    e.preventDefault();
    const targetRole = DOM.changePasswordRole ? DOM.changePasswordRole.value : 'admin';
    const oldPassword = DOM.oldPasswordInput.value;
    const newPassword = DOM.newPasswordInput.value;
    const confirmPassword = DOM.confirmPasswordInput.value;

    if (newPassword.length < 4) {
        alert('New password must be at least 4 characters long.');
        return;
    }
    if (newPassword !== confirmPassword) {
        alert('New passwords do not match.');
        return;
    }

    const payload = { currentPassword: oldPassword };
    if (targetRole === 'admin') payload.newAdminPassword = newPassword;
    else payload.newStaffPassword = newPassword;

    try {
        const res = await fetch('/api/auth/change-password', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Failed to update password. Please verify your current Admin password.');
            return;
        }
        if (targetRole === 'admin') {
            state.adminPassword = newPassword;
            localStorage.setItem('ims_admin_password', newPassword);
        } else {
            state.staffPassword = newPassword;
            localStorage.setItem('ims_staff_password', newPassword);
        }
        logTransaction('Status Change', 'SECURITY', `${targetRole === 'admin' ? 'Admin' : 'Staff'} Credentials`, `${targetRole} password updated by administrator.`);
        alert(data.message || 'Password updated successfully!');
        DOM.changePasswordForm.reset();
    } catch {
        // Offline local-only fallback
        if (oldPassword !== (state.adminPassword || 'queenbee')) {
            alert('Incorrect current Admin password.');
            return;
        }
        if (targetRole === 'admin') {
            state.adminPassword = newPassword;
            localStorage.setItem('ims_admin_password', newPassword);
        } else {
            state.staffPassword = newPassword;
            localStorage.setItem('ims_staff_password', newPassword);
        }
        alert('Password updated locally.');
        DOM.changePasswordForm.reset();
    }
}

// ================= WARRANTY RENEWALS =================
window.extendWarranty = function(assetId, event) {
    if (event) event.stopPropagation();
    const asset = state.assets.find(a => a.id === assetId);
    if (!asset) return;

    const newDate = prompt(`Enter new warranty expiry date for ${asset.name} (YYYY-MM-DD):`, asset.warrantyExpiry || '');
    if (newDate && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
        asset.warrantyExpiry = newDate;
        saveState();
        renderAll();
        openDrawer(asset.id);
        logTransaction('Status Change', asset.tag, asset.name, `Warranty coverage extended to ${newDate} by administrator.`);
    } else if (newDate) {
        alert('Invalid date format. Use YYYY-MM-DD (e.g. 2028-12-31).');
    }
};

// ================= DROPDOWNS POPULATOR (PRESERVES ACTIVE FILTERS!) =================
function populateCategoriesAndDepartments() {
    const allCategories = [...new Set([...state.categories, ...state.assets.map(a => a.category).filter(Boolean)])];
    const allDepartments = [...new Set([...state.departments, ...state.assets.map(a => a.department).filter(Boolean)])];

    const filterCatSelect = document.getElementById('filter-category');
    if (filterCatSelect) {
        const prevCat = filterCatSelect.value || 'all';
        let opts = '<option value="all">All Categories</option>';
        allCategories.forEach(cat => {
            opts += `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`;
        });
        filterCatSelect.innerHTML = opts;
        filterCatSelect.value = [...filterCatSelect.options].some(o => o.value === prevCat) ? prevCat : 'all';
    }

    const filterDeptSelect = document.getElementById('filter-department');
    if (filterDeptSelect) {
        const prevDept = filterDeptSelect.value || 'all';
        let opts = '<option value="all">All Departments</option><option value="__unassigned__">Unassigned / Stock</option>';
        allDepartments.forEach(dept => {
            opts += `<option value="${escapeHtml(dept)}">${escapeHtml(dept)}</option>`;
        });
        filterDeptSelect.innerHTML = opts;
        filterDeptSelect.value = [...filterDeptSelect.options].some(o => o.value === prevDept) ? prevDept : 'all';
    }

    const assetCatSelect = document.getElementById('asset-category');
    if (assetCatSelect) {
        const prevModalCat = assetCatSelect.value;
        let opts = '';
        allCategories.forEach(cat => {
            opts += `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`;
        });
        assetCatSelect.innerHTML = opts;
        if (prevModalCat && [...assetCatSelect.options].some(o => o.value === prevModalCat)) {
            assetCatSelect.value = prevModalCat;
        }
    }

    const assignDeptSelect = document.getElementById('assign-dept');
    if (assignDeptSelect) {
        const prevAssignDept = assignDeptSelect.value;
        let opts = '';
        allDepartments.forEach(dept => {
            opts += `<option value="${escapeHtml(dept)}">${escapeHtml(dept)}</option>`;
        });
        assignDeptSelect.innerHTML = opts;
        if (prevAssignDept && [...assignDeptSelect.options].some(o => o.value === prevAssignDept)) {
            assignDeptSelect.value = prevAssignDept;
        }
    }
}

// ================= SETTINGS CONFIG MANAGERS =================
function renderSettingsManagers() {
    if (!state.isAdmin) return;

    const catList = document.getElementById('settings-categories-list');
    if (catList) {
        catList.innerHTML = '';
        state.categories.forEach(cat => {
            const div = document.createElement('div');
            div.className = 'settings-manager-item';
            const span = document.createElement('span');
            span.textContent = cat;
            const btn = document.createElement('button');
            btn.className = 'btn-delete-item';
            btn.title = 'Delete Category';
            btn.innerHTML = '&times;';
            btn.addEventListener('click', () => deleteCategory(cat));
            div.appendChild(span);
            div.appendChild(btn);
            catList.appendChild(div);
        });
    }

    const deptList = document.getElementById('settings-depts-list');
    if (deptList) {
        deptList.innerHTML = '';
        state.departments.forEach(dept => {
            const div = document.createElement('div');
            div.className = 'settings-manager-item';
            const span = document.createElement('span');
            span.textContent = dept;
            const btn = document.createElement('button');
            btn.className = 'btn-delete-item';
            btn.title = 'Delete Department';
            btn.innerHTML = '&times;';
            btn.addEventListener('click', () => deleteDepartment(dept));
            div.appendChild(span);
            div.appendChild(btn);
            deptList.appendChild(div);
        });
    }
}

window.deleteCategory = function(catName) {
    if (state.assets.some(a => a.category === catName)) {
        alert(`Cannot delete category "${catName}" because it is currently assigned to assets in inventory.`);
        return;
    }
    if (confirm(`Are you sure you want to delete category "${catName}"?`)) {
        state.categories = state.categories.filter(c => c !== catName);
        saveState();
        populateCategoriesAndDepartments();
        renderSettingsManagers();
        logTransaction('Status Change', 'CONFIG', 'Category Removed', `Category "${catName}" removed from configurations.`);
    }
};

window.deleteDepartment = function(deptName) {
    if (state.assets.some(a => a.department === deptName)) {
        alert(`Cannot delete department "${deptName}" because it is currently linked to active asset assignments.`);
        return;
    }
    if (confirm(`Are you sure you want to delete department "${deptName}"?`)) {
        state.departments = state.departments.filter(d => d !== deptName);
        saveState();
        populateCategoriesAndDepartments();
        renderSettingsManagers();
        logTransaction('Status Change', 'CONFIG', 'Department Removed', `Department "${deptName}" removed from directory.`);
    }
};

function handleCategoryAdd(e) {
    e.preventDefault();
    const input = document.getElementById('new-category-input');
    const newCat = input.value.trim();
    if (!newCat) return;
    if (state.categories.some(c => c.toLowerCase() === newCat.toLowerCase())) {
        alert('This category already exists.');
        return;
    }
    state.categories.push(newCat);
    saveState();
    input.value = '';
    populateCategoriesAndDepartments();
    renderSettingsManagers();
    logTransaction('Status Change', 'CONFIG', 'Category Added', `Category "${newCat}" added to inventory catalog.`);
}

function handleDeptAdd(e) {
    e.preventDefault();
    const input = document.getElementById('new-dept-input');
    const newDept = input.value.trim();
    if (!newDept) return;
    if (state.departments.some(d => d.toLowerCase() === newDept.toLowerCase())) {
        alert('This department already exists.');
        return;
    }
    state.departments.push(newDept);
    saveState();
    input.value = '';
    populateCategoriesAndDepartments();
    renderSettingsManagers();
    logTransaction('Status Change', 'CONFIG', 'Department Added', `Department "${newDept}" added to corporate directory.`);
}

// ================= TIMELINE HISTORICAL LOGGER =================
function renderAssignmentTimeline(asset) {
    const container = document.getElementById('drawer-timeline');
    if (!container) return;
    container.innerHTML = '';

    const history = state.transactions
        .filter(t => t.assetTag === asset.tag && (t.type === 'Assignment' || t.type === 'Return'))
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    if (history.length === 0) {
        container.innerHTML = `<p style="font-size:12.5px; color:var(--text-muted); font-style:italic; padding: 10px 0;">No assignment changes logged for this asset.</p>`;
        return;
    }

    const timeline = document.createElement('div');
    timeline.className = 'timeline-container';

    history.forEach(item => {
        const itemDiv = document.createElement('div');
        itemDiv.className = 'timeline-item';
        const markerClass = item.type === 'Assignment' ? 'marker-assignment' : 'marker-return';
        const dateStr = new Date(item.timestamp).toLocaleString();

        itemDiv.innerHTML = `
            <div class="timeline-marker ${markerClass}"></div>
            <div class="timeline-content">
                <span class="timeline-date">${escapeHtml(dateStr)}</span>
                <span class="timeline-text">${escapeHtml(item.details)}</span>
                <span class="timeline-operator">Operator: ${escapeHtml(item.operator)}</span>
            </div>
        `;
        timeline.appendChild(itemDiv);
    });
    container.appendChild(timeline);
}

// ================= DYNAMIC MAINTENANCE STATUS TOGGLER =================
window.changeMaintStatus = function(logId, newStatus, event) {
    if (event) event.stopPropagation();
    const log = state.maintenance.find(m => m.id === logId);
    if (!log) return;

    if (log.status === 'Completed') {
        if (log.completedEdits >= 1) {
            alert('This completed record has already been edited once and cannot be modified again.');
            return;
        }
        log.completedEdits = (log.completedEdits || 0) + 1;
    }

    log.status = newStatus;
    const asset = state.assets.find(a => a.id === log.assetId);
    if (asset) {
        logTransaction('Maintenance', asset.tag, asset.name, `Hardware upgrade/repair status updated: "${log.partReplaced}" changed to [${newStatus}].`);
        if (newStatus === 'Completed') {
            const activeLogs = state.maintenance.filter(m => m.assetId === asset.id && m.status !== 'Completed');
            if (activeLogs.length === 0) {
                asset.status = asset.assignedUser ? 'Assigned' : 'Available';
                logTransaction('Status Change', asset.tag, asset.name, `Asset released from maintenance pipeline. Status updated to [${asset.status}].`);
            }
        } else {
            asset.status = 'Maintenance';
        }
    }

    saveState();
    renderAll();
    if (asset) openDrawer(asset.id);
};

// ================= IN-APP VOUCHER / INVOICE / PHOTO VIEWER =================
window.openInvoice = function(invoiceSrc, assetTag) {
    if (!invoiceSrc) return;
    openMediaViewerModal(
        invoiceSrc,
        `📄 Voucher / Invoice${assetTag ? ' — ' + assetTag : ''}`,
        `IMS_Voucher_${assetTag || 'Document'}`
    );
};

// ================= NEON POSTGRESQL CLOUD SYNC ENGINE =================
function showSyncStatus(status, text) {
    const badge = DOM.syncStatusBadge;
    if (!badge) return;
    badge.textContent = text;
    badge.className = 'sync-badge';
    badge.style.cursor = status === 'error' ? 'pointer' : 'default';

    if (status === 'active' || status === 'success') badge.classList.add('sync-active');
    else if (status === 'syncing' || status === 'pending') badge.classList.add('sync-pending');
    else if (status === 'error' || status === 'warning') badge.classList.add('sync-error');
    else badge.classList.add('sync-disabled');

    badge.style.display = 'inline-flex';
}

let neonSyncDebounce = null;
function triggerNeonCloudSync(immediate = false, notifyUser = false) {
    if (!window.IMS_NEON_ACTIVE || !state.canOperate || !state.authToken || !neonCloudInitialSyncDone) return;

    const doSync = () => {
        showSyncStatus('syncing', state.serverMode === 'local-server' ? 'Saving to Local Server...' : 'Saving to Cloud...');
        const payload = {
            assets: state.assets,
            maintenance: state.maintenance,
            transactions: state.transactions,
            dispatches: state.dispatches || [],
            bulkStock: state.bulkStock || []
        };
        if (state.isAdmin) {
            payload.vendors = state.vendors;
            payload.employees = state.employees;
            payload.categories = state.categories;
            payload.departments = state.departments;
            payload.companySettings = getCompanySettings();
        }
        fetch('/api/db/sync-all', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload)
        })
            .then(async res => {
                if (res.status === 401) {
                    showSyncStatus('error', 'Session Expired');
                    return;
                }
                const data = await res.json();
                if (res.ok && data && data.success) {
                    showSyncStatus('success', getSyncedBadgeText());
                    if (notifyUser) alert(data.message || 'Database successfully saved to server!');
                } else {
                    throw new Error(data.error || 'Sync failed');
                }
            })
            .catch(err => {
                console.warn('[Server Sync] Sync failed:', err);
                showSyncStatus('error', '⚠️ Sync Failed (Retry)');
                if (notifyUser) alert('Server sync failed. Check your connection and click the red Sync badge to retry.');
            });
    };

    clearTimeout(neonSyncDebounce);
    if (immediate) doSync();
    else neonSyncDebounce = setTimeout(doSync, 450);
}

async function pullFromNeonCloud(notifyUser = false) {
    if (!window.IMS_NEON_ACTIVE || !state.authToken) {
        if (notifyUser) alert('Not connected to a live Cloud or Local Server.');
        return false;
    }
    showSyncStatus('syncing', state.serverMode === 'local-server' ? 'Refreshing Local Server...' : 'Syncing from Cloud...');
    try {
        const res = await fetch('/api/db/state', { headers: getAuthHeaders() });
        if (res.status === 401) {
            clearSessionStorage();
            showLoginScreen();
            return false;
        }
        const stateData = await res.json();
        if (res.ok && stateData && stateData.success && stateData.data && Array.isArray(stateData.data.assets)) {
            if (stateData.mode) state.serverMode = stateData.mode;
            if (Array.isArray(stateData.lanUrls)) {
                state.lanUrls = stateData.lanUrls;
                updateNeonSettingsInfo(true, state.serverMode, state.lanUrls);
            }
            state.assets = stateData.data.assets;
            if (Array.isArray(stateData.data.vendors)) state.vendors = stateData.data.vendors;
            if (Array.isArray(stateData.data.employees)) state.employees = stateData.data.employees;
            if (Array.isArray(stateData.data.maintenance)) state.maintenance = stateData.data.maintenance;
            if (Array.isArray(stateData.data.transactions)) state.transactions = stateData.data.transactions;
            if (Array.isArray(stateData.data.dispatches)) state.dispatches = stateData.data.dispatches;
            if (Array.isArray(stateData.data.bulkStock)) state.bulkStock = stateData.data.bulkStock;
            if (Array.isArray(stateData.data.categories) && stateData.data.categories.length > 0) state.categories = stateData.data.categories;
            if (Array.isArray(stateData.data.departments) && stateData.data.departments.length > 0) state.departments = stateData.data.departments;
            if (stateData.data.companySettings) {
                state.companySettings = Object.assign({}, getCompanySettings(), stateData.data.companySettings);
                applyCompanyBranding();
            }

            saveStateLocally();
            renderAll();
            showSyncStatus('success', getSyncedBadgeText());
            if (notifyUser) alert(`Synced ${state.assets.length} assets, ${(state.bulkStock || []).length} bulk SKUs & ${state.vendors.length} vendors!`);
            return true;
        }
    } catch (e) {
        console.warn('[Server Pull] Failed:', e);
        showSyncStatus('warning', 'OFFLINE CACHE');
        if (notifyUser) alert('Could not reach server. Showing local cached data.');
    }
    return false;
}


// =========================================================================
// STAGE 1: QR / BARCODE LABELS, DUAL SCANNER & STORAGE HOUSE DISPATCH ENGINE
// =========================================================================

let outboundScanCart = []; // Array of asset IDs queued to leave storage
let dispatchListFilter = 'active'; // 'active' or 'all'
let activeCameraScanner = null;
let activeCameraTarget = null; // 'dispatch' or 'return'
let lastScannedCode = '';
let lastScannedTime = 0;

// Web Audio API confirmation beep (no external mp3 required)
function playScanBeep(isSuccess = true) {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (isSuccess) {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(920, ctx.currentTime);
            gain.gain.setValueAtTime(0.18, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        } else {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(220, ctx.currentTime);
            gain.gain.setValueAtTime(0.16, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
            osc.start();
            osc.stop(ctx.currentTime + 0.26);
        }
    } catch {
        // Ignore audio autoplay blocks
    }
}

// Lookup asset by Tag OR Serial Number
function findAssetByBarcode(rawCode) {
    const code = (rawCode || '').trim().toUpperCase();
    if (!code) return null;
    return state.assets.find(
        a => (a.tag || '').trim().toUpperCase() === code ||
             (a.serial && a.serial.trim().toUpperCase() === code)
    ) || null;
}

// ================= CAMERA BARCODE / QR SCANNER =================
async function stopAllCameraScanners() {
    if (activeCameraScanner) {
        try {
            await activeCameraScanner.stop();
            activeCameraScanner.clear();
        } catch {
            // ignore stop errors
        }
        activeCameraScanner = null;
        activeCameraTarget = null;
    }
    const dw = document.getElementById('dispatch-camera-wrapper');
    const rw = document.getElementById('return-camera-wrapper');
    if (dw) dw.style.display = 'none';
    if (rw) rw.style.display = 'none';
}

async function startCameraScanner(mode) {
    if (typeof Html5Qrcode === 'undefined') {
        alert('Camera scanner library is still loading or offline. You can still use a USB scanner or type the Asset Tag manually.');
        return;
    }
    if (activeCameraTarget === mode) {
        await stopAllCameraScanners();
        return;
    }
    await stopAllCameraScanners();

    const wrapperId = mode === 'dispatch' ? 'dispatch-camera-wrapper' : 'return-camera-wrapper';
    const readerId = mode === 'dispatch' ? 'dispatch-camera-reader' : 'return-camera-reader';
    const feedbackEl = document.getElementById(mode === 'dispatch' ? 'dispatch-scan-feedback' : 'return-scan-feedback');
    const wrapper = document.getElementById(wrapperId);
    if (!wrapper) return;

    wrapper.style.display = 'block';
    activeCameraTarget = mode;

    try {
        const scannerOpts = {};
        if (typeof Html5QrcodeSupportedFormats !== 'undefined') {
            scannerOpts.formatsToSupport = [
                Html5QrcodeSupportedFormats.QR_CODE,
                Html5QrcodeSupportedFormats.CODE_128,
                Html5QrcodeSupportedFormats.CODE_39,
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.EAN_8,
                Html5QrcodeSupportedFormats.UPC_A,
                Html5QrcodeSupportedFormats.UPC_E,
                Html5QrcodeSupportedFormats.ITF,
                Html5QrcodeSupportedFormats.CODABAR
            ].filter(v => v !== undefined);
            scannerOpts.experimentalFeatures = { useBarCodeDetectorIfSupported: true };
        }
        activeCameraScanner = new Html5Qrcode(readerId, scannerOpts);
        await activeCameraScanner.start(
            { facingMode: 'environment' },
            { fps: 12, qrbox: { width: 260, height: 150 } },
            (decodedText) => {
                const now = Date.now();
                const clean = (decodedText || '').trim();
                // Debounce duplicate scans of same sticker for 1.8 seconds
                if (clean === lastScannedCode && now - lastScannedTime < 1800) return;
                lastScannedCode = clean;
                lastScannedTime = now;

                if (mode === 'dispatch') {
                    handleDispatchScanCode(clean);
                } else {
                    handleReturnScanCode(clean);
                }
            },
            () => { /* ignore per-frame no-barcode noise */ }
        );
        if (feedbackEl) {
            feedbackEl.className = 'scan-feedback-line ok';
            feedbackEl.textContent = '📷 Camera active — scan any 1D Barcode (Code-128 / Serial) or QR sticker.';
        }
    } catch (err) {
        console.error('Camera error:', err);
        await stopAllCameraScanners();
        if (feedbackEl) {
            feedbackEl.className = 'scan-feedback-line err';
            feedbackEl.textContent = 'Camera access denied or unavailable (HTTPS required on phones). You can still use USB scanner or manual entry.';
        }
    }
}

// ================= DISPATCH EVENT LISTENERS =================
function setupDispatchEventListeners() {
    const scanInput = document.getElementById('dispatch-scan-input');
    const scanAddBtn = document.getElementById('btn-dispatch-scan-add');
    const camToggleBtn = document.getElementById('btn-dispatch-camera-toggle');
    const camStopBtn = document.getElementById('btn-dispatch-camera-stop');
    const clearBtn = document.getElementById('btn-dispatch-clear');
    const dispatchForm = document.getElementById('dispatch-form');
    const filterActiveBtn = document.getElementById('btn-dispatch-filter-active');
    const filterAllBtn = document.getElementById('btn-dispatch-filter-all');
    const printAllLabelsBtn = document.getElementById('btn-dispatch-print-labels');

    if (scanInput) {
        scanInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = scanInput.value.trim();
                if (val) {
                    handleDispatchScanCode(val);
                    scanInput.value = '';
                }
            }
        });
    }
    if (scanAddBtn && scanInput) {
        scanAddBtn.addEventListener('click', () => {
            const val = scanInput.value.trim();
            if (val) {
                handleDispatchScanCode(val);
                scanInput.value = '';
                scanInput.focus();
            }
        });
    }
    if (camToggleBtn) camToggleBtn.addEventListener('click', () => startCameraScanner('dispatch'));
    if (camStopBtn) camStopBtn.addEventListener('click', stopAllCameraScanners);
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            outboundScanCart = [];
            renderDispatchManifest();
            setScanFeedback('dispatch-scan-feedback', 'Outbound scan list cleared.', '');
        });
    }
    if (dispatchForm) dispatchForm.addEventListener('submit', handleConfirmDispatch);

    if (filterActiveBtn && filterAllBtn) {
        filterActiveBtn.addEventListener('click', () => {
            dispatchListFilter = 'active';
            filterActiveBtn.classList.add('active');
            filterAllBtn.classList.remove('active');
            renderDispatchesList();
        });
        filterAllBtn.addEventListener('click', () => {
            dispatchListFilter = 'all';
            filterAllBtn.classList.add('active');
            filterActiveBtn.classList.remove('active');
            renderDispatchesList();
        });
    }

    if (printAllLabelsBtn) {
        printAllLabelsBtn.addEventListener('click', () => {
            const activeAssets = state.assets.filter(a => a.status !== 'Retired');
            if (activeAssets.length === 0) {
                alert('No active assets available to print QR labels.');
                return;
            }
            printQRLabels(activeAssets);
        });
    }

    // Return Check-In Modal listeners
    const retInput = document.getElementById('return-scan-input');
    const retSubmit = document.getElementById('btn-return-scan-submit');
    const retCamToggle = document.getElementById('btn-return-camera-toggle');
    const retCamStop = document.getElementById('btn-return-camera-stop');
    const retCloseX = document.getElementById('btn-close-return-modal');
    const retDone = document.getElementById('btn-return-done');
    const retMarkAll = document.getElementById('btn-return-mark-all');
    const retPrint = document.getElementById('btn-return-print-challan');

    if (retInput) {
        retInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = retInput.value.trim();
                if (val) {
                    handleReturnScanCode(val);
                    retInput.value = '';
                }
            }
        });
    }
    if (retSubmit && retInput) {
        retSubmit.addEventListener('click', () => {
            const val = retInput.value.trim();
            if (val) {
                handleReturnScanCode(val);
                retInput.value = '';
                retInput.focus();
            }
        });
    }
    if (retCamToggle) retCamToggle.addEventListener('click', () => startCameraScanner('return'));
    if (retCamStop) retCamStop.addEventListener('click', stopAllCameraScanners);

    const closeReturnModal = async () => {
        await stopAllCameraScanners();
        closeModal('return-scan-modal');
    };
    if (retCloseX) retCloseX.addEventListener('click', closeReturnModal);
    if (retDone) retDone.addEventListener('click', closeReturnModal);

    if (retMarkAll) {
        retMarkAll.addEventListener('click', () => {
            const dspId = document.getElementById('return-dispatch-id').value;
            markAllDispatchItemsReturned(dspId);
        });
    }
    if (retPrint) {
        retPrint.addEventListener('click', () => {
            const dspId = document.getElementById('return-dispatch-id').value;
            printDispatchChallan(dspId);
        });
    }
}

function setScanFeedback(elId, msg, type) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg;
    el.className = 'scan-feedback-line' + (type ? ' ' + type : '');
}

// ================= OUTBOUND DISPATCH CHECK-OUT LOGIC =================
function handleDispatchScanCode(rawCode) {
    const asset = findAssetByBarcode(rawCode);
    if (!asset) {
        playScanBeep(false);
        setScanFeedback('dispatch-scan-feedback', `❌ Not found in database: "${rawCode}"`, 'err');
        return;
    }
    if (asset.status === 'Retired') {
        playScanBeep(false);
        setScanFeedback('dispatch-scan-feedback', `⚠️ Cannot dispatch Retired asset: ${asset.tag} (${asset.name})`, 'err');
        return;
    }
    if (asset.status === 'Dispatched') {
        playScanBeep(false);
        setScanFeedback('dispatch-scan-feedback', `⚠️ Already Out on Dispatch: ${asset.tag} (${asset.name})`, 'err');
        return;
    }
    if (outboundScanCart.includes(asset.id)) {
        playScanBeep(false);
        setScanFeedback('dispatch-scan-feedback', `⚠️ Already scanned into this dispatch list: ${asset.tag}`, 'err');
        return;
    }

    outboundScanCart.unshift(asset.id);
    playScanBeep(true);
    setScanFeedback('dispatch-scan-feedback', `✅ Scanned & Added: ${asset.tag} — ${asset.name}`, 'ok');
    renderDispatchManifest();
}

window.removeFromDispatchCart = function(assetId) {
    outboundScanCart = outboundScanCart.filter(id => id !== assetId);
    renderDispatchManifest();
};

function renderDispatchManifest() {
    const list = document.getElementById('dispatch-manifest-list');
    const countBadge = document.getElementById('dispatch-cart-count');
    if (countBadge) {
        countBadge.textContent = `${outboundScanCart.length} ${outboundScanCart.length === 1 ? 'item' : 'items'} scanned`;
    }
    if (!list) return;

    if (outboundScanCart.length === 0) {
        list.innerHTML = `<div class="empty-state" style="padding: 18px;"><p style="font-size: 12.5px; color: var(--text-muted);">No items scanned yet. Scan items as they leave the storage house.</p></div>`;
        return;
    }

    list.innerHTML = '';
    outboundScanCart.forEach((assetId, idx) => {
        const asset = state.assets.find(a => a.id === assetId);
        if (!asset) return;
        const row = document.createElement('div');
        row.className = 'manifest-item-row';
        row.innerHTML = `
            <div style="min-width: 0;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span style="font-size:11px; color:var(--text-muted); font-family:monospace;">#${outboundScanCart.length - idx}</span>
                    <span class="asset-tag-pill">${escapeHtml(asset.tag)}</span>
                    <strong style="font-size:13px; color:var(--text-primary);">${escapeHtml(asset.name)}</strong>
                </div>
                <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">
                    ${escapeHtml(asset.category)} • SN: ${escapeHtml(asset.serial || 'N/A')} ${asset.assignedUser ? '• User: ' + escapeHtml(asset.assignedUser) : ''}
                </div>
            </div>
            <button type="button" class="btn-remove-attachment" onclick="removeFromDispatchCart('${escapeHtml(asset.id)}')" title="Remove from list">&times;</button>
        `;
        list.appendChild(row);
    });
}

async function handleConfirmDispatch(e) {
    e.preventDefault();
    if (!state.canOperate) return;
    if (outboundScanCart.length === 0) {
        alert('Please scan or add at least one product before confirming dispatch.');
        return;
    }

    const eventName = document.getElementById('dispatch-event').value.trim();
    const handler = document.getElementById('dispatch-handler').value.trim();
    const phone = document.getElementById('dispatch-phone').value.trim();
    const expectedReturn = document.getElementById('dispatch-return-date').value;
    const notes = document.getElementById('dispatch-notes').value.trim();

    let challanNo = '';
    let dispatchedCount = outboundScanCart.length;

    // Concurrent-safe atomic server checkout when connected
    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            const res = await fetch('/api/dispatch/checkout', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ assetIds: outboundScanCart, eventName, handler, phone, expectedReturn, notes })
            });
            const result = await res.json();
            if (!res.ok || !result.success) {
                alert(result.error || 'Dispatch conflict or error. Refreshing latest state...');
                await pullFromNeonCloud(false);
                return;
            }
            if (!Array.isArray(state.dispatches)) state.dispatches = [];
            state.dispatches.unshift(result.dispatch);
            (result.updatedAssets || []).forEach(ua => {
                const idx = state.assets.findIndex(a => a.id === ua.id);
                if (idx >= 0) state.assets[idx] = ua;
            });
            if (result.transaction) state.transactions.unshift(result.transaction);
            challanNo = result.dispatch.id;
            dispatchedCount = result.dispatch.items.length;
            saveStateLocally();
        } catch (err) {
            alert('Network error during atomic dispatch: ' + err.message);
            return;
        }
    } else {
        const todayCompact = new Date().toISOString().split('T')[0].replace(/-/g, '');
        const seqNum = String((state.dispatches || []).length + 1).padStart(3, '0');
        challanNo = `DSP-${todayCompact}-${seqNum}`;

        const dispatchItems = [];
        outboundScanCart.forEach(assetId => {
            const asset = state.assets.find(a => a.id === assetId);
            if (!asset) return;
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
        });

        const newDispatch = {
            id: challanNo,
            createdAt: new Date().toISOString(),
            eventName,
            handler,
            phone,
            expectedReturn,
            notes,
            status: 'Out',
            operator: getCurrentOperatorLabel(),
            items: dispatchItems
        };
        if (!Array.isArray(state.dispatches)) state.dispatches = [];
        state.dispatches.unshift(newDispatch);
        dispatchedCount = dispatchItems.length;

        logTransaction(
            'Status Change',
            challanNo,
            `${dispatchItems.length} Dispatched Item(s)`,
            `Storage House Check-Out to "${eventName}" via ${handler}. Tags: ${dispatchItems.map(i => i.tag).join(', ')}`
        );
        saveState();
    }

    outboundScanCart = [];
    document.getElementById('dispatch-form').reset();
    stopAllCameraScanners();
    renderAll();

    setScanFeedback('dispatch-scan-feedback', `🚀 Dispatch ${challanNo} issued for ${dispatchedCount} item(s)!`, 'ok');
    if (confirm(`Dispatch Challan ${challanNo} confirmed (${dispatchedCount} items marked Dispatched).\n\nWould you like to print the Gate Pass / Delivery Challan now?`)) {
        printDispatchChallan(challanNo);
    }
}

// ================= ACTIVE DISPATCHES & RETURN RECONCILIATION =================
function renderDispatchTab() {
    renderDispatchManifest();
    renderDispatchesList();
}

function renderDispatchesList() {
    const container = document.getElementById('dispatch-list-container');
    if (!container) return;

    const allDispatches = Array.isArray(state.dispatches) ? state.dispatches : [];
    const list = dispatchListFilter === 'active'
        ? allDispatches.filter(d => d.status !== 'Returned')
        : allDispatches;

    if (list.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="padding: 36px 20px;">
                <div class="empty-state-icon">🚚</div>
                <h3>${dispatchListFilter === 'active' ? 'No Active Dispatches Out' : 'No Dispatch History Yet'}</h3>
                <p style="font-size: 13px;">Scan products leaving the storage house on the left panel to issue a tracked Gate Pass.</p>
            </div>`;
        return;
    }

    container.innerHTML = '';
    list.forEach(dsp => {
        const total = dsp.items.length;
        const returnedCount = dsp.items.filter(i => i.returned).length;
        const missingCount = total - returnedCount;
        const pct = total > 0 ? Math.round((returnedCount / total) * 100) : 0;

        let badgeClass = 'status-dispatched';
        let badgeLabel = 'OUT ON EVENT';
        if (dsp.status === 'Returned') {
            badgeClass = 'status-available';
            badgeLabel = 'ALL RETURNED';
        } else if (dsp.status === 'Partial Return') {
            badgeClass = 'status-maintenance';
            badgeLabel = `PARTIAL (${missingCount} OUT)`;
        }

        const safeDspId = escapeHtml(dsp.id);
        const dateStr = new Date(dsp.createdAt).toLocaleString();
        const card = document.createElement('div');
        card.className = 'dispatch-card';

        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span class="asset-tag-pill">${safeDspId}</span>
                        <strong style="font-size:14.5px; color:var(--text-primary);">${escapeHtml(dsp.eventName)}</strong>
                    </div>
                    <div style="font-size:12px; color:var(--text-secondary); margin-top:4px;">
                        Receiver: <strong>${escapeHtml(dsp.handler)}</strong>${dsp.phone ? ' (' + escapeHtml(dsp.phone) + ')' : ''} • Dispatched: ${escapeHtml(dateStr)}
                    </div>
                    ${dsp.expectedReturn ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Expected Return: <strong>${escapeHtml(dsp.expectedReturn)}</strong>${dsp.notes ? ' • ' + escapeHtml(dsp.notes) : ''}</div>` : (dsp.notes ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Notes: ${escapeHtml(dsp.notes)}</div>` : '')}
                </div>
                <span class="status-badge ${badgeClass}" style="flex-shrink:0;">${badgeLabel}</span>
            </div>

            <div>
                <div style="display:flex; justify-content:space-between; font-size:11.5px; color:var(--text-secondary); margin-bottom:4px;">
                    <span>Returned: <strong>${returnedCount} / ${total}</strong></span>
                    <span style="color:${missingCount > 0 ? 'var(--color-danger)' : 'var(--color-success)'}; font-weight:600;">
                        ${missingCount > 0 ? missingCount + ' still out / missing' : '✓ Reconciled'}
                    </span>
                </div>
                <div class="kpi-progress-track" style="margin-top:0; height:6px;">
                    <div class="kpi-progress-fill" style="width:${pct}%;"></div>
                </div>
            </div>

            <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; padding-top:4px; border-top:1px dashed var(--border-color);">
                <button type="button" class="btn btn-secondary btn-sm" onclick="printDispatchChallan('${safeDspId}')">🖨️ Print Challan</button>
                <button type="button" class="btn ${missingCount > 0 ? 'btn-primary' : 'btn-secondary'} btn-sm" onclick="openReturnScanModal('${safeDspId}')">
                    ${missingCount > 0 ? '📥 Check-In / Return Scan' : '🔎 View Items'}
                </button>
            </div>
        `;
        container.appendChild(card);
    });
}

window.openReturnScanModal = function(dispatchId) {
    const dsp = (state.dispatches || []).find(d => d.id === dispatchId);
    if (!dsp) return;

    document.getElementById('return-dispatch-id').value = dsp.id;
    document.getElementById('return-modal-title').textContent = `📥 Return Check-In — ${dsp.id}`;
    document.getElementById('return-modal-subtitle').textContent = `${dsp.eventName} • Receiver: ${dsp.handler}`;
    setScanFeedback('return-scan-feedback', 'Scan returning items with USB scanner or Camera — missing items stay red.', '');

    renderReturnChecklist(dsp);
    openModal('return-scan-modal');

    const retInput = document.getElementById('return-scan-input');
    if (retInput && state.canOperate) setTimeout(() => retInput.focus(), 120);
};

function renderReturnChecklist(dsp) {
    const container = document.getElementById('return-items-checklist');
    const progText = document.getElementById('return-progress-text');
    const missBadge = document.getElementById('return-missing-badge');
    const progBar = document.getElementById('return-progress-bar');
    const markAllBtn = document.getElementById('btn-return-mark-all');

    const total = dsp.items.length;
    const returnedCount = dsp.items.filter(i => i.returned).length;
    const missingCount = total - returnedCount;
    const pct = total > 0 ? Math.round((returnedCount / total) * 100) : 0;

    if (progText) progText.textContent = `${returnedCount} of ${total} items returned`;
    if (progBar) progBar.style.width = `${pct}%`;
    if (missBadge) {
        if (missingCount > 0) {
            missBadge.className = 'warranty-badge warranty-expired';
            missBadge.textContent = `${missingCount} Missing / Still Out`;
        } else {
            missBadge.className = 'warranty-badge warranty-active';
            missBadge.textContent = '✓ All Returned';
        }
    }
    if (markAllBtn) {
        markAllBtn.style.display = (state.canOperate && missingCount > 0) ? 'inline-flex' : 'none';
    }

    if (!container) return;
    container.innerHTML = '';

    // Show missing items first so storekeeper sees them immediately
    const sortedItems = [...dsp.items].sort((a, b) => Number(a.returned) - Number(b.returned));
    sortedItems.forEach(item => {
        const row = document.createElement('div');
        row.className = 'return-item-row ' + (item.returned ? 'returned' : 'missing');
        const safeDspId = escapeHtml(dsp.id);
        const safeTag = escapeHtml(item.tag);

        row.innerHTML = `
            <div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <span class="asset-tag-pill">${safeTag}</span>
                    <strong style="font-size:13px; color:var(--text-primary);">${escapeHtml(item.name)}</strong>
                </div>
                <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">
                    ${item.returned ? '✓ Returned at ' + escapeHtml(new Date(item.returnedAt).toLocaleString()) + (item.checkedInBy ? ' • ' + escapeHtml(item.checkedInBy) : '') : '⚠️ Not yet scanned back into storage'}
                </div>
            </div>
            <div>
                ${item.returned
                    ? '<span class="warranty-badge warranty-active">✓ Returned</span>'
                    : (state.canOperate
                        ? `<button type="button" class="btn btn-primary btn-sm" onclick="checkInSingleDispatchItem('${safeDspId}', '${safeTag}')">✓ Check In</button>`
                        : '<span class="warranty-badge warranty-expired">OUT</span>')}
            </div>
        `;
        container.appendChild(row);
    });
}

function handleReturnScanCode(rawCode) {
    const dspId = document.getElementById('return-dispatch-id').value;
    const code = (rawCode || '').trim().toUpperCase();
    const dsp = (state.dispatches || []).find(d => d.id === dspId);
    if (!dsp) return;

    const item = dsp.items.find(
        i => (i.tag || '').toUpperCase() === code || (i.serial && i.serial.toUpperCase() === code)
    );
    if (!item) {
        playScanBeep(false);
        setScanFeedback('return-scan-feedback', `❌ Item "${rawCode}" is NOT part of dispatch ${dsp.id}!`, 'err');
        return;
    }
    if (item.returned) {
        playScanBeep(false);
        setScanFeedback('return-scan-feedback', `⚠️ Already checked in: ${item.tag} (${item.name})`, 'err');
        return;
    }

    checkInSingleDispatchItem(dsp.id, item.tag);
}

window.checkInSingleDispatchItem = async function(dispatchId, assetTag) {
    if (!state.canOperate) return;
    let dsp = (state.dispatches || []).find(d => d.id === dispatchId);
    if (!dsp) return;

    const item = dsp.items.find(i => i.tag === assetTag);
    if (!item || item.returned) return;

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            const res = await fetch('/api/dispatch/checkin', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ dispatchId, assetTags: [assetTag] })
            });
            const result = await res.json();
            if (!res.ok || !result.success) {
                playScanBeep(false);
                setScanFeedback('return-scan-feedback', `⚠️ ${result.error || 'Check-in error'}`, 'err');
                await pullFromNeonCloud(false);
                dsp = (state.dispatches || []).find(d => d.id === dispatchId);
                if (dsp) renderReturnChecklist(dsp);
                return;
            }
            const dIdx = state.dispatches.findIndex(d => d.id === dispatchId);
            if (dIdx >= 0) state.dispatches[dIdx] = result.dispatch;
            dsp = result.dispatch;
            (result.updatedAssets || []).forEach(ua => {
                const aIdx = state.assets.findIndex(a => a.id === ua.id);
                if (aIdx >= 0) state.assets[aIdx] = ua;
            });
            if (result.transaction) state.transactions.unshift(result.transaction);
            saveStateLocally();
        } catch (err) {
            playScanBeep(false);
            setScanFeedback('return-scan-feedback', `⚠️ Network error: ${err.message}`, 'err');
            return;
        }
    } else {
        item.returned = true;
        item.returnedAt = new Date().toISOString();
        item.checkedInBy = getCurrentOperatorLabel();

        const asset = state.assets.find(a => a.id === item.assetId || a.tag === item.tag);
        if (asset) {
            asset.status = asset.assignedUser ? 'Assigned' : 'Available';
            delete asset.activeDispatchId;
        }
        const rem = dsp.items.filter(i => !i.returned).length;
        dsp.status = rem === 0 ? 'Returned' : 'Partial Return';
        logTransaction('Return', item.tag, item.name, `Scanned back into storage from dispatch ${dsp.id} (${dsp.eventName}).`);
        saveState();
    }

    const remaining = dsp.items.filter(i => !i.returned).length;
    playScanBeep(true);
    setScanFeedback('return-scan-feedback', `✅ Checked In: ${item.tag} — ${item.name} (${remaining} remaining)`, 'ok');
    renderAll();
    renderReturnChecklist(dsp);
};

async function markAllDispatchItemsReturned(dispatchId) {
    if (!state.canOperate) return;
    let dsp = (state.dispatches || []).find(d => d.id === dispatchId);
    if (!dsp) return;
    const missing = dsp.items.filter(i => !i.returned);
    if (missing.length === 0) return;

    if (!confirm(`Confirm all ${missing.length} remaining item(s) have safely returned to storage?`)) return;

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            const res = await fetch('/api/dispatch/checkin', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ dispatchId, markAll: true })
            });
            const result = await res.json();
            if (!res.ok || !result.success) {
                alert(result.error || 'Failed to mark all returned.');
                return;
            }
            const dIdx = state.dispatches.findIndex(d => d.id === dispatchId);
            if (dIdx >= 0) state.dispatches[dIdx] = result.dispatch;
            dsp = result.dispatch;
            (result.updatedAssets || []).forEach(ua => {
                const aIdx = state.assets.findIndex(a => a.id === ua.id);
                if (aIdx >= 0) state.assets[aIdx] = ua;
            });
            if (result.transaction) state.transactions.unshift(result.transaction);
            saveStateLocally();
        } catch (err) {
            alert('Network error: ' + err.message);
            return;
        }
    } else {
        const now = new Date().toISOString();
        missing.forEach(item => {
            item.returned = true;
            item.returnedAt = now;
            item.checkedInBy = getCurrentOperatorLabel();
            const asset = state.assets.find(a => a.id === item.assetId || a.tag === item.tag);
            if (asset) {
                asset.status = asset.assignedUser ? 'Assigned' : 'Available';
                delete asset.activeDispatchId;
            }
        });
        dsp.status = 'Returned';
        logTransaction('Return', dsp.id, `${missing.length} Returned Item(s)`, `All items from dispatch "${dsp.eventName}" checked back into storage.`);
        saveState();
    }

    playScanBeep(true);
    renderAll();
    renderReturnChecklist(dsp);
}

// ================= PRINTABLE STORAGE DELIVERY CHALLAN / GATE PASS =================
window.printDispatchChallan = function(dispatchId) {
    const dsp = (state.dispatches || []).find(d => d.id === dispatchId);
    if (!dsp) return;

    const cs = getCompanySettings();
    const logoSrc = getActiveLogoSrc(true);
    const dateStr = new Date(dsp.createdAt).toLocaleString();
    const rowsHtml = dsp.items.map((item, idx) => `
        <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td><strong>${escapeHtml(item.tag)}</strong></td>
            <td>${escapeHtml(item.name)}</td>
            <td>${escapeHtml(item.category || '-')}</td>
            <td>${escapeHtml(item.serial || 'N/A')}</td>
            <td style="text-align:center; font-weight:700; color:${item.returned ? '#059669' : '#dc2626'};">
                ${item.returned ? 'RETURNED' : 'OUT'}
            </td>
        </tr>
    `).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Storage Dispatch Challan - ${escapeHtml(dsp.id)}</title>
<style>
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #111827; padding: 28px 36px; max-width: 860px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #ec2028; padding-bottom: 14px; margin-bottom: 20px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 48px; }
    .brand h1 { margin: 0; font-size: 19px; }
    .brand p { margin: 2px 0 0; font-size: 11.5px; color: #4b5563; text-transform: uppercase; letter-spacing: 0.6px; }
    .meta { text-align: right; font-size: 12.5px; }
    .meta strong { color: #ec2028; font-size: 15px; display: block; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: #f9fafb; border: 1px solid #d1d5db; padding: 12px 16px; border-radius: 6px; font-size: 13px; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th { background: #111827; color: #fff; padding: 8px 10px; text-align: left; }
    td { padding: 8px 10px; border: 1px solid #d1d5db; }
    .sig-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 28px; margin-top: 56px; text-align: center; }
    .sig-box { border-top: 1px solid #374151; padding-top: 8px; font-size: 12px; }
    .sig-box small { display: block; color: #6b7280; font-size: 11px; }
    @media print { body { padding: 12px; } .no-print { display: none; } }
</style>
</head>
<body>
    <div class="header">
        <div class="brand">
            <img src="${logoSrc}" alt="IMS Logo" onerror="this.style.display='none'">
            <div>
                <h1>${escapeHtml(cs.companyName)}</h1>
                <p>Storage House Delivery Challan &amp; Equipment Gate Pass${cs.address ? ' • ' + escapeHtml(cs.address) : ''}${cs.phone ? ' • ' + escapeHtml(cs.phone) : ''}</p>
            </div>
        </div>
        <div class="meta">
            <strong>${escapeHtml(dsp.id)}</strong>
            Issued: ${escapeHtml(dateStr)}<br>
            Total Items: <b>${dsp.items.length}</b>
        </div>
    </div>

    <div class="info-grid">
        <div><strong>Event / Destination:</strong> ${escapeHtml(dsp.eventName)}</div>
        <div><strong>Receiver / Handler:</strong> ${escapeHtml(dsp.handler)} ${dsp.phone ? '(' + escapeHtml(dsp.phone) + ')' : ''}</div>
        <div><strong>Expected Return:</strong> ${escapeHtml(dsp.expectedReturn || 'N/A')}</div>
        <div><strong>Vehicle / Notes:</strong> ${escapeHtml(dsp.notes || 'N/A')}</div>
    </div>

    <table>
        <thead>
            <tr>
                <th style="width:40px; text-align:center;">#</th>
                <th>Asset Tag</th>
                <th>Equipment Name</th>
                <th>Category</th>
                <th>Serial No.</th>
                <th style="text-align:center;">Status</th>
            </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
    </table>

    <div class="sig-grid">
        <div class="sig-box"><strong>Storekeeper / IT</strong><small>Dispatched By</small></div>
        <div class="sig-box"><strong>${escapeHtml(dsp.handler)}</strong><small>Receiver / Driver Signature</small></div>
        <div class="sig-box"><strong>Security / Gate Check</strong><small>Verified Out / Verified In</small></div>
    </div>

    <div class="no-print" style="margin-top:28px; text-align:center;">
        <button onclick="window.print()" style="padding:10px 22px; background:#ec2028; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; font-size:14px;">🖨️ Print / Save Challan PDF</button>
    </div>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=920,height=760');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
    } else {
        alert('Popup blocked! Please allow popups to print the Delivery Challan.');
    }
};

// ================= QR & 1D CODE-128 BARCODE LABEL GENERATOR & BULK PRINTER =================
const CODE128_PATTERNS = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112'
];

function generateCode128SvgTag(rawText) {
    // Strip non-printable ASCII so Code-128B encoding is always 100% ISO-valid
    const text = String(rawText || 'ITEM').replace(/[^\x20-\x7E]/g, '').trim() || 'ITEM';
    const codes = [104]; // Start Code B
    let checksum = 104;
    for (let i = 0; i < text.length; i++) {
        const val = text.charCodeAt(i) - 32;
        codes.push(val);
        checksum += val * (i + 1);
    }
    codes.push(checksum % 103);
    codes.push(106); // Stop pattern

    const quiet = 10;
    let x = quiet;
    let rects = '';
    for (const c of codes) {
        const pat = CODE128_PATTERNS[c];
        for (let j = 0; j < pat.length; j++) {
            const w = parseInt(pat[j], 10);
            if (j % 2 === 0) {
                rects += `<rect x="${x}" y="0" width="${w}" height="46" fill="#000"/>`;
            }
            x += w;
        }
    }
    const totalW = x + quiet;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} 46" preserveAspectRatio="none" shape-rendering="crispEdges"><rect width="${totalW}" height="46" fill="#fff"/>${rects}</svg>`;
}

function generateQRCodeImgTag(text) {
    if (typeof qrcode === 'undefined') {
        return `<div style="width:68px;height:68px;border:1px solid #000;display:flex;align-items:center;justify-content:center;font-size:9px;">QR</div>`;
    }
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
}

window.printQRLabels = function(assetsList) {
    if (!assetsList || assetsList.length === 0) return;
    const cs = getCompanySettings();
    const shortBrand = (cs.shortName || 'IMS').toUpperCase();

    const labelsHtml = assetsList.map(asset => {
        const codeVal = asset.tag || asset.sku || asset.id;
        const qrSvg = generateQRCodeImgTag(codeVal);
        const bcSvg = generateCode128SvgTag(codeVal);
        return `
            <div class="qr-sticker">
                <div class="sticker-top">
                    <div class="qr-code-box">${qrSvg}</div>
                    <div class="qr-info">
                        <div class="qr-company">${escapeHtml(shortBrand)} ASSET TAG</div>
                        <div class="qr-tag">${escapeHtml(codeVal)}</div>
                        <div class="qr-name">${escapeHtml(asset.name)}</div>
                        <div class="qr-meta">${escapeHtml(asset.category || '')}${asset.serial ? ' • ' + escapeHtml(asset.serial) : (asset.location ? ' • ' + escapeHtml(asset.location) : '')}</div>
                    </div>
                </div>
                <div class="barcode-box">
                    ${bcSvg}
                    <div class="barcode-caption">${escapeHtml(codeVal)}</div>
                </div>
            </div>
        `;
    }).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(shortBrand)} Barcode &amp; QR Asset Labels (${assetsList.length})</title>
<style>
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 16px; color: #111827; background: #f3f4f6; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #111827; color: #fff; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; flex-wrap: wrap; }
    .toolbar-group { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .toolbar button { padding: 7px 12px; border: none; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 12.5px; }
    .btn-print { background: #ec2028; color: #fff; }
    .btn-mode { background: #374151; color: #fff; }
    .btn-mode.active { background: #06b6d4; color: #080c14; }
    .sep { width: 1px; height: 22px; background: #4b5563; margin: 0 4px; }

    /* Mode 1: A4 Sticker Sheet Grid (3 columns) */
    .sheet { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; background: #fff; padding: 14px; border-radius: 8px; }
    .qr-sticker { border: 1px dashed #9ca3af; border-radius: 6px; padding: 8px 10px; display: flex; flex-direction: column; justify-content: center; gap: 6px; background: #fff; page-break-inside: avoid; }
    .sticker-top { display: flex; align-items: center; gap: 10px; }
    .qr-code-box { width: 62px; height: 62px; flex-shrink: 0; }
    .qr-code-box svg { width: 100%; height: 100%; display: block; }
    .qr-info { min-width: 0; overflow: hidden; flex: 1; }
    .qr-company { font-size: 8px; font-weight: 800; color: #ec2028; letter-spacing: 0.8px; }
    .qr-tag { font-family: monospace; font-size: 13.5px; font-weight: 800; color: #111827; margin: 1px 0; }
    .qr-name { font-size: 11px; font-weight: 600; color: #1f2937; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .qr-meta { font-size: 9px; color: #6b7280; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }

    .barcode-box { width: 100%; text-align: center; padding-top: 2px; }
    .barcode-box svg { width: 100%; height: 34px; display: block; }
    .barcode-caption { font-family: monospace; font-size: 10px; font-weight: 700; letter-spacing: 1.5px; color: #111827; margin-top: 1px; }

    /* Format Visibility Modes: Default = Both, QR-Only, Barcode-Only */
    body.fmt-qr .barcode-box { display: none; }
    body.fmt-barcode .qr-code-box { display: none; }
    body.fmt-barcode .qr-info { text-align: center; }
    body.fmt-barcode .qr-tag { display: none; }
    body.fmt-barcode .barcode-box svg { height: 42px; }
    body.fmt-both .barcode-caption { display: none; }
    body.fmt-both .barcode-box svg { height: 26px; }
    body.fmt-both .qr-code-box { width: 48px; height: 48px; }

    /* Paper Mode 2: Thermal Label Printer (50mm x 30mm per sticker) */
    body.thermal-mode .sheet { display: block; background: transparent; padding: 0; }
    body.thermal-mode .qr-sticker { width: 50mm; height: 30mm; margin: 0 auto 8px; border: 1px solid #d1d5db; padding: 1.8mm 2mm; gap: 1.2mm; page-break-after: always; }
    body.thermal-mode .qr-code-box { width: 20mm; height: 20mm; }
    body.thermal-mode.fmt-both .qr-code-box { width: 13mm; height: 13mm; }
    body.thermal-mode .qr-tag { font-size: 10.5px; }
    body.thermal-mode .qr-name { font-size: 8.5px; }
    body.thermal-mode .qr-meta { font-size: 7.5px; }
    body.thermal-mode .barcode-box svg { height: 11mm; }
    body.thermal-mode.fmt-both .barcode-box svg { height: 8mm; }
    body.thermal-mode .barcode-caption { font-size: 8.5px; }

    @media print {
        body { padding: 0; background: #fff; }
        .toolbar { display: none; }
        .sheet { padding: 0; border-radius: 0; }
        body.thermal-mode .qr-sticker { margin: 0; border: none; }
    }
</style>
</head>
<body class="fmt-barcode">
    <div class="toolbar">
        <div><strong>${escapeHtml(shortBrand)} Asset Labels</strong> — ${assetsList.length} sticker(s)</div>
        <div class="toolbar-group">
            <button class="btn-mode active" id="f-bc" onclick="setFmt('fmt-barcode','f-bc')">▌▌▌ 1D Barcode</button>
            <button class="btn-mode" id="f-qr" onclick="setFmt('fmt-qr','f-qr')">📱 QR Code</button>
            <button class="btn-mode" id="f-both" onclick="setFmt('fmt-both','f-both')">📱 + ▌▌ Both</button>
            <span class="sep"></span>
            <button class="btn-mode active" id="m-a4" onclick="setPaper(false)">📄 A4 Sheet</button>
            <button class="btn-mode" id="m-th" onclick="setPaper(true)">🏷️ Thermal 50×30mm</button>
            <button class="btn-print" onclick="window.print()">🖨️ Print</button>
        </div>
    </div>
    <div class="sheet">${labelsHtml}</div>
    <script>
        function setFmt(cls, btnId) {
            document.body.classList.remove('fmt-barcode', 'fmt-qr', 'fmt-both');
            document.body.classList.add(cls);
            ['f-bc','f-qr','f-both'].forEach(id => document.getElementById(id).classList.toggle('active', id === btnId));
        }
        function setPaper(isThermal) {
            document.body.classList.toggle('thermal-mode', isThermal);
            document.getElementById('m-a4').classList.toggle('active', !isThermal);
            document.getElementById('m-th').classList.toggle('active', isThermal);
        }
    </script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=980,height=780');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
    } else {
        alert('Popup blocked! Please allow popups for this site to print Barcode/QR labels.');
    }
};


// =========================================================================
// STAGE 3: WHITE-LABEL BRANDING, MULTI-USER RBAC & BULK QUANTITY STOCK
// =========================================================================

// ================= 1. WHITE-LABEL COMPANY BRANDING =================
function applyCompanyBranding() {
    const cs = getCompanySettings();
    const shortName = cs.shortName || 'IMS';
    const companyName = cs.companyName || 'Integrated Marketing Services Ltd.';
    const subtitle = cs.subtitle || 'IT Asset & Storage Inventory';

    document.title = `${shortName} — ${subtitle}`;

    const loginTitle = document.getElementById('login-brand-title');
    const loginComp = document.getElementById('login-company-name');
    const headerTitle = document.getElementById('header-brand-title');
    const headerComp = document.getElementById('header-company-name');
    const footerEl = document.getElementById('footer-company-text');

    if (loginTitle) loginTitle.textContent = `${shortName} Asset Manager`;
    if (loginComp) loginComp.textContent = companyName;
    if (headerTitle) headerTitle.textContent = `${shortName} Asset Manager`;
    if (headerComp) headerComp.textContent = companyName;
    if (footerEl) footerEl.textContent = `${shortName} ${subtitle} © ${new Date().getFullYear()} • ${companyName}`;
    applyCustomLogo(getActiveLogoSrc(false));
    if (typeof syncMobileShellUI === 'function') syncMobileShellUI();
}

function populateBrandingForm() {
    const cs = getCompanySettings();
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    setVal('brand-company-name', cs.companyName);
    setVal('brand-short-name', cs.shortName);
    setVal('brand-subtitle', cs.subtitle);
    setVal('brand-address', cs.address);
    setVal('brand-phone', cs.phone);

    const preview = document.getElementById('brand-logo-preview');
    if (preview) preview.src = getActiveLogoSrc(false);
    const logoStatus = document.getElementById('brand-logo-status');
    if (logoStatus) {
        if (cs.logoDataUrl || localStorage.getItem('ims_custom_logo')) {
            logoStatus.textContent = 'Custom company logo active ✓ (synced across devices)';
            logoStatus.style.color = 'var(--color-success)';
        } else {
            logoStatus.textContent = 'PNG, JPG, SVG or WebP (max 500KB) • Syncs across all devices';
            logoStatus.style.color = 'var(--text-muted)';
        }
    }

    const curSel = document.getElementById('brand-currency');
    if (curSel) {
        const pair = `${cs.currencySymbol || '৳'}|${cs.currencyLocale || 'en-IN'}`;
        if ([...curSel.options].some(o => o.value === pair)) {
            curSel.value = pair;
        }
    }
}

async function handleBrandingSubmit(e) {
    e.preventDefault();
    if (!state.isAdmin) return;

    const curRaw = (document.getElementById('brand-currency')?.value || '৳|en-IN').split('|');
    const updated = {
        companyName: (document.getElementById('brand-company-name')?.value || '').trim() || 'Integrated Marketing Services Ltd.',
        shortName: (document.getElementById('brand-short-name')?.value || '').trim() || 'IMS',
        subtitle: (document.getElementById('brand-subtitle')?.value || '').trim() || 'IT Asset & Storage Inventory',
        currencySymbol: curRaw[0] || '৳',
        currencyLocale: curRaw[1] || 'en-IN',
        address: (document.getElementById('brand-address')?.value || '').trim(),
        phone: (document.getElementById('brand-phone')?.value || '').trim()
    };

    state.companySettings = Object.assign({}, getCompanySettings(), updated);
    applyCompanyBranding();
    saveStateLocally();
    renderAll();

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            const res = await fetch('/api/settings/company', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(state.companySettings)
            });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save branding');
            alert('✅ White-Label Company Branding saved to server!');
            return;
        } catch (err) {
            alert('Saved locally, but server sync failed: ' + err.message);
            return;
        }
    }
    alert('✅ White-Label Company Branding updated!');
}

// ================= 2. MULTI-USER ACCOUNTS & ROLES (ADMIN) =================
let cachedTeamUsers = [];

async function loadTeamUsers() {
    const container = document.getElementById('users-list-container');
    if (!container) return;
    if (!window.IMS_NEON_ACTIVE || !state.authToken) {
        container.innerHTML = `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px;">Connect to Cloud or Local Office Server to manage multi-user accounts.</div>`;
        return;
    }
    try {
        const res = await fetch('/api/users', { headers: getAuthHeaders() });
        const data = await res.json();
        if (res.ok && data.success && Array.isArray(data.users)) {
            cachedTeamUsers = data.users;
            renderTeamUsers();
        }
    } catch (e) {
        container.innerHTML = `<div style="font-size:12px; color:var(--color-danger); text-align:center; padding:12px;">Could not load users: ${escapeHtml(e.message)}</div>`;
    }
}

function renderTeamUsers() {
    const container = document.getElementById('users-list-container');
    if (!container) return;
    if (cachedTeamUsers.length === 0) {
        container.innerHTML = `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px;">No user accounts found.</div>`;
        return;
    }
    container.innerHTML = '';
    cachedTeamUsers.forEach(u => {
        const row = document.createElement('div');
        row.className = 'user-account-row';
        const roleCls = u.role === 'admin' ? 'role-pill-admin' : (u.role === 'storekeeper' ? 'role-pill-storekeeper' : 'role-pill-viewer');
        const safeId = escapeHtml(u.id);
        const safeName = escapeHtml(u.fullName);
        const safeUser = escapeHtml(u.username);
        const isSelf = state.currentUser && state.currentUser.id === u.id;

        row.innerHTML = `
            <div style="min-width: 0;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                    <strong style="font-size:13px; color:var(--text-primary);">${safeName}</strong>
                    <span style="font-size:11.5px; color:var(--text-muted); font-family:monospace;">@${safeUser}</span>
                    <span class="role-pill ${roleCls}">${escapeHtml(u.role)}</span>
                    ${!u.active ? '<span class="warranty-badge warranty-expired">Disabled</span>' : ''}
                    ${isSelf ? '<span style="font-size:10.5px; color:var(--color-success); font-weight:600;">(You)</span>' : ''}
                </div>
            </div>
            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                <select class="select-filter" style="padding:3px 6px; font-size:11px; height:auto;" onchange="changeTeamUserRole('${safeId}', this.value)" ${isSelf ? 'disabled' : ''}>
                    <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
                    <option value="storekeeper" ${u.role === 'storekeeper' ? 'selected' : ''}>Storekeeper</option>
                    <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>Viewer</option>
                </select>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 7px; font-size:11px;" onclick="resetTeamUserPassword('${safeId}', '${safeUser}')" title="Reset Password">🔑</button>
                ${!isSelf ? `<button type="button" class="btn btn-secondary btn-sm" style="padding:3px 7px; font-size:11px;" onclick="toggleTeamUserActive('${safeId}', ${!u.active})">${u.active ? 'Disable' : 'Enable'}</button>` : ''}
                ${!isSelf ? `<button type="button" class="btn btn-danger btn-sm" style="padding:3px 7px; font-size:11px;" onclick="deleteTeamUser('${safeId}', '${safeUser}')">✕</button>` : ''}
            </div>
        `;
        container.appendChild(row);
    });
}

async function handleCreateUser(e) {
    e.preventDefault();
    if (!state.isAdmin) return;
    if (!window.IMS_NEON_ACTIVE || !state.authToken) {
        alert('Connect to Cloud or Local Office Server to create user accounts.');
        return;
    }

    const fullName = document.getElementById('new-user-fullname').value.trim();
    const username = document.getElementById('new-user-username').value.trim().toLowerCase();
    const password = document.getElementById('new-user-password').value;
    const role = document.getElementById('new-user-role').value;

    try {
        const res = await fetch('/api/users', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ fullName, username, password, role })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Failed to create user.');
            return;
        }
        document.getElementById('create-user-form').reset();
        await loadTeamUsers();
        alert(`✅ User "${fullName}" (@${username}) created as ${role.toUpperCase()}!`);
    } catch (err) {
        alert('Error creating user: ' + err.message);
    }
}

window.changeTeamUserRole = async function(id, newRole) {
    if (!state.isAdmin) return;
    try {
        const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify({ role: newRole })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Could not update role.');
        }
        await loadTeamUsers();
    } catch (err) {
        alert('Error updating role: ' + err.message);
    }
};

window.toggleTeamUserActive = async function(id, nextActive) {
    if (!state.isAdmin) return;
    try {
        const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify({ active: nextActive })
        });
        const data = await res.json();
        if (!res.ok || !data.success) alert(data.error || 'Could not update status.');
        await loadTeamUsers();
    } catch (err) {
        alert('Error updating user: ' + err.message);
    }
};

window.resetTeamUserPassword = async function(id, username) {
    if (!state.isAdmin) return;
    const nextPwd = prompt(`Enter new password for @${username} (minimum 4 characters):`);
    if (nextPwd === null) return;
    if (nextPwd.trim().length < 4) {
        alert('Password must be at least 4 characters long.');
        return;
    }
    try {
        const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify({ password: nextPwd.trim() })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Password reset failed.');
            return;
        }
        alert(`✅ Password reset for @${username}.`);
    } catch (err) {
        alert('Error resetting password: ' + err.message);
    }
};

window.deleteTeamUser = async function(id, username) {
    if (!state.isAdmin) return;
    if (!confirm(`Permanently delete user account @${username}?`)) return;
    try {
        const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Could not delete user.');
            return;
        }
        await loadTeamUsers();
    } catch (err) {
        alert('Error deleting user: ' + err.message);
    }
};

// ================= PLATFORM SUPER-ADMIN: REGISTERED COMPANIES DIRECTORY =================
function isPlatformAdmin() {
    if (!state.isAdmin) return false;
    const comp = state.company || {};
    return comp.id === 'default' || String(comp.slug || '').toLowerCase() === 'ims';
}

async function loadRegisteredCompanies() {
    const card = document.getElementById('platform-companies-card');
    const listEl = document.getElementById('platform-companies-list');
    const countEl = document.getElementById('platform-companies-count');
    if (!card || !listEl) return;

    if (!isPlatformAdmin()) {
        card.style.display = 'none';
        return;
    }

    card.style.display = 'block';
    listEl.innerHTML = '<div style="font-size:13px; color:var(--text-muted); padding:12px; text-align:center;">Loading registered companies...</div>';

    try {
        const res = await fetch('/api/admin/companies', { headers: getAuthHeaders() });
        const data = await res.json();
        if (!res.ok || !data.success) {
            listEl.innerHTML = `<div style="font-size:12.5px; color:var(--color-danger); padding:10px;">${escapeHtml(data.error || 'Could not load companies.')}</div>`;
            return;
        }
        const companies = data.companies || [];
        if (countEl) countEl.textContent = `${companies.length} ${companies.length === 1 ? 'Company' : 'Companies'}`;
        renderRegisteredCompanies(companies);
    } catch (err) {
        listEl.innerHTML = `<div style="font-size:12.5px; color:var(--color-danger); padding:10px;">Network error: ${escapeHtml(err.message)}</div>`;
    }
}

function renderRegisteredCompanies(companies) {
    const listEl = document.getElementById('platform-companies-list');
    if (!listEl) return;

    if (!companies || companies.length === 0) {
        listEl.innerHTML = '<div style="font-size:13px; color:var(--text-muted); padding:12px; text-align:center;">No companies registered yet.</div>';
        return;
    }

    listEl.innerHTML = companies.map(c => {
        const createdText = c.createdAt ? new Date(c.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Default';
        const safeId = escapeHtml(c.id).replace(/'/g, "\\'");
        const safeSlug = escapeHtml(c.slug).replace(/'/g, "\\'");
        const safeName = escapeHtml(c.name).replace(/'/g, "\\'");
        const safeAdminUser = escapeHtml(c.adminUsername || 'admin').replace(/'/g, "\\'");
        const defaultBadge = c.isDefault
            ? '<span class="status-badge status-available" style="font-size:10px; padding:2px 7px;">Main Workspace</span>'
            : '<span class="status-badge status-assigned" style="font-size:10px; padding:2px 7px;">Client Workspace</span>';
        const resetPwdBtn = c.isDefault
            ? ''
            : `<button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px;" onclick="resetCompanyAdminPassword('${safeId}', '${safeSlug}', '${safeName}', '${safeAdminUser}')">🔑 Reset Password</button>`;
        const deleteBtn = c.isDefault
            ? ''
            : `<button type="button" class="btn btn-danger-outline btn-sm" style="padding:4px 9px; font-size:11px;" onclick="deleteCompanyWorkspace('${safeId}', '${safeSlug}', '${safeName}')">🗑️ Delete</button>`;

        return `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; background:var(--bg-input); border:1px solid var(--border-color); border-radius:var(--radius-md); padding:12px 14px;">
                <div style="display:flex; flex-direction:column; gap:4px; min-width:200px; flex:1;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <strong style="font-size:14px; color:var(--text-primary);">${escapeHtml(c.name)}</strong>
                        ${defaultBadge}
                    </div>
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:12px; color:var(--text-secondary);">
                        <span>Code: <code style="background:rgba(236,32,40,0.12); color:var(--color-primary); padding:1px 6px; border-radius:4px; font-weight:700;">${escapeHtml(c.slug)}</code></span>
                        <span>Admin: <strong>${escapeHtml(c.adminUsername || 'admin')}</strong>${c.adminName ? ` (${escapeHtml(c.adminName)})` : ''}</span>
                        <span>Created: ${escapeHtml(createdText)}</span>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span class="asset-tag-pill" style="font-size:11px; padding:3px 8px;">👥 ${c.userCount} Users</span>
                    <span class="asset-tag-pill" style="font-size:11px; padding:3px 8px;">💻 ${c.assetCount} Assets</span>
                    <span class="asset-tag-pill" style="font-size:11px; padding:3px 8px;">📦 ${c.bulkCount} Bulk</span>
                    <span class="asset-tag-pill" style="font-size:11px; padding:3px 8px;">🚚 ${c.dispatchCount} Dispatches</span>
                    ${resetPwdBtn}
                    ${deleteBtn}
                </div>
            </div>
        `;
    }).join('');
}

window.resetCompanyAdminPassword = async function(companyId, companySlug, companyName, adminUsername) {
    if (!isPlatformAdmin()) return;
    const nextPwd = prompt(
        `🔑 Reset Admin Password for "${companyName}"\n\nWorkspace Code: ${companySlug}\nAdmin Username: ${adminUsername}\n\nEnter a new temporary password (minimum 4 characters):`
    );
    if (nextPwd === null) return;
    if (nextPwd.trim().length < 4) {
        alert('Temporary password must be at least 4 characters.');
        return;
    }

    try {
        const res = await fetch(`/api/admin/companies/${encodeURIComponent(companyId)}/reset-admin-password`, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ newPassword: nextPwd.trim() })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Could not reset admin password.');
            return;
        }
        alert(
            `✅ Admin password reset successfully!\n\nShare these login details with the company:\n• Workspace Code: ${data.companySlug}\n• Username: ${data.adminUsername}\n• Temporary Password: ${nextPwd.trim()}\n\n(Ask them to change it inside Settings after signing in.)`
        );
        await loadRegisteredCompanies();
    } catch (err) {
        alert('Error resetting admin password: ' + err.message);
    }
};

window.deleteCompanyWorkspace = async function(companyId, companySlug, companyName) {
    if (!isPlatformAdmin()) return;
    const typed = prompt(
        `⚠️ PERMANENT DELETE WARNING!\n\nThis will permanently delete "${companyName}" (code: ${companySlug}) and ALL of its users, assets, bills, bulk stock, and logs.\n\nType the Workspace Code "${companySlug}" below to confirm:`
    );
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== String(companySlug).toLowerCase()) {
        alert('Workspace Code did not match. Deletion cancelled.');
        return;
    }

    try {
        const res = await fetch(`/api/admin/companies/${encodeURIComponent(companyId)}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.error || 'Could not delete workspace.');
            return;
        }
        alert(`✅ Workspace "${companyName}" (${companySlug}) has been permanently deleted.`);
        await loadRegisteredCompanies();
    } catch (err) {
        alert('Error deleting workspace: ' + err.message);
    }
};

// ================= 3. BULK / QUANTITY CONSUMABLE STOCK ENGINE =================
function generateNextBulkSku() {
    let highest = 0;
    (state.bulkStock || []).forEach(b => {
        const m = String(b.sku || '').toUpperCase().match(/^BLK-(\d+)$/);
        if (m) {
            const n = parseInt(m[1], 10);
            if (n > highest) highest = n;
        }
    });
    return `BLK-${String(highest + 1).padStart(3, '0')}`;
}

function getFilteredBulkItems() {
    const q = (document.getElementById('bulk-search-input')?.value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('bulk-filter-status')?.value || 'all';
    const items = Array.isArray(state.bulkStock) ? state.bulkStock : [];

    return items.filter(item => {
        if (q) {
            const hay = `${item.sku || ''} ${item.name || ''} ${item.category || ''} ${item.location || ''} ${item.notes || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        if (statusFilter === 'low' && Number(item.availableQty) > Number(item.minAlert || 0)) return false;
        if (statusFilter === 'out' && Number(item.outQty || 0) <= 0) return false;
        return true;
    });
}

function renderBulkStockTab() {
    const tbody = document.getElementById('bulk-stock-tbody');
    const emptyState = document.getElementById('bulk-empty-state');
    if (!tbody) return;

    const allItems = Array.isArray(state.bulkStock) ? state.bulkStock : [];
    const totalAvail = allItems.reduce((s, i) => s + (Number(i.availableQty) || 0), 0);
    const totalOut = allItems.reduce((s, i) => s + (Number(i.outQty) || 0), 0);
    const lowCount = allItems.filter(i => Number(i.availableQty) <= Number(i.minAlert || 0)).length;

    const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
    setT('bulk-kpi-skus', allItems.length);
    setT('bulk-kpi-available', totalAvail.toLocaleString());
    setT('bulk-kpi-out', totalOut.toLocaleString());
    setT('bulk-kpi-low', lowCount);

    const filtered = getFilteredBulkItems();
    tbody.innerHTML = '';

    if (filtered.length === 0) {
        if (emptyState) emptyState.style.display = 'block';
        return;
    }
    if (emptyState) emptyState.style.display = 'none';

    filtered.forEach(item => {
        const isLow = Number(item.availableQty) <= Number(item.minAlert || 0);
        const safeId = escapeHtml(item.id);
        const unit = escapeHtml(item.unit || 'pcs');
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><span class="asset-tag-pill">${escapeHtml(item.sku)}</span></td>
            <td>
                <div style="font-weight: 600; color: var(--text-primary);">${escapeHtml(item.name)}</div>
                <div style="font-size: 11.5px; color: var(--text-secondary);">${escapeHtml(item.category || 'General')}${item.unitCost > 0 ? ' • ' + formatTaka(item.unitCost) + '/' + unit : ''}</div>
            </td>
            <td style="font-size: 12.5px; color: var(--text-secondary);">${escapeHtml(item.location || 'Storage Room')}</td>
            <td><strong style="color: ${isLow ? 'var(--color-danger)' : 'var(--color-success)'}; font-size: 14px;">${Number(item.availableQty)}</strong> <small style="color:var(--text-muted);">${unit}</small></td>
            <td><strong style="color: ${Number(item.outQty) > 0 ? '#0284c7' : 'var(--text-muted)'};">${Number(item.outQty || 0)}</strong> <small style="color:var(--text-muted);">${unit}</small></td>
            <td><strong>${Number(item.totalQty)}</strong> <small style="color:var(--text-muted);">${unit}</small></td>
            <td>
                ${isLow
                    ? `<span class="warranty-badge warranty-expired">Low (≤${Number(item.minAlert || 0)})</span>`
                    : `<span class="warranty-badge warranty-active">In Stock</span>`}
            </td>
            <td style="text-align: right;">
                <div class="bulk-action-cluster">
                    ${state.canOperate ? `
                        <button type="button" class="btn btn-secondary btn-sm" onclick="openBulkAdjustModal('${safeId}', 'in')" title="Add incoming stock">+ In</button>
                        <button type="button" class="btn btn-primary btn-sm" onclick="openBulkAdjustModal('${safeId}', 'out')" title="Issue to event/staff">📤 Out</button>
                        ${Number(item.outQty) > 0 ? `<button type="button" class="btn btn-secondary btn-sm" onclick="openBulkAdjustModal('${safeId}', 'return')" title="Return back to storage">📥 Return</button>` : ''}
                        <button type="button" class="btn btn-secondary btn-sm" onclick="openBulkItemModal('${safeId}')" title="Edit item">✏️</button>
                    ` : ''}
                    <button type="button" class="btn btn-secondary btn-sm" onclick="printSingleBulkQR('${safeId}')" title="Print Bin QR Sticker">🏷️</button>
                    ${state.isAdmin ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteBulkItem('${safeId}')" title="Delete bulk item">✕</button>` : ''}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

window.openBulkItemModal = function(itemId = null) {
    if (!state.canOperate) return;
    const form = document.getElementById('bulk-item-form');
    if (form) form.reset();

    const idField = document.getElementById('bulk-form-id');
    const titleEl = document.getElementById('bulk-item-modal-title');
    const qtyField = document.getElementById('bulk-qty');

    if (itemId) {
        const item = (state.bulkStock || []).find(b => b.id === itemId);
        if (!item) return;
        idField.value = item.id;
        titleEl.textContent = `Edit Bulk Item — ${item.sku}`;
        document.getElementById('bulk-sku').value = item.sku || '';
        document.getElementById('bulk-category').value = item.category || '';
        document.getElementById('bulk-name').value = item.name || '';
        document.getElementById('bulk-unit').value = item.unit || 'pcs';
        document.getElementById('bulk-location').value = item.location || '';
        qtyField.value = item.totalQty || 0;
        document.getElementById('bulk-min-alert').value = item.minAlert || 5;
        document.getElementById('bulk-unit-cost').value = item.unitCost || 0;
        document.getElementById('bulk-notes').value = item.notes || '';
    } else {
        idField.value = '';
        titleEl.textContent = 'Add Bulk / Quantity Stock Item';
        document.getElementById('bulk-sku').value = generateNextBulkSku();
        document.getElementById('bulk-unit').value = 'pcs';
        qtyField.value = 10;
        document.getElementById('bulk-min-alert').value = 5;
    }
    openModal('bulk-item-modal');
};

async function handleBulkItemSubmit(e) {
    e.preventDefault();
    if (!state.canOperate) return;
    if (!Array.isArray(state.bulkStock)) state.bulkStock = [];

    const editId = document.getElementById('bulk-form-id').value;
    const sku = document.getElementById('bulk-sku').value.trim().toUpperCase();
    const name = document.getElementById('bulk-name').value.trim();
    const category = document.getElementById('bulk-category').value.trim();
    const unit = document.getElementById('bulk-unit').value;
    const location = document.getElementById('bulk-location').value.trim();
    const totalQty = Math.max(0, parseInt(document.getElementById('bulk-qty').value, 10) || 0);
    const minAlert = Math.max(0, parseInt(document.getElementById('bulk-min-alert').value, 10) || 0);
    const unitCost = Math.max(0, parseFloat(document.getElementById('bulk-unit-cost').value) || 0);
    const notes = document.getElementById('bulk-notes').value.trim();

    let record;
    if (editId) {
        record = state.bulkStock.find(b => b.id === editId);
        if (!record) return;
        const outQty = Math.min(Number(record.outQty || 0), totalQty);
        Object.assign(record, {
            sku, name, category, unit, location,
            totalQty,
            outQty,
            availableQty: Math.max(0, totalQty - outQty),
            minAlert, unitCost, notes,
            updatedAt: new Date().toISOString()
        });
    } else {
        if (state.bulkStock.some(b => (b.sku || '').toUpperCase() === sku)) {
            alert(`Bulk SKU "${sku}" already exists.`);
            return;
        }
        record = {
            id: 'BLK-' + Date.now(),
            sku, name, category, unit, location,
            totalQty,
            availableQty: totalQty,
            outQty: 0,
            minAlert, unitCost, notes,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        state.bulkStock.unshift(record);
        logTransaction('Bulk Stock', sku, `${name} (${totalQty} ${unit})`, `Registered new bulk quantity item at ${location || 'Storage'}.`);
    }

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            await fetch('/api/records/bulkStock/upsert', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(record)
            });
        } catch (err) {
            console.warn('[Bulk Upsert] Falling back to sync:', err);
        }
    }

    closeModal('bulk-item-modal');
    saveState();
    renderAll();
}

window.openBulkAdjustModal = function(itemId, action) {
    if (!state.canOperate) return;
    const item = (state.bulkStock || []).find(b => b.id === itemId);
    if (!item) return;

    const titles = {
        in: `➕ Stock In — ${item.sku}`,
        out: `📤 Issue Out from Storage — ${item.sku}`,
        return: `📥 Return to Storage — ${item.sku}`,
        damaged: `⚠️ Write-Off / Consumed — ${item.sku}`
    };

    document.getElementById('bulk-adjust-form').reset();
    document.getElementById('bulk-adjust-id').value = item.id;
    document.getElementById('bulk-adjust-action').value = action;
    document.getElementById('bulk-adjust-title').textContent = titles[action] || 'Adjust Stock';
    document.getElementById('bulk-adjust-summary').innerHTML =
        `<strong>${escapeHtml(item.name)}</strong> • Available: <strong>${item.availableQty} ${escapeHtml(item.unit || 'pcs')}</strong> • Out: <strong>${item.outQty || 0}</strong>`;

    const qtyInput = document.getElementById('bulk-adjust-qty');
    qtyInput.value = 1;
    if (action === 'out') qtyInput.max = item.availableQty;
    else if (action === 'return') qtyInput.max = item.outQty || item.totalQty;
    else qtyInput.removeAttribute('max');

    openModal('bulk-adjust-modal');
    setTimeout(() => qtyInput.focus(), 100);
};

async function handleBulkAdjustSubmit(e) {
    e.preventDefault();
    if (!state.canOperate) return;

    const id = document.getElementById('bulk-adjust-id').value;
    const action = document.getElementById('bulk-adjust-action').value;
    const quantity = parseInt(document.getElementById('bulk-adjust-qty').value, 10);
    const eventName = document.getElementById('bulk-adjust-event').value.trim();
    const handler = document.getElementById('bulk-adjust-handler').value.trim();
    const notes = document.getElementById('bulk-adjust-notes').value.trim();

    if (!Number.isFinite(quantity) || quantity <= 0) {
        alert('Please enter a valid positive quantity.');
        return;
    }

    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            const res = await fetch('/api/bulk/adjust', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ id, action, quantity, eventName, handler, notes })
            });
            const result = await res.json();
            if (!res.ok || !result.success) {
                alert(result.error || 'Could not update bulk stock.');
                return;
            }
            const idx = state.bulkStock.findIndex(b => b.id === id);
            if (idx >= 0) state.bulkStock[idx] = result.item;
            if (result.transaction) state.transactions.unshift(result.transaction);
            saveStateLocally();
        } catch (err) {
            alert('Network error adjusting stock: ' + err.message);
            return;
        }
    } else {
        const item = (state.bulkStock || []).find(b => b.id === id);
        if (!item) return;
        if (action === 'in') {
            item.totalQty = (Number(item.totalQty) || 0) + quantity;
            item.availableQty = (Number(item.availableQty) || 0) + quantity;
        } else if (action === 'out') {
            if (quantity > Number(item.availableQty)) {
                alert(`Only ${item.availableQty} available in storage.`);
                return;
            }
            item.availableQty -= quantity;
            item.outQty = (Number(item.outQty) || 0) + quantity;
        } else if (action === 'return') {
            const ret = Math.min(quantity, Number(item.outQty) || quantity);
            item.outQty = Math.max(0, (Number(item.outQty) || 0) - ret);
            item.availableQty = Math.min(item.totalQty, (Number(item.availableQty) || 0) + ret);
        }
        logTransaction(action === 'return' ? 'Return' : 'Bulk Stock', item.sku, `${item.name} (${quantity} ${item.unit || 'pcs'})`, `${action.toUpperCase()} ${quantity}${eventName ? ' • ' + eventName : ''}${handler ? ' • ' + handler : ''}`);
        saveState();
    }

    playScanBeep(true);
    closeModal('bulk-adjust-modal');
    renderAll();
}

window.deleteBulkItem = async function(itemId) {
    if (!state.isAdmin) return;
    const item = (state.bulkStock || []).find(b => b.id === itemId);
    if (!item) return;
    if (!confirm(`Delete bulk item ${item.sku} (${item.name})?`)) return;

    state.bulkStock = state.bulkStock.filter(b => b.id !== itemId);
    if (window.IMS_NEON_ACTIVE && state.authToken) {
        try {
            await fetch(`/api/records/bulkStock/${encodeURIComponent(itemId)}`, {
                method: 'DELETE',
                headers: getAuthHeaders()
            });
        } catch {}
    }
    saveState();
    renderAll();
};

window.printSingleBulkQR = function(itemId) {
    const item = (state.bulkStock || []).find(b => b.id === itemId);
    if (item) printQRLabels([item]);
};

function exportBulkStockToCSV() {
    const list = getFilteredBulkItems();
    if (list.length === 0) {
        alert('No bulk stock items to export.');
        return;
    }
    const headers = ['SKU', 'Item Name', 'Category', 'Unit', 'Bin/Rack', 'Available Qty', 'Out Qty', 'Total Qty', 'Min Alert', 'Unit Cost', 'Notes'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [headers.join(',')];
    list.forEach(i => {
        rows.push([
            esc(i.sku), esc(i.name), esc(i.category), esc(i.unit), esc(i.location),
            i.availableQty, i.outQty || 0, i.totalQty, i.minAlert || 0, i.unitCost || 0, esc(i.notes)
        ].join(','));
    });
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bulk_stock_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ================= STAGE 3 EVENT WIRING =================
function setupStage3EventListeners() {
    const brandForm = document.getElementById('company-branding-form');
    if (brandForm) brandForm.addEventListener('submit', handleBrandingSubmit);

    const brandLogoInput = document.getElementById('brand-logo-file-input');
    if (brandLogoInput) brandLogoInput.addEventListener('change', handleLogoUpload);

    const brandLogoReset = document.getElementById('btn-brand-logo-reset');
    if (brandLogoReset) brandLogoReset.addEventListener('click', resetCompanyLogo);

    const createUserForm = document.getElementById('create-user-form');
    if (createUserForm) createUserForm.addEventListener('submit', handleCreateUser);

    const refreshCompaniesBtn = document.getElementById('btn-refresh-companies');
    if (refreshCompaniesBtn) refreshCompaniesBtn.addEventListener('click', loadRegisteredCompanies);

    const bulkAddBtn = document.getElementById('btn-add-bulk-item');
    if (bulkAddBtn) bulkAddBtn.addEventListener('click', () => openBulkItemModal());

    const bulkForm = document.getElementById('bulk-item-form');
    if (bulkForm) bulkForm.addEventListener('submit', handleBulkItemSubmit);

    const bulkAdjForm = document.getElementById('bulk-adjust-form');
    if (bulkAdjForm) bulkAdjForm.addEventListener('submit', handleBulkAdjustSubmit);

    const bulkSearch = document.getElementById('bulk-search-input');
    if (bulkSearch) bulkSearch.addEventListener('input', renderBulkStockTab);

    const bulkFilter = document.getElementById('bulk-filter-status');
    if (bulkFilter) bulkFilter.addEventListener('change', renderBulkStockTab);

    const bulkExportBtn = document.getElementById('export-bulk-csv-btn');
    if (bulkExportBtn) bulkExportBtn.addEventListener('click', exportBulkStockToCSV);

    const bulkQrBtn = document.getElementById('print-bulk-stock-qr-btn');
    if (bulkQrBtn) {
        bulkQrBtn.addEventListener('click', () => {
            const list = getFilteredBulkItems();
            if (list.length === 0) { alert('No bulk items to print QR stickers.'); return; }
            printQRLabels(list);
        });
    }

    const lowBulkPill = document.getElementById('pill-low-bulk-stock');
    if (lowBulkPill) {
        lowBulkPill.addEventListener('click', () => {
            const sel = document.getElementById('bulk-filter-status');
            if (sel) sel.value = 'low';
            switchTab('bulk-stock-tab');
        });
    }

    const desktopServerBtn = document.getElementById('btn-desktop-server-mode');
    if (desktopServerBtn) {
        desktopServerBtn.addEventListener('click', () => {
            if (window.imsDesktop && typeof window.imsDesktop.openSettings === 'function') {
                window.imsDesktop.openSettings();
            }
        });
    }

    setupStage4Features();
}


// =========================================================================
// STAGE 4: OFFLINE PWA SERVICE WORKER, 1-TAP INSTALL & MULTI-COMPANY SIGNUP
// =========================================================================
let deferredPwaPrompt = null;

function setupStage4Features() {
    // 1. Register Offline-Ready PWA Service Worker
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('/sw.js').catch((err) => {
            console.warn('[PWA] Service Worker registration skipped:', err.message);
        });
    }

    // 2. 1-Tap Install App Button (Android Chrome / Desktop Edge & Chrome)
    const installBtn = document.getElementById('btn-pwa-install');
    const mobileInstallBtn = document.getElementById('btn-mobile-install');
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPwaPrompt = e;
        if (installBtn && !window.imsDesktop) installBtn.style.display = 'inline-flex';
        if (mobileInstallBtn && !window.imsDesktop) mobileInstallBtn.style.display = 'flex';
    });
    const triggerInstall = async () => {
        if (!deferredPwaPrompt) return;
        deferredPwaPrompt.prompt();
        await deferredPwaPrompt.userChoice;
        deferredPwaPrompt = null;
        if (installBtn) installBtn.style.display = 'none';
        if (mobileInstallBtn) mobileInstallBtn.style.display = 'none';
    };
    if (installBtn) installBtn.addEventListener('click', triggerInstall);
    if (mobileInstallBtn) mobileInstallBtn.addEventListener('click', () => { closeMobileDrawer(); triggerInstall(); });
    window.addEventListener('appinstalled', () => {
        deferredPwaPrompt = null;
        if (installBtn) installBtn.style.display = 'none';
        if (mobileInstallBtn) mobileInstallBtn.style.display = 'none';
    });

    setupMobileShell();

    // 3. Multi-Company Login Workspace Code + Live Branding Preview
    const companyCodeInput = document.getElementById('login-company-code');
    if (companyCodeInput) {
        const savedSlug = localStorage.getItem('ims_company_slug') || 'ims';
        companyCodeInput.value = savedSlug;

        companyCodeInput.addEventListener('change', async () => {
            const slug = companyCodeInput.value.trim().toLowerCase() || 'ims';
            try {
                const res = await fetch(`/api/branding?company=${encodeURIComponent(slug)}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.companySettings) {
                        state.companySettings = Object.assign({}, getCompanySettings(), data.companySettings);
                        applyCompanyBranding();
                    }
                }
            } catch {}
        });
    }

    // 4. Register New Company Workspace Modal
    const openRegBtn = document.getElementById('btn-open-register-company');
    if (openRegBtn) {
        openRegBtn.addEventListener('click', () => {
            const form = document.getElementById('register-company-form');
            const errBox = document.getElementById('reg-company-error');
            if (form) form.reset();
            if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
            openModal('register-company-modal');
        });
    }

    const regForm = document.getElementById('register-company-form');
    if (regForm) {
        regForm.addEventListener('submit', handleRegisterCompanySubmit);
    }
}

async function handleRegisterCompanySubmit(e) {
    e.preventDefault();
    const errBox = document.getElementById('reg-company-error');
    const submitBtn = document.getElementById('btn-reg-company-submit');
    if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }

    const companyName = document.getElementById('reg-company-name').value.trim();
    const companyCode = document.getElementById('reg-company-code').value.trim().toLowerCase();
    const shortName = document.getElementById('reg-short-name').value.trim();
    const curRaw = (document.getElementById('reg-currency').value || '৳|en-IN').split('|');
    const adminName = document.getElementById('reg-admin-name').value.trim();
    const adminUsername = document.getElementById('reg-admin-username').value.trim().toLowerCase();
    const adminPassword = document.getElementById('reg-admin-password').value;

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating workspace...';
    }

    try {
        const res = await fetch('/api/companies/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                companyName,
                companyCode,
                shortName,
                currencySymbol: curRaw[0] || '৳',
                currencyLocale: curRaw[1] || 'en-IN',
                adminName,
                adminUsername,
                adminPassword
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            if (errBox) {
                errBox.textContent = data.error || 'Could not create workspace.';
                errBox.style.display = 'block';
            }
            return;
        }

        // Clear any previous workspace cache before entering the brand-new isolated workspace
        state.assets = [];
        state.vendors = [];
        state.employees = [];
        state.maintenance = [];
        state.transactions = [];
        state.dispatches = [];
        state.bulkStock = [];
        localStorage.removeItem('ims_custom_logo');
        saveStateLocally();

        state.authToken = data.token;
        localStorage.setItem('ims_auth_token', data.token);
        localStorage.setItem('ims_company_slug', data.company.slug);
        const loginCodeEl = document.getElementById('login-company-code');
        if (loginCodeEl) loginCodeEl.value = data.company.slug;

        closeModal('register-company-modal');
        await loginUser(data.role, data.user, data.company);
        alert(`🎉 Workspace "${data.company.name}" (Code: ${data.company.slug}) created! You are signed in as Admin.`);
    } catch (err) {
        if (errBox) {
            errBox.textContent = 'Server unreachable. Connect to Cloud or Local Office Server to register a company workspace.';
            errBox.style.display = 'block';
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Create & Launch Workspace';
        }
    }
}


// =========================================================================
// POLISHED IMS-ERP MOBILE SHELL CONTROLLER (DRAWER, TOP BAR & 5-SLOT FAB)
// =========================================================================
function openMobileDrawer() {
    syncMobileShellUI();
    const drawer = document.getElementById('mobile-drawer');
    const backdrop = document.getElementById('mobile-drawer-backdrop');
    if (drawer) drawer.classList.add('active');
    if (backdrop) backdrop.classList.add('active');
}

function closeMobileDrawer() {
    const drawer = document.getElementById('mobile-drawer');
    const backdrop = document.getElementById('mobile-drawer-backdrop');
    if (drawer) drawer.classList.remove('active');
    if (backdrop) backdrop.classList.remove('active');
}

function syncMobileShellUI() {
    const cs = getCompanySettings();
    const shortBrand = (cs.shortName || 'IMS').toUpperCase();
    const fullBrand = cs.companyName || 'IMS Inventory';
    const user = state.currentUser || {};
    const fullName = user.fullName || user.username || (state.role || 'User');
    const firstName = fullName.split(/\s+/)[0] || fullName;
    const initial = (fullName.trim()[0] || 'U').toUpperCase();

    const roleDescriptions = {
        admin: 'Administrator (Full Access)',
        storekeeper: 'Storekeeper (Scan In/Out & Stock)',
        viewer: 'Viewer (Read-Only Access)'
    };

    const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setT('mobile-top-brand', shortBrand);
    setT('mobile-user-avatar', initial);
    setT('mobile-user-name', firstName);
    setT('mobile-drawer-brand', fullBrand);
    setT('mobile-drawer-subtitle', cs.subtitle || 'IT Asset & Storage Inventory');
    setT('mobile-drawer-fullname', fullName);
    setT('mobile-drawer-role-pill', roleDescriptions[state.role] || String(state.role || 'User').toUpperCase());
    setT('mobile-drawer-ws-badge', (state.company && state.company.slug ? state.company.slug : shortBrand).toUpperCase());
    setT('mobile-drawer-sync-pill', getSyncedBadgeText());

    const logoEl = document.getElementById('mobile-drawer-logo');
    if (logoEl) logoEl.src = getActiveLogoSrc(false);

    const themeLbl = document.getElementById('mobile-theme-label');
    if (themeLbl) themeLbl.textContent = state.theme === 'dark' ? 'Light Theme' : 'Dark Theme';
}

function setupMobileShell() {
    const openBtn = document.getElementById('btn-mobile-menu-open');
    const bottomMenuBtn = document.getElementById('btn-mobile-bottom-menu');
    const userPillBtn = document.getElementById('mobile-user-pill');
    const closeBtn = document.getElementById('btn-mobile-menu-close');
    const backdrop = document.getElementById('mobile-drawer-backdrop');

    if (openBtn) openBtn.addEventListener('click', openMobileDrawer);
    if (bottomMenuBtn) bottomMenuBtn.addEventListener('click', openMobileDrawer);
    if (userPillBtn) userPillBtn.addEventListener('click', openMobileDrawer);
    if (closeBtn) closeBtn.addEventListener('click', closeMobileDrawer);
    if (backdrop) backdrop.addEventListener('click', closeMobileDrawer);

    document.querySelectorAll('[data-mobile-nav]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-mobile-nav');
            if (target === 'inventory-tab') resetInventoryFilters();
            switchTab(target);
        });
    });

    document.querySelectorAll('[data-mobile-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-mobile-tab');
            if (target === 'inventory-tab') resetInventoryFilters();
            switchTab(target);
        });
    });

    const mLogout = document.getElementById('btn-mobile-logout');
    const mDrawerLogout = document.getElementById('btn-mobile-drawer-logout');
    if (mLogout) mLogout.addEventListener('click', logoutUser);
    if (mDrawerLogout) mDrawerLogout.addEventListener('click', () => { closeMobileDrawer(); logoutUser(); });

    const mTheme = document.getElementById('btn-mobile-theme');
    if (mTheme) mTheme.addEventListener('click', () => { toggleTheme(); syncMobileShellUI(); });

    const mAddAsset = document.getElementById('btn-mobile-add-asset');
    if (mAddAsset) mAddAsset.addEventListener('click', () => { closeMobileDrawer(); openAssetModal(); });

    const mPrintLabels = document.getElementById('btn-mobile-print-labels');
    if (mPrintLabels) {
        mPrintLabels.addEventListener('click', () => {
            closeMobileDrawer();
            const active = state.assets.filter(a => a.status !== 'Retired');
            if (active.length === 0) { alert('No active assets to print labels.'); return; }
            printQRLabels(active);
        });
    }

    syncMobileShellUI();
}
