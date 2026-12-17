<template>
  <div class="settings-page">
    <div class="page-header">
      <h1>设置</h1>
    </div>

    <!-- App info -->
    <div class="card section">
      <h2>应用信息</h2>
      <div class="info-grid">
        <div class="info-item">
          <span class="info-label">版本</span>
          <span class="info-value">{{ store.appVersion || '-' }}</span>
        </div>
        <div class="info-item">
          <span class="info-label">数据目录</span>
          <span class="info-value mono">{{ store.dataDir || '-' }}</span>
        </div>
        <div class="info-item">
          <span class="info-label">frpc.exe</span>
          <span class="info-value mono">{{ store.frpcInfo?.frpcPath ?? '-' }}</span>
          <span class="badge" :class="store.frpcInfo?.frpcExists ? 'badge-success' : 'badge-danger'">
            {{ store.frpcInfo?.frpcExists ? '已找到' : '未找到' }}
          </span>
        </div>
        <div class="info-item">
          <span class="info-label">WinSW</span>
          <span class="info-value mono">{{ store.frpcInfo?.winswPath ?? '-' }}</span>
          <span class="badge" :class="store.frpcInfo?.winswExists ? 'badge-success' : 'badge-danger'">
            {{ store.frpcInfo?.winswExists ? '已找到' : '未找到' }}
          </span>
        </div>
      </div>
    </div>

    <!-- Custom frpc path (antivirus workaround) -->
    <div class="card section">
      <h2>frpc.exe 路径（高级）</h2>
      <p class="field-hint" style="margin-bottom:10px">
        如果杀毒软件（如腾讯电脑管家）拦截了下载的 frpc.exe 导致无法启动，
        可以在这里指定一个已被杀软信任的 frpc.exe 路径（例如 C:\frp\...\frpc.exe）。
        留空使用默认路径。
      </p>
      <div style="display:flex;gap:8px">
        <input
          v-model="customFrpcPath"
          placeholder="留空使用默认: 数据目录\bin\frpc.exe"
          class="mono"
          @blur="autoSaveFrpcPath"
          @keyup.enter="autoSaveFrpcPath"
        />
        <button class="btn-primary" @click="autoSaveFrpcPath" :disabled="savingPath">保存</button>
      </div>
      <span v-if="pathSaved" class="field-hint" style="color:var(--success)">已保存</span>
    </div>

    <!-- Data directory structure -->
    <div class="card section">
      <h2>目录结构</h2>
      <pre class="dir-tree">{{ dirTree }}</pre>
    </div>

    <!-- About -->
    <div class="card section">
      <h2>关于</h2>
      <p>FRP Client UI - Windows 图形化 FRP 客户端管理工具</p>
      <p class="muted">基于 Electron + Vue 3 构建，使用 WinSW 管理 Windows 服务。</p>
      <p class="muted">frp 项目: <a href="https://github.com/fatedier/frp" class="link">https://github.com/fatedier/frp</a></p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useAppStore } from '../stores/app'

const store = useAppStore()
const customFrpcPath = ref('')
const savingPath = ref(false)
const pathSaved = ref(false)
const lastSavedPath = ref('')  // track last saved value to avoid redundant saves

const dirTree = ref(`C:\Program Files\FrpClient\
  frpc.exe                     # frp 客户端二进制
  winsw-template.exe           # WinSW 服务包装器模板
  FrpClientUI.exe              # UI 主程序
  icon.ico                     # 应用图标

C:\ProgramData\FrpClient\
  config\
    <profileId>.toml           # 每个配置方案的 TOML 配置文件
  logs\
    <profileId>\
      frpc.log                 # frpc 运行日志
      FrpClient_<id>.out.log   # WinSW stdout
      FrpClient_<id>.err.log   # WinSW stderr
  bin\
    FrpClient_<id>.exe         # WinSW 副本 (从 template 复制)
    FrpClient_<id>.xml         # WinSW 服务配置
  meta.json                    # 所有配置方案的元数据`)

onMounted(async () => {
  await store.loadAppInfo()
  await store.loadProfiles()
  // Load current custom frpc path
  try {
    const res = await window.api.download.getBinaryStatus('frpc')
    if (res.success && res.data?.path) {
      customFrpcPath.value = res.data.path ?? ''
      lastSavedPath.value = customFrpcPath.value  // init so first blur won't fire if unchanged
    }
  } catch {}
})

/** Auto-save on blur or Enter — only if value changed since last save */
async function autoSaveFrpcPath() {
  const current = customFrpcPath.value.trim()
  // Skip if unchanged from last saved value
  if (current === lastSavedPath.value) return

  savingPath.value = true
  try {
    const res = await window.api.app.updateSettings({ frpcPath: current })
    if (res.success) {
      lastSavedPath.value = current
      pathSaved.value = true
      setTimeout(() => { pathSaved.value = false }, 3000)
      await store.loadAppInfo()
    } else {
      alert(`保存失败: ${res.error}`)
    }
  } catch (err: any) {
    alert(`保存失败: ${err.message ?? err}`)
  } finally {
    savingPath.value = false
  }
}
</script>

<style scoped>
.settings-page {
  max-width: 700px;
}

.page-header {
  margin-bottom: 20px;
}

.page-header h1 {
  font-size: 20px;
  font-weight: 600;
}

.section {
  margin-bottom: 16px;
}

.section h2 {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 12px;
}

.info-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.info-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.info-label {
  font-size: 12px;
  color: var(--muted-fg);
  min-width: 80px;
}

.info-value {
  font-size: 13px;
}

.mono {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 12px;
}

.dir-tree {
  background: var(--muted);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 12px;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 11px;
  line-height: 1.6;
  white-space: pre;
  overflow-x: auto;
}

.muted {
  color: var(--muted-fg);
  margin-top: 4px;
}

.link {
  color: var(--accent);
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}
</style>
