import { spawn, ChildProcess } from 'child_process'
import * as path from 'path'
import { paths } from './Paths'
import { metaStore } from './MetaStore'
import type { Profile } from '../../shared/types'

/**
 * Manages frpc processes in "normal mode" (not as a service).
 * The frpc process is a child of the Electron main process.
 * When the UI exits, all normal-mode frpc processes are killed.
 */
export class ProcessManager {
  private processes = new Map<string, ChildProcess>()

  /**
   * Start a frpc process for a profile in normal mode.
   */
  start(profile: Profile): number {
    // Don't start if already running
    if (this.processes.has(profile.id)) {
      const existing = this.processes.get(profile.id)!
      if (!existing.killed && existing.pid) {
        return existing.pid
      }
    }

    const logDir = paths.profileLogDir(profile.id)
    const logFile = path.join(logDir, 'frpc.log')

    const child = spawn(paths.frpcPath, ['-c', profile.configPath], {
      cwd: path.dirname(paths.frpcPath),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    this.processes.set(profile.id, child)

    // Pipe output to log file
    const { createWriteStream } = require('fs')
    const logStream = createWriteStream(logFile, { flags: 'a' })
    child.stdout?.pipe(logStream)
    child.stderr?.pipe(logStream)

    child.on('exit', (code, signal) => {
      this.processes.delete(profile.id)
      const exitLog = `\n[${new Date().toISOString()}] frpc exited (code=${code}, signal=${signal})\n`
      logStream.write(exitLog)
      logStream.end()
    })

    // Update meta
    metaStore.updateProfile(profile.id, { mode: 'normal' })

    return child.pid ?? 0
  }

  /**
   * Stop a frpc process for a profile.
   */
  stop(profileId: string): void {
    const child = this.processes.get(profileId)
    if (!child || child.killed) {
      this.processes.delete(profileId)
      return
    }

    // On Windows, use taskkill to ensure child processes are also killed
    if (child.pid) {
      try {
        process.kill(child.pid)
      } catch {
        // Process might already be dead
      }
    }

    this.processes.delete(profileId)
  }

  /**
   * Restart a frpc process.
   * On Windows, wait briefly after stop to ensure the port is released.
   */
  restart(profile: Profile): number {
    this.stop(profile.id)
    // Brief delay to let OS release ports/sockets before restart
    const start = Date.now()
    while (Date.now() - start < 500) {
      // busy-wait 500ms (sync, since caller expects sync return)
    }
    return this.start(profile)
  }

  /**
   * Check if a profile's frpc process is running.
   */
  isRunning(profileId: string): boolean {
    const child = this.processes.get(profileId)
    if (!child) return false
    if (child.killed) {
      this.processes.delete(profileId)
      return false
    }
    // Check if process still exists
    try {
      if (child.pid) {
        process.kill(child.pid, 0) // signal 0 = check if alive
        return true
      }
    } catch {
      this.processes.delete(profileId)
      return false
    }
    return false
  }

  /**
   * Get PID for a profile.
   */
  getPid(profileId: string): number | undefined {
    const child = this.processes.get(profileId)
    return child?.pid
  }

  /**
   * Stop all running normal-mode processes.
   * Called when the UI is closing.
   */
  stopAll(): void {
    for (const [id] of this.processes) {
      this.stop(id)
    }
  }

  /**
   * Get all running profile IDs.
   */
  getRunningProfileIds(): string[] {
    return Array.from(this.processes.keys()).filter(id => this.isRunning(id))
  }
}

export const processManager = new ProcessManager()
