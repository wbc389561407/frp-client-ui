import { app, BrowserWindow, Tray, Menu, nativeImage, shell } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { registerIpcHandlers } from './ipc'
import { statusMonitor } from './core/StatusMonitor'
import { processManager } from './core/ProcessManager'
import { paths } from './core/Paths'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    title: 'FRP Client',
    frame: false,
    backgroundColor: '#f2f3f8',
    icon: fs.existsSync(paths.iconPath) ? paths.iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // Dev: load from vite dev server
  // Prod: load from built HTML
  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../renderer/index.html'))
  }

  // Minimize to tray instead of closing (if enabled)
  mainWindow.on('close', (event) => {
    const settings = require('./core/MetaStore').metaStore.getSettings()
    if (settings.closeToTray && !(app as any).isQuitting) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })
}

function createTray(): void {
  // In production, icon.ico is in the resources/ folder (extraResources).
  // In dev, it's in build/.
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(process.cwd(), 'build', 'icon.ico')

  let icon = nativeImage.createEmpty()
  if (fs.existsSync(iconPath)) {
    icon = nativeImage.createFromPath(iconPath)
    // On Windows, resize to 16x16 for tray clarity
    if (!icon.isEmpty()) {
      icon = icon.resize({ width: 16, height: 16 })
    }
  }

  tray = new Tray(icon)
  tray.setToolTip('FRP Client')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Window',
      click: () => {
        mainWindow?.show()
        mainWindow?.focus()
      },
    },
    {
      label: 'Quit',
      click: () => {
        (app as any).isQuitting = true
        app.quit()
      },
    },
  ])

  tray.setContextMenu(contextMenu)
  tray.on('click', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })
}

// Prevent multiple instances
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    // Remove default menu (File/Edit/View/Window/Help) - not needed
    Menu.setApplicationMenu(null)

    paths.ensureDirs()
    paths.copyBundledBinariesIfMissing()
    registerIpcHandlers()
    createWindow()
    createTray()

    // Start status monitoring
    statusMonitor.start((statuses) => {
      // Push status updates to renderer
      if (mainWindow && !mainWindow.isDestroyed()) {
        const result: Record<string, any> = {}
        for (const [id, status] of statuses) {
          result[id] = status
        }
        mainWindow.webContents.send('status:update', result)
      }
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow()
      }
    })
  })

  // Cleanup on quit: stop all normal-mode processes
  app.on('before-quit', () => {
    processManager.stopAll()
    statusMonitor.stop()
  })

  app.on('window-all-closed', () => {
    // On macOS, keep running in tray. On other platforms, minimize to tray.
    if (process.platform !== 'darwin') {
      // Don't quit, just hide to tray
      // User quits via tray menu
    }
  })
}
