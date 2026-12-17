const { contextBridge, ipcRenderer } = require('electron')

// IMPORTANT: sandboxed preload scripts cannot require arbitrary modules.
// Channel names must be inlined here instead of importing from shared/types.
const IPC_CHANNELS = {
  CONFIG_LOAD: 'config:load',
  CONFIG_SAVE: 'config:save',
  CONFIG_GET_RAW: 'config:getRaw',
  CONFIG_SET_RAW: 'config:setRaw',
  CONFIG_VALIDATE: 'config:validate',
  PROFILE_LIST: 'profile:list',
  PROFILE_CREATE: 'profile:create',
  PROFILE_DELETE: 'profile:delete',
  PROFILE_UPDATE: 'profile:update',
  PROFILE_GET: 'profile:get',
  SERVICE_INSTALL: 'service:install',
  SERVICE_UNINSTALL: 'service:uninstall',
  SERVICE_START: 'service:start',
  SERVICE_STOP: 'service:stop',
  SERVICE_RESTART: 'service:restart',
  SERVICE_STATUS: 'service:status',
  SERVICE_STATUS_ALL: 'service:statusAll',
  PROCESS_START: 'process:start',
  PROCESS_STOP: 'process:stop',
  PROCESS_RESTART: 'process:restart',
  PROCESS_IS_RUNNING: 'process:isRunning',
  MODE_SWITCH: 'mode:switch',
  LOG_TAIL: 'log:tail',
  APP_GET_DATA_DIR: 'app:getDataDir',
  APP_GET_VERSION: 'app:getVersion',
  APP_CHECK_FRPC: 'app:checkFrpc',
  APP_UPDATE_SETTINGS: 'app:updateSettings',
  DL_CHECK_FRPC: 'dl:checkFrpc',
  DL_CHECK_WINSW: 'dl:checkWinsw',
  DL_GET_FRPC_RELEASES: 'dl:getFrpcReleases',
  DL_GET_WINSW_RELEASES: 'dl:getWinswReleases',
  DL_DOWNLOAD_FRPC: 'dl:downloadFrpc',
  DL_DOWNLOAD_WINSW: 'dl:downloadWinsw',
  DL_GET_BINARY_STATUS: 'dl:getBinaryStatus',
  DL_GET_ALL_BINARY_STATUS: 'dl:getAllBinaryStatus',
  DL_CANCEL_DOWNLOAD: 'dl:cancelDownload',
  DL_IMPORT_FRPC: 'dl:importFrpc',
  DL_IMPORT_WINSW: 'dl:importWinsw',
  DL_OPEN_FILE_DIALOG: 'dl:openFileDialog',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'window:toggleMaximize',
  WINDOW_CLOSE: 'window:close',
}

/**
 * Preload script - exposes a safe API to the renderer process.
 * The renderer calls window.api.* instead of using ipcRenderer directly.
 */
contextBridge.exposeInMainWorld('api', {
  // Config
  config: {
    load: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_LOAD, profileId),
    save: (profileId: string, config: any) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_SAVE, profileId, config),
    getRaw: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_GET_RAW, profileId),
    setRaw: (profileId: string, raw: string) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_SET_RAW, profileId, raw),
    validate: (config: any) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_VALIDATE, config),
  },

  // Profile
  profile: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROFILE_LIST),
    create: (name: string, description?: string) => ipcRenderer.invoke(IPC_CHANNELS.PROFILE_CREATE, name, description),
    delete: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROFILE_DELETE, profileId),
    update: (profileId: string, updates: any) => ipcRenderer.invoke(IPC_CHANNELS.PROFILE_UPDATE, profileId, updates),
    get: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROFILE_GET, profileId),
  },

  // Service
  service: {
    install: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_INSTALL, profileId),
    uninstall: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_UNINSTALL, profileId),
    start: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_START, profileId),
    stop: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_STOP, profileId),
    restart: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_RESTART, profileId),
    status: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_STATUS, profileId),
    statusAll: () => ipcRenderer.invoke(IPC_CHANNELS.SERVICE_STATUS_ALL),
  },

  // Process (normal mode)
  process: {
    start: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROCESS_START, profileId),
    stop: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROCESS_STOP, profileId),
    restart: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROCESS_RESTART, profileId),
    isRunning: (profileId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROCESS_IS_RUNNING, profileId),
  },

  // Mode switch
  mode: {
    switch: (profileId: string, newMode: string) => ipcRenderer.invoke(IPC_CHANNELS.MODE_SWITCH, profileId, newMode),
  },

  // Log
  log: {
    tail: (profileId: string, maxLines?: number) => ipcRenderer.invoke(IPC_CHANNELS.LOG_TAIL, profileId, maxLines),
  },

  // App
  app: {
    getDataDir: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_DATA_DIR),
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_VERSION),
    checkFrpc: () => ipcRenderer.invoke(IPC_CHANNELS.APP_CHECK_FRPC),
    updateSettings: (updates: Record<string, any>) => ipcRenderer.invoke(IPC_CHANNELS.APP_UPDATE_SETTINGS, updates),
  },

  // Download & Update
  download: {
    checkFrpc: () => ipcRenderer.invoke(IPC_CHANNELS.DL_CHECK_FRPC),
    checkWinsw: () => ipcRenderer.invoke(IPC_CHANNELS.DL_CHECK_WINSW),
    getFrpcReleases: () => ipcRenderer.invoke(IPC_CHANNELS.DL_GET_FRPC_RELEASES),
    getWinswReleases: () => ipcRenderer.invoke(IPC_CHANNELS.DL_GET_WINSW_RELEASES),
    downloadFrpc: (url: string, version: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_DOWNLOAD_FRPC, url, version),
    downloadWinsw: (url: string, version: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_DOWNLOAD_WINSW, url, version),
    getBinaryStatus: (binary: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_GET_BINARY_STATUS, binary),
    getAllBinaryStatus: () => ipcRenderer.invoke(IPC_CHANNELS.DL_GET_ALL_BINARY_STATUS),
    cancel: (requestId: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_CANCEL_DOWNLOAD, requestId),
    openFileDialog: (filterType: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_OPEN_FILE_DIALOG, filterType),
    importFrpc: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_IMPORT_FRPC, filePath),
    importWinsw: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.DL_IMPORT_WINSW, filePath),
  },

  // Status updates (push from main process)
  onStatusUpdate: (callback: (statuses: any) => void) => {
    ipcRenderer.on('status:update', (_event: any, data: any) => callback(data))
  },

  // Download progress (push from main process)
  onDownloadProgress: (callback: (progress: any) => void) => {
    ipcRenderer.on('download:progress', (_event: any, data: any) => callback(data))
  },

  // Window controls (frameless)
  window: {
    minimize: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
    close: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_CLOSE),
  },
})
