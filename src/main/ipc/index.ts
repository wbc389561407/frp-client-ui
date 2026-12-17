import { ipcMain, BrowserWindow, dialog } from 'electron'
import { profileManager } from '../core/ProfileManager'
import { configManager } from '../core/ConfigManager'
import { serviceManager } from '../core/ServiceManager'
import { processManager } from '../core/ProcessManager'
import { statusMonitor } from '../core/StatusMonitor'
import { logTail } from '../core/LogTail'
import { metaStore } from '../core/MetaStore'
import { downloadManager } from '../core/DownloadManager'
import { paths } from '../core/Paths'
import { IPC_CHANNELS } from '../../shared/types'
import type { FrpcConfig, ProfileMode } from '../../shared/types'

/**
 * Register all IPC handlers between main process and renderer.
 */
export function registerIpcHandlers(): void {

  // ===== Config =====
  ipcMain.handle(IPC_CHANNELS.CONFIG_LOAD, async (_event, profileId: string) => {
    try {
      return { success: true, data: profileManager.getConfig(profileId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.CONFIG_SAVE, async (_event, profileId: string, config: FrpcConfig) => {
    try {
      const result = profileManager.saveConfig(profileId, config)
      return { success: true, warnings: result.warnings }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.CONFIG_GET_RAW, async (_event, profileId: string) => {
    try {
      return { success: true, data: profileManager.getRawConfig(profileId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.CONFIG_SET_RAW, async (_event, profileId: string, raw: string) => {
    try {
      profileManager.setRawConfig(profileId, raw)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.CONFIG_VALIDATE, async (_event, config: FrpcConfig) => {
    const errors = configManager.validate(config)
    const conflicts = configManager.checkPortConflict(config.proxies)
    return { success: true, data: { errors, conflicts: Array.from(conflicts.entries()) } }
  })

  // ===== Profile =====
  ipcMain.handle(IPC_CHANNELS.PROFILE_LIST, async () => {
    return { success: true, data: metaStore.listProfiles() }
  })

  ipcMain.handle(IPC_CHANNELS.PROFILE_CREATE, async (_event, name: string, description?: string) => {
    try {
      const profile = profileManager.create(name, description)
      return { success: true, data: profile }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PROFILE_DELETE, async (_event, profileId: string) => {
    try {
      await profileManager.delete(profileId)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PROFILE_UPDATE, async (_event, profileId: string, updates: any) => {
    try {
      const profile = profileManager.update(profileId, updates)
      return { success: true, data: profile }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PROFILE_GET, async (_event, profileId: string) => {
    const profile = metaStore.getProfile(profileId)
    if (profile) {
      return { success: true, data: profile }
    }
    return { success: false, error: 'Profile not found' }
  })

  // ===== Service =====
  ipcMain.handle(IPC_CHANNELS.SERVICE_INSTALL, async (_event, profileId: string) => {
    try {
      const profile = metaStore.getProfile(profileId)
      if (!profile) throw new Error('Profile not found')
      await serviceManager.install(profile)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.SERVICE_UNINSTALL, async (_event, profileId: string) => {
    try {
      const profile = metaStore.getProfile(profileId)
      if (!profile) throw new Error('Profile not found')
      await serviceManager.uninstall(profile)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.SERVICE_START, async (_event, profileId: string) => {
    try {
      await profileManager.start(profileId)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.SERVICE_STOP, async (_event, profileId: string) => {
    try {
      await profileManager.stop(profileId)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.SERVICE_RESTART, async (_event, profileId: string) => {
    try {
      await profileManager.restart(profileId)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.SERVICE_STATUS, async (_event, profileId: string) => {
    try {
      const profile = metaStore.getProfile(profileId)
      if (!profile) throw new Error('Profile not found')
      const status = await serviceManager.getStatus(profile.serviceName)
      return { success: true, data: status }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.SERVICE_STATUS_ALL, async () => {
    try {
      const statuses = await statusMonitor.poll()
      const result: Record<string, any> = {}
      for (const [id, status] of statuses) {
        result[id] = status
      }
      return { success: true, data: result }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ===== Process (normal mode) =====
  ipcMain.handle(IPC_CHANNELS.PROCESS_START, async (_event, profileId: string) => {
    try {
      const profile = metaStore.getProfile(profileId)
      if (!profile) throw new Error('Profile not found')
      const pid = processManager.start(profile)
      return { success: true, data: { pid } }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PROCESS_STOP, async (_event, profileId: string) => {
    try {
      processManager.stop(profileId)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PROCESS_RESTART, async (_event, profileId: string) => {
    try {
      const profile = metaStore.getProfile(profileId)
      if (!profile) throw new Error('Profile not found')
      const pid = processManager.restart(profile)
      return { success: true, data: { pid } }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PROCESS_IS_RUNNING, async (_event, profileId: string) => {
    return { success: true, data: processManager.isRunning(profileId) }
  })

  // ===== Mode Switch =====
  ipcMain.handle(IPC_CHANNELS.MODE_SWITCH, async (_event, profileId: string, newMode: ProfileMode) => {
    try {
      await profileManager.switchMode(profileId, newMode)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ===== Log =====
  ipcMain.handle(IPC_CHANNELS.LOG_TAIL, async (_event, profileId: string, maxLines?: number) => {
    try {
      const profile = metaStore.getProfile(profileId)
      if (!profile) throw new Error('Profile not found')
      const lines = logTail.read(profile, maxLines ?? 500)
      return { success: true, data: lines }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ===== App =====
  ipcMain.handle(IPC_CHANNELS.APP_GET_DATA_DIR, async () => {
    return { success: true, data: paths.dataDir }
  })

  ipcMain.handle(IPC_CHANNELS.APP_GET_VERSION, async () => {
    const meta = metaStore.load()
    return { success: true, data: meta.version }
  })

  ipcMain.handle(IPC_CHANNELS.APP_CHECK_FRPC, async () => {
    const fs = require('fs')
    const frpcExists = fs.existsSync(paths.frpcPath)
    const winswExists = fs.existsSync(paths.winswTemplatePath)
    return { success: true, data: { frpcExists, winswExists, frpcPath: paths.frpcPath, winswPath: paths.winswTemplatePath } }
  })

  // ===== Window controls =====
  ipcMain.on(IPC_CHANNELS.WINDOW_MINIMIZE, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.on(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    }
  })

  ipcMain.on(IPC_CHANNELS.WINDOW_CLOSE, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.hide()
  })

  // ===== Download & Update =====

  ipcMain.handle(IPC_CHANNELS.DL_CHECK_FRPC, async () => {
    try {
      const result = await downloadManager.checkFrpcUpdate()
      return { success: true, data: result }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_CHECK_WINSW, async () => {
    try {
      const result = await downloadManager.checkWinswUpdate()
      return { success: true, data: result }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_GET_FRPC_RELEASES, async () => {
    try {
      const settings = metaStore.getSettings()
      const releases = await downloadManager.getReleases(settings.frpRepo || 'fatedier/frp', 10)
      return { success: true, data: releases }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_GET_WINSW_RELEASES, async () => {
    try {
      const settings = metaStore.getSettings()
      const releases = await downloadManager.getReleases(settings.winswRepo || 'winsw/winsw', 10)
      return { success: true, data: releases }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_DOWNLOAD_FRPC, async (_event, downloadUrl: string, version: string) => {
    try {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
      if (!win) throw new Error('No window available')
      await downloadManager.downloadFrpc(downloadUrl, version, win)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_DOWNLOAD_WINSW, async (_event, downloadUrl: string, version: string) => {
    try {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
      if (!win) throw new Error('No window available')
      await downloadManager.downloadWinsw(downloadUrl, version, win)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_GET_BINARY_STATUS, async (_event, binary: 'frpc' | 'winsw') => {
    return { success: true, data: downloadManager.getBinaryStatus(binary) }
  })

  ipcMain.handle(IPC_CHANNELS.DL_GET_ALL_BINARY_STATUS, async () => {
    return { success: true, data: downloadManager.getAllBinaryStatus() }
  })

  ipcMain.handle(IPC_CHANNELS.DL_CANCEL_DOWNLOAD, async (_event, requestId: string) => {
    downloadManager.cancelDownload(requestId)
    return { success: true }
  })

  ipcMain.handle(IPC_CHANNELS.APP_UPDATE_SETTINGS, async (_event, updates: Record<string, any>) => {
    try {
      metaStore.updateSettings(updates)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_OPEN_FILE_DIALOG, async (_event, filterType: 'frpc' | 'winsw') => {
    const win = BrowserWindow.getFocusedWindow()
    const filters = filterType === 'frpc'
      ? [
          { name: 'frp package or frpc.exe', extensions: ['zip', 'exe'] },
          { name: 'All Files', extensions: ['*'] },
        ]
      : [
          { name: 'WinSW exe', extensions: ['exe'] },
          { name: 'All Files', extensions: ['*'] },
        ]

    const result = await dialog.showOpenDialog(win!, {
      title: filterType === 'frpc' ? 'Select frp zip or frpc.exe' : 'Select WinSW-x64.exe',
      properties: ['openFile'],
      filters,
    })

    if (result.canceled || result.filePaths.length === 0) {
      return { success: false, canceled: true }
    }
    return { success: true, data: result.filePaths[0] }
  })

  ipcMain.handle(IPC_CHANNELS.DL_IMPORT_FRPC, async (_event, filePath: string) => {
    try {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
      if (!win) throw new Error('No window available')
      await downloadManager.importFrpc(filePath, win)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DL_IMPORT_WINSW, async (_event, filePath: string) => {
    try {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
      if (!win) throw new Error('No window available')
      await downloadManager.importWinsw(filePath, win)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })
}
