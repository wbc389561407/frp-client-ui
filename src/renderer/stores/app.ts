import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Profile, ProfileStatus, FrpcConfig } from '@shared/types'

// Window API type (exposed by preload)
declare global {
  interface Window {
    api: {
      config: any
      profile: any
      service: any
      process: any
      mode: any
      log: any
      app: any
      download: {
        checkFrpc: () => Promise<any>
        checkWinsw: () => Promise<any>
        getFrpcReleases: () => Promise<any>
        getWinswReleases: () => Promise<any>
        downloadFrpc: (url: string, version: string) => Promise<any>
        downloadWinsw: (url: string, version: string) => Promise<any>
        getBinaryStatus: (binary: string) => Promise<any>
        getAllBinaryStatus: () => Promise<any>
        cancel: (requestId: string) => Promise<any>
        openFileDialog: (filterType: string) => Promise<any>
        importFrpc: (filePath: string) => Promise<any>
        importWinsw: (filePath: string) => Promise<any>
      }
      onStatusUpdate: (callback: (statuses: any) => void) => void
      onDownloadProgress: (callback: (progress: any) => void) => void
      window: {
        minimize: () => void
        toggleMaximize: () => void
        close: () => void
      }
    }
  }
}

export const useAppStore = defineStore('app', () => {
  const profiles = ref<Profile[]>([])
  const statuses = ref<Map<string, ProfileStatus>>(new Map())
  const currentProfileId = ref<string | null>(null)
  const currentConfig = ref<FrpcConfig | null>(null)
  const loading = ref(false)
  const appVersion = ref('')
  const dataDir = ref('')
  const frpcInfo = ref<{ frpcExists: boolean; winswExists: boolean; frpcPath?: string; winswPath?: string } | null>(null)
  const downloadProgress = ref<{ binary: string; phase: string; percent: number; speed: number; error?: string } | null>(null)
  const binaryStatus = ref<{ frpc: any; winsw: any } | null>(null)

  // Computed
  const profilesWithStatus = computed(() => {
    return profiles.value.map(p => ({
      ...p,
      status: statuses.value.get(p.id),
    }))
  })

  // Actions
  async function loadProfiles() {
    loading.value = true
    const res = await window.api.profile.list()
    if (res.success) {
      profiles.value = res.data
    }
    loading.value = false
  }

  async function createProfile(name: string, description?: string) {
    const res = await window.api.profile.create(name, description)
    if (res.success) {
      await loadProfiles()
      return res.data
    }
    throw new Error(res.error)
  }

  async function deleteProfile(id: string) {
    const res = await window.api.profile.delete(id)
    if (res.success) {
      await loadProfiles()
    }
    return res
  }

  async function loadConfig(profileId: string) {
    const res = await window.api.config.load(profileId)
    if (res.success) {
      currentConfig.value = res.data
      currentProfileId.value = profileId
    }
    return res
  }

  async function saveConfig(profileId: string, config: FrpcConfig) {
    // IMPORTANT: Vue reactive Proxy objects cannot be structured-cloned over IPC.
    // Deep-copy to a plain object before sending.
    const plain = JSON.parse(JSON.stringify(config))
    return await window.api.config.save(profileId, plain)
  }

  async function startProfile(id: string) {
    return await window.api.service.start(id)
  }

  async function stopProfile(id: string) {
    return await window.api.service.stop(id)
  }

  async function restartProfile(id: string) {
    return await window.api.service.restart(id)
  }

  async function switchMode(id: string, mode: string) {
    return await window.api.mode.switch(id, mode)
  }

  async function refreshStatuses() {
    const res = await window.api.service.statusAll()
    if (res.success) {
      const map = new Map<string, ProfileStatus>()
      for (const [id, status] of Object.entries(res.data)) {
        map.set(id, status as ProfileStatus)
      }
      statuses.value = map
    }
  }

  function updateStatuses(data: Record<string, ProfileStatus>) {
    const map = new Map<string, ProfileStatus>()
    for (const [id, status] of Object.entries(data)) {
      map.set(id, status)
    }
    statuses.value = map
  }

  async function loadAppInfo() {
    const versionRes = await window.api.app.getVersion()
    if (versionRes.success) appVersion.value = versionRes.data

    const dirRes = await window.api.app.getDataDir()
    if (dirRes.success) dataDir.value = dirRes.data

    const frpcRes = await window.api.app.checkFrpc()
    if (frpcRes.success) frpcInfo.value = frpcRes.data

    const binRes = await window.api.download.getAllBinaryStatus()
    if (binRes.success) binaryStatus.value = binRes.data
  }

  async function checkFrpcUpdate() {
    return await window.api.download.checkFrpc()
  }

  async function checkWinswUpdate() {
    return await window.api.download.checkWinsw()
  }

  async function getFrpcReleases() {
    return await window.api.download.getFrpcReleases()
  }

  async function getWinswReleases() {
    return await window.api.download.getWinswReleases()
  }

  async function downloadFrpc(url: string, version: string) {
    downloadProgress.value = { binary: 'frpc', phase: 'downloading', percent: 0, speed: 0 }
    const res = await window.api.download.downloadFrpc(url, version)
    if (res.success) {
      // Refresh binary status
      const binRes = await window.api.download.getAllBinaryStatus()
      if (binRes.success) binaryStatus.value = binRes.data
    }
    return res
  }

  async function downloadWinsw(url: string, version: string) {
    downloadProgress.value = { binary: 'winsw', phase: 'downloading', percent: 0, speed: 0 }
    const res = await window.api.download.downloadWinsw(url, version)
    if (res.success) {
      const binRes = await window.api.download.getAllBinaryStatus()
      if (binRes.success) binaryStatus.value = binRes.data
    }
    return res
  }

  async function importFrpc() {
    const fileRes = await window.api.download.openFileDialog('frpc')
    if (!fileRes.success || fileRes.canceled) return { success: false, canceled: true }

    downloadProgress.value = { binary: 'frpc', phase: 'extracting', percent: 0, speed: 0 }
    const res = await window.api.download.importFrpc(fileRes.data)
    if (res.success) {
      const binRes = await window.api.download.getAllBinaryStatus()
      if (binRes.success) binaryStatus.value = binRes.data
    }
    return res
  }

  async function importWinsw() {
    const fileRes = await window.api.download.openFileDialog('winsw')
    if (!fileRes.success || fileRes.canceled) return { success: false, canceled: true }

    downloadProgress.value = { binary: 'winsw', phase: 'installing', percent: 0, speed: 0 }
    const res = await window.api.download.importWinsw(fileRes.data)
    if (res.success) {
      const binRes = await window.api.download.getAllBinaryStatus()
      if (binRes.success) binaryStatus.value = binRes.data
    }
    return res
  }

  function updateDownloadProgress(data: any) {
    downloadProgress.value = data
    if (data.phase === 'done' || data.phase === 'error') {
      // Auto-clear progress after a delay
      setTimeout(() => {
        if (downloadProgress.value?.phase === data.phase) {
          downloadProgress.value = null
        }
      }, 3000)
    }
  }

  return {
    profiles,
    statuses,
    currentProfileId,
    currentConfig,
    loading,
    appVersion,
    dataDir,
    frpcInfo,
    downloadProgress,
    binaryStatus,
    profilesWithStatus,
    loadProfiles,
    createProfile,
    deleteProfile,
    loadConfig,
    saveConfig,
    startProfile,
    stopProfile,
    restartProfile,
    switchMode,
    refreshStatuses,
    updateStatuses,
    loadAppInfo,
    checkFrpcUpdate,
    checkWinswUpdate,
    getFrpcReleases,
    getWinswReleases,
    downloadFrpc,
    downloadWinsw,
    importFrpc,
    importWinsw,
    updateDownloadProgress,
  }
})
