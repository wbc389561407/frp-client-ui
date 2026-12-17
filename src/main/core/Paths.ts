import { app } from 'electron'
import * as path from 'path'
import * as fs from 'fs'

/**
 * Centralized path management.
 *
 * Bundled binaries (frpc.exe, winsw-template.exe) are in the install dir's
 * resources/ folder (via electron-builder extraResources).
 *
 * Runtime data is in C:\ProgramData\FrpClient\:
 *   bin\           - frpc.exe, winsw-template.exe (copied from install on first run)
 *                    FrpClient_<id>.exe/xml (per-profile WinSW copies)
 *   config\        - TOML configs
 *   logs\<id>\     - per-profile logs
 *   temp\          - download temp
 *   meta.json      - metadata
 */
class Paths {
  private isDev = !app.isPackaged

  /** Install directory (where extraResources are placed) */
  get installDir(): string {
    if (this.isDev) {
      return path.join(process.cwd(), 'resources')
    }
    return path.join(path.dirname(app.getPath('exe')), 'resources')
  }

  /** Bundled frpc.exe in install directory */
  get bundledFrpcPath(): string {
    return path.join(this.installDir, 'frpc.exe')
  }

  /** Bundled winsw-template.exe in install directory */
  get bundledWinswPath(): string {
    return path.join(this.installDir, 'winsw-template.exe')
  }

  /** Data directory for ALL runtime data */
  get dataDir(): string {
    if (this.isDev) {
      return path.join(process.cwd(), 'data')
    }
    return path.join('C:\\ProgramData\\FrpClient')
  }

  /** Bin directory: frpc.exe, winsw-template.exe, per-profile WinSW copies */
  get binDir(): string {
    return path.join(this.dataDir, 'bin')
  }

  /** frpc.exe path (in dataDir/bin/) */
  get frpcPath(): string {
    // Respect user-configured custom path (set via Settings) if the file exists.
    // This works around antivirus blocking freshly-downloaded binaries.
    try {
      const { metaStore } = require('./MetaStore')
      const custom = metaStore.getSettings().frpcPath
      if (custom && custom !== this.defaultFrpcPath && fs.existsSync(custom)) {
        return custom
      }
    } catch {}
    return this.defaultFrpcPath
  }

  /** Default frpc.exe location */
  get defaultFrpcPath(): string {
    return path.join(this.binDir, 'frpc.exe')
  }

  /** WinSW template exe path (in dataDir/bin/) */
  get winswTemplatePath(): string {
    return path.join(this.binDir, 'winsw-template.exe')
  }

  /** Config directory */
  get configDir(): string {
    return path.join(this.dataDir, 'config')
  }

  /** Logs root directory */
  get logsDir(): string {
    return path.join(this.dataDir, 'logs')
  }

  /** Temp directory for downloads */
  get tempDir(): string {
    return path.join(this.dataDir, 'temp')
  }

  /** Meta.json path */
  get metaPath(): string {
    return path.join(this.dataDir, 'meta.json')
  }

  /** Icon path */
  get iconPath(): string {
    return path.join(this.dataDir, 'icon.ico')
  }

  profileLogDir(profileId: string): string {
    return path.join(this.logsDir, profileId)
  }

  profileConfigPath(profileId: string): string {
    return path.join(this.configDir, `${profileId}.toml`)
  }

  profileWinswPath(serviceName: string): string {
    return path.join(this.binDir, `${serviceName}.exe`)
  }

  profileWinswXmlPath(serviceName: string): string {
    return path.join(this.binDir, `${serviceName}.xml`)
  }

  /** Ensure all required directories exist */
  ensureDirs(): void {
    const dirs = [this.dataDir, this.binDir, this.configDir, this.logsDir, this.tempDir]
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
    }
  }

  /**
   * On startup, copy bundled binaries from install dir to data dir if missing.
   * Then verify frpc.exe can actually execute (antivirus may block the copied one).
   * If the copied bin/frpc.exe is blocked, fall back to the original in install dir.
   */
  copyBundledBinariesIfMissing(): void {
    this.ensureDirs()

    let copiedFrpc = false
    let copiedWinsw = false

    // Copy frpc.exe if missing in data dir but exists in install dir
    if (fs.existsSync(this.bundledFrpcPath) && !fs.existsSync(this.defaultFrpcPath)) {
      try {
        fs.copyFileSync(this.bundledFrpcPath, this.defaultFrpcPath)
        copiedFrpc = true
      } catch {}
    }

    // Copy winsw-template.exe if missing
    if (fs.existsSync(this.bundledWinswPath) && !fs.existsSync(this.winswTemplatePath)) {
      try {
        fs.copyFileSync(this.bundledWinswPath, this.winswTemplatePath)
        copiedWinsw = true
      } catch {}
    }

    // Update meta version info if we copied binaries and versions are empty
    if (copiedFrpc || copiedWinsw) {
      try {
        const { metaStore } = require('./MetaStore')
        const settings = metaStore.getSettings()
        const updates: any = {}
        if (copiedFrpc && !settings.frpcVersion) updates.frpcVersion = '0.72.1'
        if (copiedWinsw && !settings.winswVersion) updates.winswVersion = '2.15.0'
        if (Object.keys(updates).length > 0) {
          metaStore.updateSettings(updates)
        }
      } catch {}
    }

    // Verify frpc.exe can execute. If the copied one in bin/ is blocked by antivirus,
    // fall back to the original bundled one in the install directory (resources/).
    this.verifyFrpcExecutable()
  }

  /**
   * Check if the current frpcPath works. If not, try the bundled one in install dir.
   * This runs on every startup — if the bin copy is blocked, the install-dir copy
   * is used automatically without user intervention.
   */
  private verifyFrpcExecutable(): void {
    const { execSync } = require('child_process')
    const { metaStore } = require('./MetaStore')
    const settings = metaStore.getSettings()

    // The effective path being used (custom or default)
    const currentPath = settings.frpcPath || this.defaultFrpcPath

    // If current path works, nothing to do
    if (this.testFrpc(currentPath, execSync)) return

    // Current path is broken — try the original bundled frpc.exe in install dir
    if (this.bundledFrpcPath !== currentPath && fs.existsSync(this.bundledFrpcPath)) {
      if (this.testFrpc(this.bundledFrpcPath, execSync)) {
        // Bundled one works — set it as the custom path
        try {
          metaStore.updateSettings({ frpcPath: this.bundledFrpcPath })
          console.log(`[Paths] bin/frpc.exe blocked, using bundled: ${this.bundledFrpcPath}`)
        } catch {}
        return
      }
    }

    console.warn('[Paths] No working frpc.exe found.')
  }

  /**
   * Test if frpc.exe can execute: run `frpc -v`, return true if it works.
   */
  private testFrpc(exePath: string, execSync: any): boolean {
    if (!exePath || !fs.existsSync(exePath)) return false
    try {
      execSync(`"${exePath}" -v`, { timeout: 5000, windowsHide: true, stdio: 'pipe' })
      return true
    } catch {
      return false
    }
  }
}

export const paths = new Paths()
