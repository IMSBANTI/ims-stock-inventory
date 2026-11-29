const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..', '..');
const bundleDir = path.resolve(__dirname, '..', 'web-bundle');

const filesToCopy = [
    'index.html',
    'app.js',
    'styles.css',
    'demo-data.js',
    'manifest.json',
    'sw.js'
];

function copyRecursive(src, dest) {
    if (!fs.existsSync(src)) return;
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        for (const entry of fs.readdirSync(src)) {
            copyRecursive(path.join(src, entry), path.join(dest, entry));
        }
    } else {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
    }
}

fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(bundleDir, { recursive: true });

for (const file of filesToCopy) {
    const src = path.join(rootDir, file);
    if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(bundleDir, file));
    }
}

copyRecursive(path.join(rootDir, 'image'), path.join(bundleDir, 'image'));

console.log('[sync-web] Web frontend synced to desktop/web-bundle/');
