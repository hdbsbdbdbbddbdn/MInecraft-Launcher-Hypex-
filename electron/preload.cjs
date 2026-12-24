const { contextBridge, ipcRenderer } = require('electron');

// Nur ausdrücklich freigegebene Funktionen stehen der Oberfläche zur Verfügung.
contextBridge.exposeInMainWorld('hypex', {
  init: () => ipcRenderer.invoke('app:init'),
  getVersions: () => ipcRenderer.invoke('minecraft:versions'),
  login: () => ipcRenderer.invoke('account:login'),
  logout: () => ipcRenderer.invoke('account:logout'),
  listAdminRoles: () => ipcRenderer.invoke('admin:roles:list'),
  setAdminRole: (username, role) => ipcRenderer.invoke('admin:roles:set', { username, role }),
  savePresenceUrl: (url) => ipcRenderer.invoke('presence:url:set', url),
  getPresenceStatus: () => ipcRenderer.invoke('presence:status:get'),
  createProfile: (data) => ipcRenderer.invoke('profile:create', data),
  deleteProfile: (id) => ipcRenderer.invoke('profile:delete', id),
  selectProfile: (id) => ipcRenderer.invoke('profile:select', id),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  launch: (profileId) => ipcRenderer.invoke('minecraft:launch', profileId),
  launchBedrock: () => ipcRenderer.invoke('minecraft:bedrock:launch'),
  searchContent: (query, profileId, contentType) => ipcRenderer.invoke('content:search', { query, profileId, contentType }),
  installContent: (projectId, profileId, contentType) => ipcRenderer.invoke('content:install', { projectId, profileId, contentType }),
  listContent: (profileId, contentType) => ipcRenderer.invoke('content:list', { profileId, contentType }),
  removeContent: (filename, profileId, contentType) => ipcRenderer.invoke('content:remove', { filename, profileId, contentType }),
  uploadContent: (profileId, contentType) => ipcRenderer.invoke('content:upload', { profileId, contentType }),
  getTexturePack: () => ipcRenderer.invoke('texture:load'),
  saveTexturePack: (project) => ipcRenderer.invoke('texture:save', project),
  installTexturePack: (project, profileId) => ipcRenderer.invoke('texture:install', { project, profileId }),
  openInstanceFolder: (profileId) => ipcRenderer.invoke('folder:open', profileId),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onLaunchEvent: (callback) => {
    ipcRenderer.removeAllListeners('minecraft:event');
    ipcRenderer.on('minecraft:event', (_event, payload) => callback(payload));
  }
});
