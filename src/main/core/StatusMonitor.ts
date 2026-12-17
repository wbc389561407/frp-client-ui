import * as fs from 'fs'
import * as path from 'path'
import { paths } from './Paths'
import { metaStore } from './MetaStore'
import { serviceManager } from './ServiceManager'
import { processManager } from './ProcessManager'
import type { Profile, ProfileStatus, ServiceStatus, ProxyStatusItem, ProxyType } from '../../shared/types'

/**
 * Monitors the status of all profiles.
 * - For service mode: queries Windows service status via sc query
 * - For normal mode: checks child process status
 * - Reads log tails for display
 * - Parses proxy status from frpc logs
 */
export class StatusMonitor {
  private interval: ReturnType<typeof setInterval> | null = null
  private intervalMs = 5000

  /**
   * Start periodic status polling.
   * Callback is called every interval with a map of profileId -> ProfileStatus.
   */
  start(callback: (statuses: Map<string, ProfileStatus>) => void): void {
    // Immediately poll once
    this.poll().then(callback).catch(() => {})
    // Then set interval
    this.interval = setInterval(() => {
      this.poll().then(callback).catch(() => {})
    }, this.intervalMs)
  }

  /**
   * Stop polling.
   */
  stop(): void {
    if (this.interval) {
      clearInterval(this.interval)
      this.interval = null
    }
  }

  /**
   * Poll status for all profiles once.
   */
  async poll(): Promise<Map<string, ProfileStatus>> {
    const profiles = metaStore.listProfiles()
    const results = new Map<string, ProfileStatus>()

    // Batch query all services at once (more efficient)
    const allServiceStatus = await serviceManager.getAllStatus()

    for (const profile of profiles) {
      const status = await this.getProfileStatus(profile, allServiceStatus)
      results.set(profile.id, status)
    }

    return results
  }

  /**
   * Get status for a single profile.
   */
  async getProfileStatus(
    profile: Profile,
    preloadedStatuses?: Map<string, ServiceStatus>
  ): Promise<ProfileStatus> {
    let serviceStatus: ServiceStatus = 'not-installed'
    let processRunning = false
    let pid: number | undefined

    if (profile.mode === 'service') {
      if (preloadedStatuses) {
        serviceStatus = preloadedStatuses.get(profile.serviceName) ?? 'not-installed'
      } else {
        serviceStatus = await serviceManager.getStatus(profile.serviceName)
      }
    } else if (profile.mode === 'normal') {
      processRunning = processManager.isRunning(profile.id)
      pid = processManager.getPid(profile.id)
    }

    // Read log tail
    const logTail = this.readLogTail(profile)

    // Parse proxy status from logs
    const proxyStatus = this.parseProxyStatus(logTail)

    // Calculate uptime (approximate from log)
    const uptime = this.parseUptime(logTail)

    return {
      profileId: profile.id,
      mode: profile.mode,
      serviceStatus,
      processRunning,
      pid,
      uptime,
      logTail: logTail.slice(-200),
      proxyStatus,
    }
  }

  /**
   * Read last N lines of a profile's log.
   */
  private readLogTail(profile: Profile, maxLines = 200): string[] {
    const logFile = path.join(paths.profileLogDir(profile.id), 'frpc.log')
    if (!fs.existsSync(logFile)) return []

    try {
      const content = fs.readFileSync(logFile, 'utf-8')
      const lines = content.split(/\r?\n/).filter(l => l.trim())
      return lines.slice(-maxLines)
    } catch {
      return []
    }
  }

  /**
   * Parse proxy status from frpc log lines.
   * Looks for lines like:
   *   "proxy 'ssh' started"
   *   "proxy 'ssh' connect to server error"
   */
  private parseProxyStatus(logLines: string[]): ProxyStatusItem[] {
    const items = new Map<string, ProxyStatusItem>()

    // Scan from the end to get the most recent status per proxy
    for (let i = logLines.length - 1; i >= 0; i--) {
      const line = logLines[i]

      // Match: start proxy
      const startMatch = line.match(/proxy\s+'(\w+)'.*started/i) ||
                         line.match(/\[(\w+)\].*start proxy/i) ||
                         line.match(/\[proxy\]\s+\[?(\w+)\]?.*running/i)
      if (startMatch) {
        const name = startMatch[1]
        if (!items.has(name)) {
          items.set(name, {
            name,
            type: 'tcp' as ProxyType, // type not always in log, default
            status: 'online',
            localAddr: '',
          })
        }
      }

      // Match: proxy error / reconnect
      const errorMatch = line.match(/proxy\s+'(\w+)'.*error/i) ||
                         line.match(/\[(\w+)\].*connect.*error/i) ||
                         line.match(/\[(\w+)\].*reconnect/i)
      if (errorMatch) {
        const name = errorMatch[1]
        if (!items.has(name)) {
          items.set(name, {
            name,
            type: 'tcp' as ProxyType,
            status: 'reconnecting',
            localAddr: '',
          })
        }
      }
    }

    return Array.from(items.values())
  }

  /**
   * Parse uptime from log (rough estimate).
   */
  private parseUptime(logLines: string[]): string | undefined {
    if (logLines.length === 0) return undefined

    // Find the first log entry with a timestamp
    for (const line of logLines.slice(0, 10)) {
      const match = line.match(/(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2})/)
      if (match) {
        const start = new Date(match[1].replace(/\//g, '-'))
        const now = new Date()
        const diffMs = now.getTime() - start.getTime()
        if (diffMs > 0) {
          const hours = Math.floor(diffMs / 3600000)
          const mins = Math.floor((diffMs % 3600000) / 60000)
          if (hours > 0) return `${hours}h ${mins}m`
          return `${mins}m`
        }
      }
    }
    return undefined
  }
}

export const statusMonitor = new StatusMonitor()
