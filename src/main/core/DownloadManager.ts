import { app, BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import * as https from 'https'
import * as http from 'http'
import { exec } from 'child_process'
import { paths } from './Paths'
import { metaStore } from './MetaStore'
import type {
  GitHubRelease,
  GitHubAsset,
  BinaryStatus,
  DownloadProgress,
  VersionCheckResult,
} from '../../shared/types'

/**
 * Manages downloading and updating frpc.exe and WinSW from GitHub Releases.
 *
 * frp repo:   fatedier/frp
 *   Windows amd64 asset: frp_{version}_windows_amd64.zip -> contains frpc.exe
 *
 * WinSW repo: winsw/winsw
 *   Windows x64 asset: WinSW-x64.exe
 *
 * Download flow:
 *   1. Fetch GitHub releases API -> get latest version + download URL
 *   2. Download the zip/exe to a temp location
 *   3. For frpc: extract frpc.exe from zip
 *   4. For WinSW: rename to winsw-template.exe
 *   5. Replace existing file (stop services first if needed)
 *   6. Update meta.json with new version
 */

const GITHUB_API_BASE = 'https://api.github.com/repos'
const FRP_REPO = 'fatedier/frp'
const WINSW_REPO = 'winsw/winsw'
const USER_AGENT = 'FRP-Client-UI/1.0.0'

/** Expected asset name patterns */
const FRP_ASSET_PATTERN = /frp_.+_windows_amd64\.zip$/i
const WINSW_ASSET_PATTERN = /^WinSW-x64\.exe$/i

export class DownloadManager {
  private activeRequests = new Map<string, http.ClientRequest>()

  /**
   * Fetch releases from GitHub API for a repo.
   * Returns up to `perPage` releases (default 10).
   */
  async getReleases(repo: string, perPage = 10): Promise<GitHubRelease[]> {
    const url = `${GITHUB_API_BASE}/${repo}/releases?per_page=${perPage}`
    const data = await this.fetchJson(url)
    return (Array.isArray(data) ? data : []).map((r: any) => ({
      tagName: r.tag_name,
      name: r.name,
      publishedAt: r.published_at,
      body: r.body ?? '',
      htmlUrl: r.html_url,
      assets: (r.assets ?? []).map((a: any) => ({
        name: a.name,
        downloadUrl: a.browser_download_url,
        size: a.size,
        contentType: a.content_type,
      })),
    }))
  }

  /**
   * Get the latest release for a repo.
   */
  async getLatestRelease(repo: string): Promise<GitHubRelease | null> {
    const url = `${GITHUB_API_BASE}/${repo}/releases/latest`
    try {
      const data = await this.fetchJson(url)
      return {
        tagName: data.tag_name,
        name: data.name,
        publishedAt: data.published_at,
        body: data.body ?? '',
        htmlUrl: data.html_url,
        assets: (data.assets ?? []).map((a: any) => ({
          name: a.name,
          downloadUrl: a.browser_download_url,
          size: a.size,
          contentType: a.content_type,
        })),
      }
    } catch {
      return null
    }
  }

  /**
   * Check if frpc has an update available.
   */
  async checkFrpcUpdate(): Promise<VersionCheckResult> {
    const current = metaStore.getSettings().frpcVersion || null
    const latest = await this.getLatestRelease(FRP_REPO)

    if (!latest) {
      throw new Error('Failed to fetch frp releases from GitHub')
    }

    const latestVersion = latest.tagName.replace(/^v/, '')
    const asset = latest.assets.find(a => FRP_ASSET_PATTERN.test(a.name))

    if (!asset) {
      throw new Error(`No Windows amd64 asset found in ${latest.tagName}`)
    }

    return {
      current,
      latest: latestVersion,
      hasUpdate: this.compareVersions(current, latestVersion) < 0,
      downloadUrl: asset.downloadUrl,
      releaseNotes: latest.body,
      htmlUrl: latest.htmlUrl,
    }
  }

  /**
   * Check if WinSW has an update available.
   */
  async checkWinswUpdate(): Promise<VersionCheckResult> {
    const current = metaStore.getSettings().winswVersion || null
    const latest = await this.getLatestRelease(WINSW_REPO)

    if (!latest) {
      throw new Error('Failed to fetch WinSW releases from GitHub')
    }

    const latestVersion = latest.tagName.replace(/^v/, '')
    const asset = latest.assets.find(a => WINSW_ASSET_PATTERN.test(a.name))

    if (!asset) {
      throw new Error(`No WinSW-x64.exe asset found in ${latest.tagName}`)
    }

    return {
      current,
      latest: latestVersion,
      hasUpdate: this.compareVersions(current, latestVersion) < 0,
      downloadUrl: asset.downloadUrl,
      releaseNotes: latest.body,
      htmlUrl: latest.htmlUrl,
    }
  }

  /**
   * Download and install frpc.exe from a GitHub release asset URL.
   * Sends progress events to the renderer via 'download:progress' channel.
   */
  async downloadFrpc(
    downloadUrl: string,
    version: string,
    mainWindow: BrowserWindow
  ): Promise<void> {
    const tempDir = path.join(paths.dataDir, 'temp')
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true })
    }

    const zipPath = path.join(tempDir, `frpc_${version}_windows_amd64.zip`)
    const requestId = 'frpc'

    try {
      // Phase 1: Download
      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc',
        downloaded: 0,
        total: 0,
        percent: 0,
        speed: 0,
        phase: 'downloading',
      })

      await this.downloadFile(downloadUrl, zipPath, (downloaded, total, speed) => {
        this.sendProgress(mainWindow, requestId, {
          binary: 'frpc',
          downloaded,
          total,
          percent: total > 0 ? Math.round((downloaded / total) * 100) : 0,
          speed,
          phase: 'downloading',
        })
      })

      // Phase 2: Extract frpc.exe from zip
      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc',
        downloaded: 0, total: 0, percent: 0, speed: 0,
        phase: 'extracting',
      })

      const frpcExePath = paths.frpcPath
      await this.extractFrpcFromZip(zipPath, frpcExePath)

      // Phase 3: Update meta
      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc',
        downloaded: 0, total: 0, percent: 100, speed: 0,
        phase: 'installing',
      })

      metaStore.updateSettings({ frpcVersion: version })

      // Clean up temp
      try { fs.unlinkSync(zipPath) } catch {}

      // Done
      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc',
        downloaded: 0, total: 0, percent: 100, speed: 0,
        phase: 'done',
      })

    } catch (err: any) {
      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc',
        downloaded: 0, total: 0, percent: 0, speed: 0,
        phase: 'error',
        error: err.message,
      })
      throw err
    }
  }

  /**
   * Download and install WinSW from a GitHub release asset URL.
   */
  async downloadWinsw(
    downloadUrl: string,
    version: string,
    mainWindow: BrowserWindow
  ): Promise<void> {
    const requestId = 'winsw'

    try {
      // Phase 1: Download
      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw',
        downloaded: 0, total: 0, percent: 0, speed: 0,
        phase: 'downloading',
      })

      const winswPath = paths.winswTemplatePath
      await this.downloadFile(downloadUrl, winswPath, (downloaded, total, speed) => {
        this.sendProgress(mainWindow, requestId, {
          binary: 'winsw',
          downloaded,
          total,
          percent: total > 0 ? Math.round((downloaded / total) * 100) : 0,
          speed,
          phase: 'downloading',
        })
      })

      // Phase 2: Install (just renaming, already done)
      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw',
        downloaded: 0, total: 0, percent: 100, speed: 0,
        phase: 'installing',
      })

      metaStore.updateSettings({ winswVersion: version })

      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw',
        downloaded: 0, total: 0, percent: 100, speed: 0,
        phase: 'done',
      })

    } catch (err: any) {
      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw',
        downloaded: 0, total: 0, percent: 0, speed: 0,
        phase: 'error',
        error: err.message,
      })
      throw err
    }
  }

  /**
   * Get status of a binary (frpc or winsw).
   */
  getBinaryStatus(binary: 'frpc' | 'winsw'): BinaryStatus {
    const filePath = binary === 'frpc' ? paths.frpcPath : paths.winswTemplatePath
    const version = binary === 'frpc'
      ? metaStore.getSettings().frpcVersion
      : metaStore.getSettings().winswVersion

    const exists = fs.existsSync(filePath)
    let fileSize: number | null = null

    if (exists) {
      try {
        const stat = fs.statSync(filePath)
        fileSize = stat.size
      } catch {}
    }

    return {
      exists,
      version: version || null,
      path: filePath,
      fileSize,
    }
  }

  /**
   * Get status of both binaries.
   */
  getAllBinaryStatus(): { frpc: BinaryStatus; winsw: BinaryStatus } {
    return {
      frpc: this.getBinaryStatus('frpc'),
      winsw: this.getBinaryStatus('winsw'),
    }
  }

  /**
   * Cancel an active download.
   */
  cancelDownload(requestId: string): void {
    const req = this.activeRequests.get(requestId)
    if (req) {
      req.destroy()
      this.activeRequests.delete(requestId)
    }
  }

  /**
   * Import frpc.exe from a local zip file.
   * The zip should be the standard frp release package (frp_*_windows_amd64.zip).
   * Also accepts a direct frpc.exe file.
   */
  async importFrpc(
    filePath: string,
    mainWindow: BrowserWindow
  ): Promise<void> {
    const requestId = 'frpc'
    paths.ensureDirs()

    try {
      if (filePath.toLowerCase().endsWith('.zip')) {
        // Extract frpc.exe from zip
        this.sendProgress(mainWindow, requestId, {
          binary: 'frpc', downloaded: 0, total: 0, percent: 0, speed: 0,
          phase: 'extracting',
        })

        const destFrpcPath = paths.frpcPath
        await this.extractFrpcFromZip(filePath, destFrpcPath)

        // Try to parse version from zip filename
        const versionMatch = filePath.match(/frp[_-](\d+\.\d+\.\d+)/i)
        const version = versionMatch ? versionMatch[1] : 'imported'
        metaStore.updateSettings({ frpcVersion: version })

      } else if (filePath.toLowerCase().endsWith('.exe')) {
        // Direct frpc.exe file - just copy it
        this.sendProgress(mainWindow, requestId, {
          binary: 'frpc', downloaded: 0, total: 0, percent: 50, speed: 0,
          phase: 'installing',
        })

        const dest = paths.frpcPath
        const destDir = path.dirname(dest)
        if (!fs.existsSync(destDir)) {
          fs.mkdirSync(destDir, { recursive: true })
        }

        // Handle file lock
        if (fs.existsSync(dest)) {
          try {
            fs.copyFileSync(filePath, dest)
          } catch {
            const backup = dest + '.old'
            try { fs.unlinkSync(backup) } catch {}
            fs.renameSync(dest, backup)
            fs.copyFileSync(filePath, dest)
            try { fs.unlinkSync(backup) } catch {}
          }
        } else {
          fs.copyFileSync(filePath, dest)
        }

        metaStore.updateSettings({ frpcVersion: 'imported' })

      } else {
        throw new Error('Unsupported file format. Please select a .zip or .exe file.')
      }

      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc', downloaded: 0, total: 0, percent: 100, speed: 0,
        phase: 'done',
      })

    } catch (err: any) {
      this.sendProgress(mainWindow, requestId, {
        binary: 'frpc', downloaded: 0, total: 0, percent: 0, speed: 0,
        phase: 'error',
        error: err.message,
      })
      throw err
    }
  }

  /**
   * Import WinSW from a local exe file.
   * Accepts WinSW-x64.exe or any .exe file.
   */
  async importWinsw(
    filePath: string,
    mainWindow: BrowserWindow
  ): Promise<void> {
    const requestId = 'winsw'
    paths.ensureDirs()

    try {
      if (!filePath.toLowerCase().endsWith('.exe')) {
        throw new Error('Please select a .exe file for WinSW.')
      }

      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw', downloaded: 0, total: 0, percent: 50, speed: 0,
        phase: 'installing',
      })

      const dest = paths.winswTemplatePath
      const destDir = path.dirname(dest)
      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true })
      }

      // Handle file lock
      if (fs.existsSync(dest)) {
        try {
          fs.copyFileSync(filePath, dest)
        } catch {
          const backup = dest + '.old'
          try { fs.unlinkSync(backup) } catch {}
          fs.renameSync(dest, backup)
          fs.copyFileSync(filePath, dest)
          try { fs.unlinkSync(backup) } catch {}
        }
      } else {
        fs.copyFileSync(filePath, dest)
      }

      // Try to parse version from filename
      const versionMatch = filePath.match(/(\d+\.\d+\.\d+)/)
      const version = versionMatch ? versionMatch[1] : 'imported'
      metaStore.updateSettings({ winswVersion: version })

      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw', downloaded: 0, total: 0, percent: 100, speed: 0,
        phase: 'done',
      })

    } catch (err: any) {
      this.sendProgress(mainWindow, requestId, {
        binary: 'winsw', downloaded: 0, total: 0, percent: 0, speed: 0,
        phase: 'error',
        error: err.message,
      })
      throw err
    }
  }

  // ===== Private helpers =====

  /**
   * Send progress event to renderer.
   */
  private sendProgress(
    mainWindow: BrowserWindow,
    requestId: string,
    progress: Omit<DownloadProgress, never>
  ): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('download:progress', { requestId, ...progress })
    }
  }

  /**
   * Fetch JSON from a URL.
   */
  private fetchJson(url: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const options: https.RequestOptions = {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept': 'application/vnd.github.v3+json',
        },
      }

      https.get(url, options, (res) => {
        // Handle redirects
        if (res.statusCode === 301 || res.statusCode === 302) {
          const location = res.headers.location
          if (location) {
            this.fetchJson(location).then(resolve).catch(reject)
            return
          }
        }

        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`))
          return
        }

        let body = ''
        res.on('data', (chunk) => body += chunk)
        res.on('end', () => {
          try {
            resolve(JSON.parse(body))
          } catch {
            reject(new Error('Failed to parse JSON response'))
          }
        })
        res.on('error', reject)
      }).on('error', reject)
    })
  }

  /**
   * Download a file with progress tracking.
   * Follows redirects (GitHub download URLs redirect to S3).
   */
  private downloadFile(
    url: string,
    destPath: string,
    onProgress: (downloaded: number, total: number, speed: number) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const file = fs.createWriteStream(destPath)
      let downloaded = 0
      let total = 0
      let lastTime = Date.now()
      let lastDownloaded = 0
      const requestId = path.basename(destPath)

      const handleResponse = (res: http.IncomingMessage) => {
        // Handle redirect
        if (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307) {
          const location = res.headers.location
          if (location) {
            file.close()
            try { fs.unlinkSync(destPath) } catch {}
            const newReq = this.makeRequest(location, handleResponse, reject, requestId)
            this.activeRequests.set(requestId, newReq)
            return
          }
        }

        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`))
          return
        }

        total = parseInt(res.headers['content-length'] ?? '0', 10)

        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length
          const now = Date.now()
          const elapsed = (now - lastTime) / 1000
          if (elapsed >= 0.5) {
            const speed = (downloaded - lastDownloaded) / elapsed
            onProgress(downloaded, total, Math.round(speed))
            lastTime = now
            lastDownloaded = downloaded
          }
        })

        res.pipe(file)

        file.on('finish', () => {
          file.close()
          onProgress(downloaded, total || downloaded, 0)
          this.activeRequests.delete(requestId)
          resolve()
        })

        file.on('error', (err) => {
          try { fs.unlinkSync(destPath) } catch {}
          this.activeRequests.delete(requestId)
          reject(err)
        })
      }

      const req = this.makeRequest(url, handleResponse, reject, requestId)
      this.activeRequests.set(requestId, req)
    })
  }

  /**
   * Make an HTTP/HTTPS request.
   */
  private makeRequest(
    url: string,
    onResponse: (res: http.IncomingMessage) => void,
    onError: (err: Error) => void,
    _requestId: string
  ): http.ClientRequest {
    const client = url.startsWith('https') ? https : http
    const options: http.RequestOptions = {
      headers: { 'User-Agent': USER_AGENT },
    }

    return client.get(url, options, onResponse).on('error', (err) => {
      this.activeRequests.delete(_requestId)
      onError(err)
    })
  }

  /**
   * Extract frpc.exe from a downloaded zip file.
   * Uses PowerShell's Expand-Archive on Windows.
   */
  private async extractFrpcFromZip(zipPath: string, destFrpcPath: string): Promise<void> {
    const tempExtractDir = path.join(path.dirname(zipPath), 'extract_temp')

    // Clean up previous extraction
    try { fs.rmSync(tempExtractDir, { recursive: true, force: true }) } catch {}

    // Use PowerShell to extract zip
    const psScript = `Expand-Archive -Path '${zipPath}' -DestinationPath '${tempExtractDir}' -Force`

    await new Promise<void>((resolve, reject) => {
      exec(`powershell -NoProfile -NonInteractive -Command "${psScript}"`, (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`Extraction failed: ${err.message}. stderr: ${stderr}`))
        } else {
          resolve()
        }
      })
    })

    // Find frpc.exe in extracted directory (could be in a subfolder)
    const frpcExe = this.findFile(tempExtractDir, 'frpc.exe')
    if (!frpcExe) {
      // List what was extracted for debugging
      const contents = this.listDirRecursive(tempExtractDir)
      throw new Error(`frpc.exe not found in extracted zip. Contents:\n${contents}`)
    }

    // Ensure target directory exists
    const destDir = path.dirname(destFrpcPath)
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true })
    }

    // If existing frpc.exe is locked (by a running service), we can't overwrite directly.
    // Try to overwrite, and if it fails, rename the old file first.
    try {
      if (fs.existsSync(destFrpcPath)) {
        fs.copyFileSync(frpcExe, destFrpcPath)
      } else {
        fs.copyFileSync(frpcExe, destFrpcPath)
      }
    } catch (err: any) {
      // File might be locked. Try renaming old file first.
      if (fs.existsSync(destFrpcPath)) {
        const backupPath = destFrpcPath + '.old'
        try { fs.unlinkSync(backupPath) } catch {}
        fs.renameSync(destFrpcPath, backupPath)
        fs.copyFileSync(frpcExe, destFrpcPath)
        try { fs.unlinkSync(backupPath) } catch {}
      } else {
        throw err
      }
    }

    // Clean up extracted temp directory
    try { fs.rmSync(tempExtractDir, { recursive: true, force: true }) } catch {}
  }

  /**
   * Recursively find a file by name.
   */
  private findFile(dir: string, filename: string): string | null {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        const found = this.findFile(fullPath, filename)
        if (found) return found
      } else if (entry.name.toLowerCase() === filename.toLowerCase()) {
        return fullPath
      }
    }
    return null
  }

  /**
   * List directory contents recursively (for error messages).
   */
  private listDirRecursive(dir: string, prefix = ''): string {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    let result = ''
    for (const entry of entries) {
      result += `${prefix}${entry.name}${entry.isDirectory() ? '/' : ''}\n`
      if (entry.isDirectory()) {
        result += this.listDirRecursive(path.join(dir, entry.name), prefix + '  ')
      }
    }
    return result
  }

  /**
   * Compare two version strings.
   * Returns: -1 if a < b, 0 if a == b, 1 if a > b
   */
  private compareVersions(a: string | null, b: string): number {
    if (!a) return -1
    const partsA = a.replace(/^v/, '').split('.').map(Number)
    const partsB = b.replace(/^v/, '').split('.').map(Number)
    const maxLen = Math.max(partsA.length, partsB.length)
    for (let i = 0; i < maxLen; i++) {
      const va = partsA[i] ?? 0
      const vb = partsB[i] ?? 0
      if (va < vb) return -1
      if (va > vb) return 1
    }
    return 0
  }
}

export const downloadManager = new DownloadManager()
