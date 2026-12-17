import * as fs from 'fs'
import * as path from 'path'
import { paths } from './Paths'
import type { Profile } from '../../shared/types'

/**
 * Reads and tails frpc log files for real-time log display.
 */
export class LogTail {

  /**
   * Read last N lines of a profile's log.
   */
  read(profile: Profile, maxLines = 500): string[] {
    const logFile = path.join(paths.profileLogDir(profile.id), 'frpc.log')
    if (!fs.existsSync(logFile)) return []

    try {
      const stat = fs.statSync(logFile)
      const fileSize = stat.size

      // For large files, read only the last portion
      const readSize = Math.min(fileSize, 64 * 1024) // last 64KB
      const buffer = Buffer.alloc(readSize)
      const fd = fs.openSync(logFile, 'r')
      fs.readSync(fd, buffer, 0, readSize, fileSize - readSize)
      fs.closeSync(fd)

      const content = buffer.toString('utf-8')
      const lines = content.split(/\r?\n/).filter(l => l.trim())
      return lines.slice(-maxLines)
    } catch {
      return []
    }
  }

  /**
   * Read the entire log file (with size cap).
   */
  readAll(profile: Profile, maxSize = 1024 * 1024): string {
    const logFile = path.join(paths.profileLogDir(profile.id), 'frpc.log')
    if (!fs.existsSync(logFile)) return ''

    try {
      const stat = fs.statSync(logFile)
      if (stat.size > maxSize) {
        // Read only the last maxSize bytes
        const fd = fs.openSync(logFile, 'r')
        const buffer = Buffer.alloc(maxSize)
        fs.readSync(fd, buffer, 0, maxSize, stat.size - maxSize)
        fs.closeSync(fd)
        return buffer.toString('utf-8')
      }
      return fs.readFileSync(logFile, 'utf-8')
    } catch {
      return ''
    }
  }

  /**
   * Clear the log file.
   */
  clear(profile: Profile): void {
    const logFile = path.join(paths.profileLogDir(profile.id), 'frpc.log')
    if (fs.existsSync(logFile)) {
      fs.writeFileSync(logFile, '', 'utf-8')
    }
  }
}

export const logTail = new LogTail()
