import { execFile } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs'
import * as path from 'path'
import { paths } from './Paths'
import { metaStore } from './MetaStore'
import { sanitizeServiceId } from '../../shared/utils'
import type { Profile, ServiceStatus } from '../../shared/types'

const execFileAsync = promisify(execFile)

/**
 * Manages Windows services via WinSW.
 * Each profile gets its own WinSW exe + XML config.
 *
 * Service naming: FrpClient_<sanitized_id>
 * WinSW exe:     bin\FrpClient_<id>.exe (copy of winsw-template.exe)
 * WinSW XML:     bin\FrpClient_<id>.xml
 */
export class ServiceManager {

  /**
   * Generate the WinSW XML config for a profile.
   */
  private generateWinSWXml(profile: Profile): string {
    const logDir = paths.profileLogDir(profile.id)
    const escapedFrpcPath = paths.frpcPath.replace(/&/g, '&amp;')
    const escapedConfigPath = profile.configPath.replace(/&/g, '&amp;')

    return `<?xml version="1.0" encoding="UTF-8"?>
<service>
  <id>${profile.serviceName}</id>
  <name>FRP Client - ${profile.name}</name>
  <description>FRP reverse proxy client (${profile.description ?? profile.id})</description>
  <executable>${escapedFrpcPath}</executable>
  <arguments>-c "${escapedConfigPath}"</arguments>
  <workingdirectory>${path.dirname(paths.frpcPath).replace(/&/g, '&amp;')}</workingdirectory>
  <logpath>${logDir.replace(/&/g, '&amp;')}</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>3</keepFiles>
  </log>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="20 sec"/>
  <onfailure action="restart" delay="60 sec"/>
  <onfailure action="none" delay="10 sec"/>
  <startmode>Automatic</startmode>
  <stopparentprocessfirst>false</stopparentprocessfirst>
  <stoptimeout>15 sec</stoptimeout>
</service>`
  }

  /**
   * Install a profile as a Windows service.
   * - Creates WinSW exe copy + XML config
   * - Runs winsw install + start
   * Requires admin privileges.
   */
  async install(profile: Profile): Promise<void> {
    const winswExe = paths.profileWinswPath(profile.serviceName)
    const winswXml = paths.profileWinswXmlPath(profile.serviceName)

    // 1. Ensure log directory exists
    const logDir = paths.profileLogDir(profile.id)
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true })
    }

    // 2. Copy winsw template to profile-specific exe
    if (!fs.existsSync(paths.winswTemplatePath)) {
      throw new Error(`WinSW template not found at ${paths.winswTemplatePath}`)
    }
    fs.copyFileSync(paths.winswTemplatePath, winswExe)

    // 3. Generate and write XML config
    fs.writeFileSync(winswXml, this.generateWinSWXml(profile), 'utf-8')

    // 4. Install service (elevated) — skip if already registered (e.g. retry after partial install)
    const alreadyInstalled = await this.isInstalled(profile.serviceName)
    if (!alreadyInstalled) {
      await this.elevateExec(winswExe, ['install'])

      // 5. Verify service actually registered
      const installed = await this.isInstalled(profile.serviceName)
      if (!installed) {
        throw new Error('SERVICE_NOT_FOUND:' + profile.serviceName)
      }
    }

    // 6. Start service (tolerate "already running" — means success)
    try {
      await this.elevateExec(winswExe, ['start'])
    } catch (err: any) {
      const msg = String(err.message ?? '')
      const status = await this.getStatus(profile.serviceName)
      if (status !== 'running' && !/ALREADY|EXIST|1056|1053/i.test(msg)) {
        throw err
      }
      // Already running — treat as success
    }

    // 7. Update meta
    metaStore.updateProfile(profile.id, { mode: 'service' })
  }

  /**
   * Uninstall a profile's Windows service.
   * Stops, uninstalls, and cleans up WinSW files.
   */
  async uninstall(profile: Profile): Promise<void> {
    const winswExe = paths.profileWinswPath(profile.serviceName)
    const winswXml = paths.profileWinswXmlPath(profile.serviceName)

    // 1. Stop service if running
    try {
      await this.elevateExec(winswExe, ['stop'])
    } catch {
      // Service might already be stopped
    }

    // 2. Uninstall service
    try {
      await this.elevateExec(winswExe, ['uninstall'])
    } catch {
      // Service might not be installed
    }

    // 3. Clean up WinSW files
    try { fs.unlinkSync(winswExe) } catch {}
    try { fs.unlinkSync(winswXml) } catch {}

    // 4. Update meta
    metaStore.updateProfile(profile.id, { mode: 'stopped' })
  }

  /**
   * Start a profile's service.
   */
  async start(profile: Profile): Promise<void> {
    const winswExe = paths.profileWinswPath(profile.serviceName)
    await this.elevateExec(winswExe, ['start'])
  }

  /**
   * Stop a profile's service.
   */
  async stop(profile: Profile): Promise<void> {
    const winswExe = paths.profileWinswPath(profile.serviceName)
    await this.elevateExec(winswExe, ['stop'])
  }

  /**
   * Restart a profile's service.
   */
  async restart(profile: Profile): Promise<void> {
    const winswExe = paths.profileWinswPath(profile.serviceName)
    await this.elevateExec(winswExe, ['restart'])
  }

  /**
   * Check if a service is installed.
   */
  async isInstalled(serviceName: string): Promise<boolean> {
    try {
      await execFileAsync('sc', ['query', serviceName])
      return true
    } catch {
      return false
    }
  }

  /**
   * Query a single service status.
   */
  async getStatus(serviceName: string): Promise<ServiceStatus> {
    try {
      const { stdout } = await execFileAsync('sc', ['query', serviceName])
      return this.parseServiceStatus(stdout)
    } catch {
      return 'not-installed'
    }
  }

  /**
   * Query all FrpClient services at once (more efficient than individual queries).
   */
  async getAllStatus(): Promise<Map<string, ServiceStatus>> {
    const result = new Map<string, ServiceStatus>()
    try {
      const { stdout } = await execFileAsync('sc', ['query', 'type=', 'service', 'state=', 'all'])
      // Parse all FrpClient_ services from output
      const services = stdout.split(/\r?\n\r?\n/)
      for (const block of services) {
        const nameMatch = block.match(/SERVICE_NAME:\s*(FrpClient_\S+)/)
        const stateMatch = block.match(/STATE\s*:\s*\d+\s*(\w+)/)
        if (nameMatch && stateMatch) {
          const name = nameMatch[1]
          const state = stateMatch[1].toUpperCase()
          result.set(name, this.mapWindowsState(state))
        }
      }
    } catch {
      // sc query failed
    }
    return result
  }

  /**
   * Parse sc query output for service status.
   */
  private parseServiceStatus(stdout: string): ServiceStatus {
    const stateMatch = stdout.match(/STATE\s*:\s*\d+\s*(\w+)/)
    if (!stateMatch) return 'unknown'
    return this.mapWindowsState(stateMatch[1].toUpperCase())
  }

  private mapWindowsState(state: string): ServiceStatus {
    switch (state) {
      case 'RUNNING': return 'running'
      case 'STOPPED': return 'stopped'
      case 'START_PENDING': return 'starting'
      case 'STOP_PENDING': return 'stopping'
      case 'PAUSED': return 'stopped'
      default: return 'unknown'
    }
  }

  /**
   * Execute a command with UAC elevation via PowerShell.
   * This triggers the Windows UAC prompt asking for admin permission.
   *
   * Script and error messages are pure ASCII to avoid GBK/UTF-8 encoding issues.
   */
  private async elevateExec(exe: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
    const escapedExe = exe.replace(/'/g, "''")
    const escapedArgs = args.join(' ').replace(/'/g, "''")
    const script = [
      '$ErrorActionPreference = "Stop"',
      `$p = Start-Process -FilePath '${escapedExe}' -ArgumentList '${escapedArgs}' -Verb RunAs -Wait -PassThru`,
      'if ($p -eq $null) { exit 1 }',
      'if ($p.ExitCode -ne $null -and $p.ExitCode -ne 0) { exit $p.ExitCode }',
      'exit 0',
    ].join('; ')

    try {
      const { stdout, stderr } = await execFileAsync('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        script
      ], { timeout: 120000 })
      return { stdout, stderr }
    } catch (err: any) {
      const msg = String(err.message ?? err)
      // UAC declined — common patterns (English + known locale variants)
      if (/canceled|cancelled|denied|operation canceled/i.test(msg)) {
        throw new Error('UAC_DECLINED')
      }
      // Strip PowerShell noise after "+ CategoryInfo" / "+ FullyQualified"
      const noiseIdx = msg.search(/\+\s+(CategoryInfo|FullyQualified)/)
      const clean = noiseIdx > 0 ? msg.slice(0, noiseIdx).trim() : msg
      // Return ASCII-safe error; UI translates
      throw new Error('ELEVATE_FAILED: ' + clean.replace(/[^\x20-\x7E]/g, ''))
    }
  }
}

export const serviceManager = new ServiceManager()
