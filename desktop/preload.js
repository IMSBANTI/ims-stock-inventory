const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('imsDesktop', {
    getConfig: () => ipcRenderer.invoke('desktop:get-config'),
    saveConfig: (cfg) => ipcRenderer.invoke('desktop:save-config', cfg),
    retryConnection: () => ipcRenderer.send('desktop:retry-connection'),
    switchToLocal: () => ipcRenderer.send('desktop:switch-to-local'),
    switchToLan: () => ipcRenderer.send('desktop:switch-to-lan'),
    openSettings: () => ipcRenderer.send('desktop:open-settings'),
    closeSettings: () => ipcRenderer.send('desktop:close-settings'),
    onStatusUpdate: (cb) => {
        ipcRenderer.on('desktop:status', (_evt, data) => cb(data));
    }
});
