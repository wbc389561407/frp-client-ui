<template>
  <div class="downloads-page">
    <div class="page-header">
      <div class="header-left">
        <button class="btn-secondary btn-sm" @click="$router.push('/')">&larr; 返回</button>
        <h1>下载管理</h1>
      </div>
      <button class="btn-secondary btn-sm" @click="checkAll">检查更新</button>
    </div>

    <!-- Download progress banner -->
    <div v-if="store.downloadProgress" class="card progress-banner" :class="progressClass">
      <div class="progress-info">
        <span class="progress-binary">{{ store.downloadProgress.binary === 'frpc' ? 'frpc.exe' : 'WinSW' }}</span>
        <span class="progress-phase">{{ phaseLabel }}</span>
        <span v-if="store.downloadProgress.phase === 'downloading'" class="progress-percent">
          {{ store.downloadProgress.percent }}%
        </span>
        <span v-if="store.downloadProgress.phase === 'downloading' && store.downloadProgress.speed > 0" class="progress-speed">
          {{ formatSpeed(store.downloadProgress.speed) }}
        </span>
      </div>
      <div class="progress-bar-container" v-if="store.downloadProgress.phase === 'downloading'">
        <div class="progress-bar" :style="{ width: store.downloadProgress.percent + '%' }"></div>
      </div>
      <div v-if="store.downloadProgress.error" class="progress-error">
        {{ store.downloadProgress.error }}
      </div>
    </div>

    <!-- frpc.exe section -->
    <div class="card section">
      <div class="binary-header">
        <div class="binary-info">
          <h2>frpc.exe</h2>
          <span class="badge" :class="frpcBadgeClass">
            {{ frpcStatusLabel }}
          </span>
        </div>
        <div class="binary-actions">
          <button class="btn-secondary btn-sm" @click="checkFrpc" :disabled="checkingFrpc">
            {{ checkingFrpc ? '检查中...' : '检查更新' }}
          </button>
          <button class="btn-secondary btn-sm" @click="importFrpc" :disabled="isDownloading">
            导入文件
          </button>
          <button class="btn-secondary btn-sm" @click="showFrpcReleases = !showFrpcReleases">
            {{ showFrpcReleases ? '收起历史版本' : '历史版本' }}
          </button>
        </div>
      </div>

      <div class="binary-details">
        <div class="detail-row">
          <span class="detail-label">当前版本</span>
          <span class="detail-value mono">{{ store.binaryStatus?.frpc?.version || '未安装' }}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">文件路径</span>
          <span class="detail-value mono">{{ store.binaryStatus?.frpc?.path || '-' }}</span>
        </div>
        <div class="detail-row" v-if="store.binaryStatus?.frpc?.fileSize">
          <span class="detail-label">文件大小</span>
          <span class="detail-value mono">{{ formatSize(store.binaryStatus.frpc.fileSize) }}</span>
        </div>
        <div class="detail-row" v-if="frpcCheckResult">
          <span class="detail-label">最新版本</span>
          <span class="detail-value mono">
            {{ frpcCheckResult.latest }}
            <span v-if="frpcCheckResult.hasUpdate" class="badge badge-warning">有更新</span>
            <span v-else class="badge badge-success">已是最新</span>
          </span>
        </div>
      </div>

      <!-- frpc update action -->
      <div v-if="frpcCheckResult?.hasUpdate" class="update-action">
        <p>发现新版本 <strong>{{ frpcCheckResult.latest }}</strong>，点击下方按钮下载并替换。</p>
        <div class="release-notes-preview" v-if="frpcCheckResult.releaseNotes">
          <details>
            <summary>查看更新内容</summary>
            <pre>{{ frpcCheckResult.releaseNotes }}</pre>
          </details>
        </div>
        <button
          class="btn-primary"
          @click="downloadFrpc(frpcCheckResult.downloadUrl, frpcCheckResult.latest)"
          :disabled="isDownloading"
        >
          {{ isDownloading && store.downloadProgress?.binary === 'frpc' ? '下载中...' : '下载并安装' }}
        </button>
      </div>

      <!-- frpc not installed -->
      <div v-if="!store.binaryStatus?.frpc?.exists && !frpcCheckResult" class="install-action">
        <p>frpc.exe 尚未安装，需要从 GitHub 下载。</p>
        <button class="btn-primary" @click="checkFrpc" :disabled="checkingFrpc">
          {{ checkingFrpc ? '获取版本信息...' : '获取最新版本并下载' }}
        </button>
      </div>

      <!-- frpc release history -->
      <div v-if="showFrpcReleases && frpcReleases.length > 0" class="release-history">
        <h3>历史版本</h3>
        <div v-for="rel in frpcReleases" :key="rel.tagName" class="release-item">
          <div class="release-item-header">
            <span class="release-tag">{{ rel.tagName }}</span>
            <span class="release-date">{{ formatDate(rel.publishedAt) }}</span>
            <button
              v-if="getFrpcAsset(rel)"
              class="btn-secondary btn-sm"
              @click="downloadFrpc(getFrpcAsset(rel)!.downloadUrl, rel.tagName.replace(/^v/, ''))"
              :disabled="isDownloading"
            >
              下载此版本
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- WinSW section -->
    <div class="card section">
      <div class="binary-header">
        <div class="binary-info">
          <h2>WinSW (winsw-template.exe)</h2>
          <span class="badge" :class="winswBadgeClass">
            {{ winswStatusLabel }}
          </span>
        </div>
        <div class="binary-actions">
          <button class="btn-secondary btn-sm" @click="checkWinsw" :disabled="checkingWinsw">
            {{ checkingWinsw ? '检查中...' : '检查更新' }}
          </button>
          <button class="btn-secondary btn-sm" @click="importWinsw" :disabled="isDownloading">
            导入文件
          </button>
          <button class="btn-secondary btn-sm" @click="showWinswReleases = !showWinswReleases">
            {{ showWinswReleases ? '收起历史版本' : '历史版本' }}
          </button>
        </div>
      </div>

      <div class="binary-details">
        <div class="detail-row">
          <span class="detail-label">当前版本</span>
          <span class="detail-value mono">{{ store.binaryStatus?.winsw?.version || '未安装' }}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">文件路径</span>
          <span class="detail-value mono">{{ store.binaryStatus?.winsw?.path || '-' }}</span>
        </div>
        <div class="detail-row" v-if="store.binaryStatus?.winsw?.fileSize">
          <span class="detail-label">文件大小</span>
          <span class="detail-value mono">{{ formatSize(store.binaryStatus.winsw.fileSize) }}</span>
        </div>
        <div class="detail-row" v-if="winswCheckResult">
          <span class="detail-label">最新版本</span>
          <span class="detail-value mono">
            {{ winswCheckResult.latest }}
            <span v-if="winswCheckResult.hasUpdate" class="badge badge-warning">有更新</span>
            <span v-else class="badge badge-success">已是最新</span>
          </span>
        </div>
      </div>

      <!-- WinSW update action -->
      <div v-if="winswCheckResult?.hasUpdate" class="update-action">
        <p>发现新版本 <strong>{{ winswCheckResult.latest }}</strong>。</p>
        <button
          class="btn-primary"
          @click="downloadWinsw(winswCheckResult.downloadUrl, winswCheckResult.latest)"
          :disabled="isDownloading"
        >
          {{ isDownloading && store.downloadProgress?.binary === 'winsw' ? '下载中...' : '下载并安装' }}
        </button>
      </div>

      <!-- WinSW not installed -->
      <div v-if="!store.binaryStatus?.winsw?.exists && !winswCheckResult" class="install-action">
        <p>WinSW 尚未安装，需要从 GitHub 下载。</p>
        <button class="btn-primary" @click="checkWinsw" :disabled="checkingWinsw">
          {{ checkingWinsw ? '获取版本信息...' : '获取最新版本并下载' }}
        </button>
      </div>

      <!-- WinSW release history -->
      <div v-if="showWinswReleases && winswReleases.length > 0" class="release-history">
        <h3>历史版本</h3>
        <div v-for="rel in winswReleases" :key="rel.tagName" class="release-item">
          <div class="release-item-header">
            <span class="release-tag">{{ rel.tagName }}</span>
            <span class="release-date">{{ formatDate(rel.publishedAt) }}</span>
            <button
              v-if="getWinswAsset(rel)"
              class="btn-secondary btn-sm"
              @click="downloadWinsw(getWinswAsset(rel)!.downloadUrl, rel.tagName.replace(/^v/, ''))"
              :disabled="isDownloading"
            >
              下载此版本
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Info notice -->
    <div class="card notice">
      <h3>使用说明</h3>
      <ul>
        <li><strong>下载安装</strong>：点击"检查更新"获取 GitHub 最新版本，点击"下载并安装"自动下载解压</li>
        <li><strong>导入文件</strong>：选择本地已下载的 frp_*_windows_amd64.zip 或 frpc.exe 文件导入</li>
        <li><strong>WinSW 导入</strong>：选择本地的 WinSW-x64.exe 文件导入</li>
        <li>frpc 从 <a href="https://github.com/fatedier/frp/releases" class="link">fatedier/frp</a> 获取</li>
        <li>WinSW 从 <a href="https://github.com/winsw/winsw/releases" class="link">winsw/winsw</a> 获取</li>
        <li>更新前建议先停止所有运行中的服务或进程，避免文件被锁定</li>
        <li>如果替换失败（文件被占用），程序会自动将旧文件重命名为 .old 后替换</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useAppStore } from '../stores/app'
import type { GitHubRelease, GitHubAsset, VersionCheckResult } from '@shared/types'

const store = useAppStore()

const checkingFrpc = ref(false)
const checkingWinsw = ref(false)
const frpcCheckResult = ref<VersionCheckResult | null>(null)
const winswCheckResult = ref<VersionCheckResult | null>(null)
const showFrpcReleases = ref(false)
const showWinswReleases = ref(false)
const frpcReleases = ref<GitHubRelease[]>([])
const winswReleases = ref<GitHubRelease[]>([])

const isDownloading = computed(() => {
  const p = store.downloadProgress
  return !!(p && (p.phase === 'downloading' || p.phase === 'extracting' || p.phase === 'installing'))
})

const progressClass = computed(() => {
  const p = store.downloadProgress
  if (!p) return ''
  if (p.phase === 'error') return 'progress-error-banner'
  if (p.phase === 'done') return 'progress-done-banner'
  return ''
})

const phaseLabel = computed(() => {
  const p = store.downloadProgress
  if (!p) return ''
  const map: Record<string, string> = {
    downloading: '下载中',
    extracting: '解压中',
    installing: '安装中',
    done: '完成',
    error: '错误',
  }
  return map[p.phase] || p.phase
})

const frpcBadgeClass = computed(() => {
  if (!store.binaryStatus?.frpc) return 'badge-muted'
  return store.binaryStatus.frpc.exists ? 'badge-success' : 'badge-danger'
})

const frpcStatusLabel = computed(() => {
  if (!store.binaryStatus?.frpc) return '未知'
  return store.binaryStatus.frpc.exists ? '已安装' : '未安装'
})

const winswBadgeClass = computed(() => {
  if (!store.binaryStatus?.winsw) return 'badge-muted'
  return store.binaryStatus.winsw.exists ? 'badge-success' : 'badge-danger'
})

const winswStatusLabel = computed(() => {
  if (!store.binaryStatus?.winsw) return '未知'
  return store.binaryStatus.winsw.exists ? '已安装' : '未安装'
})

onMounted(async () => {
  await store.loadAppInfo()
})

async function checkFrpc() {
  checkingFrpc.value = true
  try {
    const res = await store.checkFrpcUpdate()
    if (res.success) {
      frpcCheckResult.value = res.data
    } else {
      alert(`检查更新失败: ${res.error}`)
    }
  } catch (err) {
    alert(`检查更新失败: ${err}`)
  }
  checkingFrpc.value = false
}

async function checkWinsw() {
  checkingWinsw.value = true
  try {
    const res = await store.checkWinswUpdate()
    if (res.success) {
      winswCheckResult.value = res.data
    } else {
      alert(`检查更新失败: ${res.error}`)
    }
  } catch (err) {
    alert(`检查更新失败: ${err}`)
  }
  checkingWinsw.value = false
}

async function checkAll() {
  await Promise.all([checkFrpc(), checkWinsw()])
  // Also load release histories
  const frpcRes = await store.getFrpcReleases()
  if (frpcRes.success) frpcReleases.value = frpcRes.data
  const winswRes = await store.getWinswReleases()
  if (winswRes.success) winswReleases.value = winswRes.data
}

async function downloadFrpc(url: string, version: string) {
  if (!confirm(`确定下载并安装 frpc v${version}？\n\n如果当前有服务在运行，建议先停止。`)) return
  const res = await store.downloadFrpc(url, version)
  if (res.success) {
    frpcCheckResult.value = null // Reset to force re-check
    await store.loadAppInfo()
  } else {
    alert(`下载失败: ${res.error}`)
  }
}

async function downloadWinsw(url: string, version: string) {
  if (!confirm(`确定下载并安装 WinSW v${version}？`)) return
  const res = await store.downloadWinsw(url, version)
  if (res.success) {
    winswCheckResult.value = null
    await store.loadAppInfo()
  } else {
    alert(`下载失败: ${res.error}`)
  }
}

async function importFrpc() {
  const res = await store.importFrpc()
  if (res.canceled) return
  if (res.success) {
    frpcCheckResult.value = null
    await store.loadAppInfo()
  } else {
    alert(`导入失败: ${res.error}`)
  }
}

async function importWinsw() {
  const res = await store.importWinsw()
  if (res.canceled) return
  if (res.success) {
    winswCheckResult.value = null
    await store.loadAppInfo()
  } else {
    alert(`导入失败: ${res.error}`)
  }
}

function getFrpcAsset(release: GitHubRelease): GitHubAsset | undefined {
  return release.assets.find(a => /frp_.+_windows_amd64\.zip$/i.test(a.name))
}

function getWinswAsset(release: GitHubRelease): GitHubAsset | undefined {
  return release.assets.find(a => /^WinSW-x64\.exe$/i.test(a.name))
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec > 1048576) return (bytesPerSec / 1048576).toFixed(1) + ' MB/s'
  if (bytesPerSec > 1024) return (bytesPerSec / 1024).toFixed(0) + ' KB/s'
  return bytesPerSec + ' B/s'
}

function formatSize(bytes: number): string {
  if (bytes > 1048576) return (bytes / 1048576).toFixed(1) + ' MB'
  if (bytes > 1024) return (bytes / 1024).toFixed(0) + ' KB'
  return bytes + ' B'
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('zh-CN')
}
</script>

<style scoped>
.downloads-page {
  max-width: 800px;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-left h1 {
  font-size: 20px;
  font-weight: 600;
}

.progress-banner {
  margin-bottom: 16px;
  padding: 12px 16px;
}

.progress-info {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.progress-binary {
  font-weight: 600;
}

.progress-phase {
  color: var(--muted-fg);
  font-size: 12px;
}

.progress-percent {
  font-weight: 600;
  color: var(--accent);
}

.progress-speed {
  color: var(--muted-fg);
  font-size: 12px;
}

.progress-bar-container {
  width: 100%;
  height: 6px;
  background: var(--muted);
  border-radius: 3px;
  overflow: hidden;
}

.progress-bar {
  height: 100%;
  background: var(--accent);
  transition: width 0.3s;
}

.progress-error-banner {
  border-color: var(--danger);
}

.progress-done-banner {
  border-color: var(--success);
}

.progress-error {
  color: var(--danger);
  margin-top: 4px;
  font-size: 12px;
}

.section {
  margin-bottom: 16px;
}

.binary-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.binary-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.binary-info h2 {
  font-size: 15px;
  font-weight: 600;
}

.binary-actions {
  display: flex;
  gap: 6px;
}

.binary-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  margin-bottom: 12px;
}

.detail-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.detail-label {
  font-size: 12px;
  color: var(--muted-fg);
  min-width: 80px;
}

.detail-value {
  font-size: 13px;
}

.mono {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 12px;
}

.update-action {
  padding: 12px;
  background: var(--info-bg);
  border-radius: var(--radius-sm);
  margin-bottom: 12px;
}

.update-action p {
  margin-bottom: 8px;
}

.release-notes-preview {
  margin-bottom: 12px;
}

.release-notes-preview summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--accent);
}

.release-notes-preview pre {
  margin-top: 8px;
  background: var(--muted);
  padding: 8px;
  border-radius: var(--radius-sm);
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow-y: auto;
}

.install-action {
  padding: 12px;
  background: var(--warning-bg);
  border-radius: var(--radius-sm);
}

.install-action p {
  margin-bottom: 8px;
  color: var(--warning);
}

.release-history {
  margin-top: 12px;
}

.release-history h3 {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
}

.release-item {
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}

.release-item:last-child {
  border-bottom: none;
}

.release-item-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.release-tag {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 13px;
  font-weight: 500;
}

.release-date {
  font-size: 12px;
  color: var(--muted-fg);
}

.notice {
  margin-top: 16px;
}

.notice h3 {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
}

.notice ul {
  list-style: disc;
  padding-left: 20px;
  font-size: 12px;
  color: var(--muted-fg);
  line-height: 1.8;
}

.link {
  color: var(--accent);
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}
</style>
