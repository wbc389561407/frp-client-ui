import * as fs from 'fs'
import * as path from 'path'
import { paths } from './Paths'
import type { MetaData, Profile } from '../../shared/types'

/**
 * Manages meta.json - the central registry of all profiles.
 * This is the single source of truth for what profiles exist and their mode.
 */
export class MetaStore {
  private meta: MetaData | null = null

  constructor() {
    paths.ensureDirs()
  }

  /**
   * Load meta.json from disk.
   */
  load(): MetaData {
    if (this.meta) return this.meta

    let needsSave = false

    if (!fs.existsSync(paths.metaPath)) {
      // First run: create default meta
      this.meta = this.createDefault()
      needsSave = true
    } else {
      const raw = fs.readFileSync(paths.metaPath, 'utf-8')
      const loaded = JSON.parse(raw)
      // Merge with defaults to ensure new fields exist on older meta files
      const def = this.createDefault()
      this.meta = {
        version: def.version,
        profiles: loaded.profiles ?? [],
        settings: { ...def.settings, ...loaded.settings },
      }
      // Always re-save to persist merged settings
      needsSave = true
    }

    // Ensure binary version info is set if binaries exist but versions are empty
    const binDir = paths.binDir
    if (fs.existsSync(paths.frpcPath) && !this.meta.settings.frpcVersion) {
      this.meta.settings.frpcVersion = '0.72.1'
      needsSave = true
    }
    if (fs.existsSync(paths.winswTemplatePath) && !this.meta.settings.winswVersion) {
      this.meta.settings.winswVersion = '2.15.0'
      needsSave = true
    }

    if (needsSave) {
      this.save()
    }

    return this.meta!
  }

  /**
   * Save meta.json to disk.
   */
  save(): void {
    if (!this.meta) return
    paths.ensureDirs()
    fs.writeFileSync(paths.metaPath, JSON.stringify(this.meta, null, 2), 'utf-8')
  }

  /**
   * List all profiles.
   */
  listProfiles(): Profile[] {
    return this.load().profiles
  }

  /**
   * Get a single profile by id.
   */
  getProfile(id: string): Profile | undefined {
    return this.load().profiles.find(p => p.id === id)
  }

  /**
   * Add a new profile.
   */
  addProfile(profile: Profile): void {
    const meta = this.load()
    meta.profiles.push(profile)
    this.save()
  }

  /**
   * Update an existing profile.
   */
  updateProfile(id: string, updates: Partial<Profile>): Profile | undefined {
    const meta = this.load()
    const idx = meta.profiles.findIndex(p => p.id === id)
    if (idx === -1) return undefined

    meta.profiles[idx] = {
      ...meta.profiles[idx],
      ...updates,
      id, // don't allow id change
      updatedAt: new Date().toISOString(),
    }
    this.save()
    return meta.profiles[idx]
  }

  /**
   * Remove a profile from meta.
   */
  removeProfile(id: string): void {
    const meta = this.load()
    meta.profiles = meta.profiles.filter(p => p.id !== id)
    this.save()
  }

  /**
   * Update app settings.
   */
  updateSettings(updates: Partial<MetaData['settings']>): void {
    const meta = this.load()
    meta.settings = { ...meta.settings, ...updates }
    this.save()
  }

  /**
   * Get settings.
   */
  getSettings(): MetaData['settings'] {
    return this.load().settings
  }

  private createDefault(): MetaData {
    return {
      version: '1.0.0',
      profiles: [],
      settings: {
        frpcVersion: '0.72.1',
        frpcPath: paths.frpcPath,
        winswPath: paths.winswTemplatePath,
        winswVersion: '2.15.0',
        dataDir: paths.dataDir,
        minimizeToTray: true,
        closeToTray: true,
        frpRepo: 'fatedier/frp',
        winswRepo: 'winsw/winsw',
      },
    }
  }
}

export const metaStore = new MetaStore()
