import * as fs from 'fs'
import * as path from 'path'
import { paths } from './Paths'
import { metaStore } from './MetaStore'
import { configManager } from './ConfigManager'
import { serviceManager } from './ServiceManager'
import { processManager } from './ProcessManager'
import { generateId, sanitizeServiceId } from '../../shared/utils'
import type { Profile, FrpcConfig, ProfileMode } from '../../shared/types'

/**
 * High-level profile operations.
 * Orchestrates ConfigManager, ServiceManager, and ProcessManager
 * to provide unified create/delete/switch operations.
 */
export class ProfileManager {

  /**
   * Create a new profile with default config.
   * Does not auto-start - user chooses mode after creation.
   */
  create(name: string, description?: string): Profile {
    const id = generateId(name)
    const serviceName = sanitizeServiceId(id)
    const configPath = paths.profileConfigPath(id)
    const logDir = paths.profileLogDir(id)
    const now = new Date().toISOString()

    // Ensure directories exist
    paths.ensureDirs()
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true })
    }
    const configDir = path.dirname(configPath)
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true })
    }

    // Create default config TOML file immediately
    const defaultConfig = configManager.createDefaultConfig()
    configManager.saveConfig(configPath, defaultConfig)

    // Create profile entry
    const profile: Profile = {
      id,
      name,
      description,
      serviceName,
      mode: 'stopped',
      configPath,
      logDir,
      frpcVersion: metaStore.getSettings().frpcVersion,
      autoStart: true,
      createdAt: now,
      updatedAt: now,
    }

    metaStore.addProfile(profile)
    return profile
  }

  /**
   * Delete a profile entirely.
   * - Uninstall service if in service mode
   * - Stop process if in normal mode
   * - Delete config file and logs
   * - Remove from meta
   */
  async delete(id: string): Promise<void> {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)

    // Stop and cleanup based on mode
    if (profile.mode === 'service') {
      await serviceManager.uninstall(profile)
    } else if (profile.mode === 'normal') {
      processManager.stop(id)
    }

    // Delete config file
    try { fs.unlinkSync(profile.configPath) } catch {}

    // Delete log directory
    try { fs.rmSync(profile.logDir, { recursive: true, force: true }) } catch {}

    // Delete WinSW files (in case they linger)
    try { fs.unlinkSync(paths.profileWinswPath(profile.serviceName)) } catch {}
    try { fs.unlinkSync(paths.profileWinswXmlPath(profile.serviceName)) } catch {}

    // Remove from meta
    metaStore.removeProfile(id)
  }

  /**
   * Update profile metadata (name, description, autoStart).
   */
  update(id: string, updates: Partial<Pick<Profile, 'name' | 'description' | 'autoStart'>>): Profile | undefined {
    return metaStore.updateProfile(id, updates)
  }

  /**
   * Get a profile's config.
   */
  getConfig(id: string): FrpcConfig {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)
    return configManager.loadConfig(profile.configPath)
  }

  /**
   * Save a profile's config to TOML file.
   * Validation errors are returned as warnings but do NOT block the write.
   */
  saveConfig(id: string, config: FrpcConfig): { warnings: string[] } {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)

    // Validate but don't block — return warnings to UI
    const warnings = configManager.validate(config)

    // Ensure config directory exists
    const configDir = path.dirname(profile.configPath)
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true })
    }

    // Always write the file, even if there are validation warnings
    configManager.saveConfig(profile.configPath, config)
    metaStore.updateProfile(id, {})

    return { warnings }
  }

  /**
   * Get raw TOML content.
   */
  getRawConfig(id: string): string {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)
    return configManager.getRaw(profile.configPath)
  }

  /**
   * Set raw TOML content.
   */
  setRawConfig(id: string, raw: string): void {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)
    configManager.setRaw(profile.configPath, raw)
    metaStore.updateProfile(id, {})
  }

  /**
   * Switch a profile's mode between service and normal.
   */
  async switchMode(id: string, newMode: ProfileMode): Promise<void> {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)
    if (profile.mode === newMode) return

    // Stop current mode
    if (profile.mode === 'service') {
      await serviceManager.uninstall(profile)
    } else if (profile.mode === 'normal') {
      processManager.stop(id)
    }

    // Start new mode
    if (newMode === 'service') {
      // Reload profile (mode was updated by uninstall)
      const updated = metaStore.getProfile(id)!
      await serviceManager.install(updated)
    } else if (newMode === 'normal') {
      const updated = metaStore.getProfile(id)!
      processManager.start(updated)
    } else {
      // stopped mode - just update meta
      metaStore.updateProfile(id, { mode: 'stopped' })
    }
  }

  /**
   * Start a profile in its current mode.
   */
  async start(id: string): Promise<void> {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)

    if (profile.mode === 'service') {
      await serviceManager.start(profile)
    } else if (profile.mode === 'normal') {
      processManager.start(profile)
    } else {
      // stopped - start in normal mode as default
      processManager.start(profile)
    }
  }

  /**
   * Stop a profile.
   */
  async stop(id: string): Promise<void> {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)

    if (profile.mode === 'service') {
      await serviceManager.stop(profile)
    } else if (profile.mode === 'normal') {
      processManager.stop(id)
    }
  }

  /**
   * Restart a profile.
   */
  async restart(id: string): Promise<void> {
    const profile = metaStore.getProfile(id)
    if (!profile) throw new Error(`Profile ${id} not found`)

    if (profile.mode === 'service') {
      await serviceManager.restart(profile)
    } else if (profile.mode === 'normal') {
      processManager.restart(profile)
    }
  }
}

export const profileManager = new ProfileManager()
