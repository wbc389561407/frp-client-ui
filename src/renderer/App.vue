<template>
  <div class="app-root">
    <!-- Custom titlebar -->
    <div class="titlebar">
      <div class="titlebar-brand">
        <span class="logo-badge">FRP</span>
        <span>Frpc</span>
      </div>
      <div class="titlebar-actions">
        <button class="tb-btn" title="刷新" @click="reload">&#8635;</button>
        <button class="tb-btn" title="下载管理" @click="go('/downloads')">&#8690;</button>
        <button class="tb-btn" title="设置" @click="go('/settings')">&#9881;</button>
        <button class="tb-btn" title="最小化" @click="winMin">&#8211;</button>
        <button class="tb-btn" title="最大化" @click="winMax">&#9633;</button>
        <button class="tb-btn close" title="关闭" @click="winClose">&#10005;</button>
      </div>
    </div>

    <!-- Main page -->
    <template v-if="isMainPage">
      <div class="page">
        <!-- Empty state -->
        <div v-if="store.profiles.length === 0" class="card empty-state">
          <h2>欢迎使用 FRP Client</h2>
          <p>创建一个配置方案，开始使用内网穿透</p>
          <button class="btn-primary" @click="openCreate">+ 新建配置</button>
          <p class="field-hint" v-if="!store.binaryStatus?.frpc?.exists">
            提示：frpc.exe 未就绪，可在「下载管理」中下载或导入
          </p>
        </div>

        <template v-else>
          <!-- Profile header bar -->
          <div class="card profile-bar">
            <div class="profile-bar-left">
              <div class="profile-bar-buttons">
                <button class="btn-secondary" @click="showSwitchDialog = true">切换配置</button>
                <button class="btn-secondary" @click="openCreate">新建配置</button>
              </div>
            </div>
            <div class="profile-bar-info">
              <div class="profile-bar-title-row">
                <span class="profile-bar-label">当前配置</span>
              </div>
              <div class="profile-bar-title-row">
                <span class="profile-name">{{ currentProfile?.name ?? '-' }}</span>
                <button class="btn-secondary btn-sm" @click="startEditProfile" title="重命名">&#9998;</button>
                <span class="badge" :class="runBadgeClass">{{ runBadgeText }}</span>
                <button v-if="!isRunning" class="btn-primary btn-sm" @click="enableProfile">启用配置</button>
                <button v-else class="btn-soft-danger btn-sm" @click="disableProfile">禁用配置</button>
              </div>
              <div class="profile-bar-title-row">
                <span class="badge badge-muted">ID: {{ currentProfile?.id ?? '-' }}</span>
                <span class="profile-desc">{{ modeLabel }}</span>
                <button
                  v-if="currentMode !== 'service'"
                  class="btn-secondary btn-sm"
                  @click="switchToServiceMode"
                  :disabled="switchingMode"
                  title="安装为 Windows 服务，开机自启，不随 UI 关闭"
                >切换为服务模式</button>
                <button
                  v-if="currentMode === 'service'"
                  class="btn-secondary btn-sm"
                  @click="switchToNormalMode"
                  :disabled="switchingMode"
                  title="切换为普通模式，随 UI 退出而关闭"
                >切换为普通模式</button>
              </div>
            </div>
            <div class="profile-bar-status">
              <span class="status-label">连接状态</span>
              <span class="status-value">
                <span class="dot" :class="connDotClass"></span>
                {{ connText }}
              </span>
            </div>
          </div>

          <!-- Tabs -->
          <div class="card tab-card">
            <div class="tab-bar">
              <button
                v-for="tab in tabs"
                :key="tab.key"
                class="tab-item"
                :class="{ active: activeTab === tab.key }"
                @click="activeTab = tab.key"
              >{{ tab.label }}</button>
              <div class="tab-right">
                <button class="btn-secondary btn-sm" @click="toggleDark" :title="dark ? '切换到浅色' : '切换到深色'">
                  {{ dark ? '&#9788;' : '&#9789;' }}
                </button>
              </div>
            </div>

            <!-- Tab: 服务器 -->
            <div v-if="activeTab === 'server'" class="tab-body">
              <div class="section-label">服务器连接</div>
              <div class="grid-3">
                <div>
                  <label class="field-label">服务器地址</label>
                  <input v-model="cfg.serverAddr" placeholder="例如 8.141.94.87" />
                </div>
                <div>
                  <label class="field-label">端口</label>
                  <input v-model.number="cfg.serverPort" type="number" placeholder="7000" />
                </div>
                <div>
                  <label class="field-label">协议</label>
                  <select v-model="cfg.transport.protocol">
                    <option value="tcp">TCP</option>
                    <option value="kcp">KCP</option>
                    <option value="websocket">WebSocket</option>
                    <option value="wss">WSS</option>
                  </select>
                </div>
              </div>
              <div class="grid-3 mt">
                <div>
                  <label class="field-label">认证令牌（可选）</label>
                  <div class="token-wrap">
                    <input v-model="cfg.token" :type="showToken ? 'text' : 'password'" placeholder="认证令牌" />
                    <button class="eye-btn" @click="showToken = !showToken">{{ showToken ? '&#9673;' : '&#9678;' }}</button>
                  </div>
                </div>
                <div>
                  <label class="field-label">STUN 服务器（用于 XTCP 打洞，可选）</label>
                  <input v-model="cfg.natHoleStunServer" placeholder="留空使用默认: stun.easyvoip.com:3478" />
                </div>
                <div>
                  <label class="field-label">
                    <input type="checkbox" v-model="cfg.transport.tls!.enable" style="width:auto" /> 启用线路加密(TLS)
                  </label>
                  <select v-model="cfg.transport.tls!.serverName" placeholder="">
                    <option value="">默认</option>
                  </select>
                  <div class="field-hint">如需指定 TLS ServerName 请在配置文件中编辑</div>
                </div>
              </div>

              <div class="section-label mt2">高级传输配置</div>
              <div class="mt">
                <label class="check-row">
                  <input type="checkbox" v-model="cfg.transport.tcpMux" style="width:auto" />
                  TCP 多路复用 (TCPMUX)
                </label>
              </div>
              <div class="grid-3 mt">
                <div>
                  <label class="field-label">心跳间隔（秒）</label>
                  <input v-model.number="cfg.transport.heartbeatInterval" type="number" placeholder="30" />
                </div>
                <div>
                  <label class="field-label">心跳超时（秒）</label>
                  <input v-model.number="cfg.transport.heartbeatTimeout" type="number" placeholder="90" />
                </div>
                <div>
                  <label class="field-label">TCP MUX 保活间隔（秒）</label>
                  <input v-model.number="cfg.transport.tcpMuxKeepaliveInterval" type="number" placeholder="30" />
                </div>
              </div>
              <div class="grid-3 mt">
                <div>
                  <label class="field-label">连接池数量</label>
                  <input v-model.number="cfg.transport.poolCount" type="number" placeholder="1" />
                </div>
                <div>
                  <label class="field-label">登录失败退出</label>
                  <select v-model="cfg.loginFailExit">
                    <option :value="false">否（自动重连）</option>
                    <option :value="true">是（退出程序）</option>
                  </select>
                </div>
                <div>
                  <label class="field-label">UDP 包大小</label>
                  <input v-model.number="cfg.udpPacketSize" type="number" placeholder="1500" />
                </div>
              </div>

              <div class="save-row">
                <span v-if="saveMessage" class="save-msg" :class="saveMessage.type">{{ saveMessage.text }}</span>
                <button class="btn-primary" @click="saveAndRestart" :disabled="saving">
                  {{ saving ? '保存中...' : '保存并重启' }}
                </button>
              </div>
            </div>

            <!-- Tab: 添加代理 -->
            <div v-if="activeTab === 'proxies'" class="tab-body">
              <div class="section-label">快速添加代理</div>
              <div class="quick-grid">
                <button
                  v-for="t in quickTypes"
                  :key="t.type"
                  class="quick-card"
                  :class="'q-' + t.type"
                  @click="quickAdd(t.type)"
                >
                  <span class="quick-icon">{{ t.icon }}</span>
                  <span class="quick-name">{{ t.type.toUpperCase() }}</span>
                  <span class="quick-desc">{{ t.desc }}</span>
                </button>
              </div>

              <div class="list-header-row">
                <span class="section-label" style="margin-bottom:0">代理列表 ({{ enabledProxies.length }}/{{ cfg.proxies.length }})</span>
                <div class="list-actions">
                  <button class="btn-secondary btn-sm" @click="batchSetDisabled(false)">批量启用</button>
                  <button class="btn-secondary btn-sm" @click="batchSetDisabled(true)">批量停用</button>
                  <button class="btn-primary btn-sm" @click="saveOnly" :disabled="saving">保存</button>
                </div>
              </div>

              <table class="data-table" v-if="cfg.proxies.length > 0">
                <thead>
                  <tr>
                    <th style="width:32px"><input type="checkbox" :checked="allSelected" @change="toggleAll" style="width:auto" /></th>
                    <th>类型</th>
                    <th>名称</th>
                    <th>状态</th>
                    <th>本地地址</th>
                    <th>远程端口</th>
                    <th>域名</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(p, i) in cfg.proxies" :key="i">
                    <td><input type="checkbox" v-model="selectedProxies[i]" style="width:auto" /></td>
                    <td><span class="badge" :class="typeBadge(p.type)">{{ p.type.toUpperCase() }}</span></td>
                    <td class="mono">{{ p.name }}</td>
                    <td>
                      <span v-if="p.disabled" class="badge badge-muted">&#9679; 已停用</span>
                      <span v-else class="badge badge-success">&#9679; 已启用</span>
                    </td>
                    <td class="mono">{{ p.localIP }}:{{ p.localPort }}</td>
                    <td class="mono">{{ p.remotePort ?? '-' }}</td>
                    <td class="mono">{{ (p.customDomains && p.customDomains[0]) || p.subdomain || '-' }}</td>
                    <td>
                      <button class="btn-secondary btn-sm" @click="editProxy(i)">编辑</button>
                      <button class="btn-soft-danger btn-sm" @click="toggleProxy(i)">
                        {{ p.disabled ? '启用' : '停用' }}
                      </button>
                      <button class="btn-soft-danger btn-sm" @click="removeProxy(i)">删除</button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-else class="empty-inline">暂无代理，点击上方卡片快速添加</div>
            </div>

            <!-- Tab: 配置文件 -->
            <div v-if="activeTab === 'file'" class="tab-body">
              <div class="list-header-row">
                <div>
                  <div class="section-label" style="margin-bottom:2px">配置文件 (TOML)</div>
                  <div class="mono file-path" style="font-size:11px;color:var(--muted-fg)">
                    {{ currentProfile?.configPath || '-' }}
                  </div>
                </div>
                <div class="list-actions">
                  <span v-if="saveMessage" class="save-msg" :class="saveMessage.type">{{ saveMessage.text }}</span>
                  <button class="btn-secondary btn-sm" @click="reloadRaw">重新加载</button>
                  <button class="btn-primary btn-sm" @click="saveRaw" :disabled="saving">保存并重启</button>
                </div>
              </div>
              <textarea v-model="rawText" class="toml-editor" spellcheck="false"></textarea>
            </div>

            <!-- Tab: 日志 -->
            <div v-if="activeTab === 'logs'" class="tab-body">
              <div class="list-header-row">
                <span class="section-label" style="margin-bottom:0">运行日志</span>
                <div class="list-actions">
                  <button class="btn-secondary btn-sm" @click="loadLogs">刷新</button>
                </div>
              </div>
              <div class="log-view" ref="logView">
                <div v-for="(l, i) in logLines" :key="i" class="log-line" :class="logClass(l)">{{ l }}</div>
                <div v-if="logLines.length === 0" class="empty-inline">暂无日志</div>
              </div>
            </div>
          </div>
        </template>
      </div>
    </template>

    <!-- Other pages (downloads / settings) -->
    <div v-else class="page">
      <router-view />
    </div>

    <!-- Switch profile dialog -->
    <div v-if="showSwitchDialog" class="modal-overlay" @click.self="showSwitchDialog = false">
      <div class="modal card">
        <h2>切换配置</h2>
        <div
          v-for="p in store.profiles"
          :key="p.id"
          class="switch-item"
          :class="{ active: p.id === currentProfileId }"
          @click="switchTo(p.id)"
        >
          <span class="dot" :class="profileDot(p.id)"></span>
          <div class="switch-info">
            <span class="switch-name">{{ p.name }}</span>
            <span class="switch-desc">{{ modeLabelOf(p) }}</span>
          </div>
          <span v-if="p.id === currentProfileId" class="badge badge-info">当前</span>
        </div>
        <div class="modal-actions">
          <button class="btn-secondary" @click="showSwitchDialog = false">关闭</button>
          <button class="btn-primary" @click="openCreate">新建配置</button>
        </div>
      </div>
    </div>

    <!-- Create / rename profile dialog -->
    <div v-if="showCreateDialog || showRenameDialog" class="modal-overlay" @click.self="closeProfileDialogs">
      <div class="modal card">
        <h2>{{ showRenameDialog ? '重命名配置' : '新建配置' }}</h2>
        <div class="modal-form">
          <label class="field-label">配置名称</label>
          <input v-model="profileFormName" placeholder="例如：家庭穿透" @keyup.enter="confirmProfileDialog" />
          <label class="field-label" style="margin-top:10px">描述（可选）</label>
          <input v-model="profileFormDesc" placeholder="例如：连接到公司的 frps" />
        </div>
        <div class="modal-actions">
          <button class="btn-secondary" @click="closeProfileDialogs">取消</button>
          <button class="btn-primary" @click="confirmProfileDialog" :disabled="!profileFormName.trim()">确定</button>
        </div>
      </div>
    </div>

    <!-- Proxy edit dialog -->
    <div v-if="showProxyDialog" class="modal-overlay" @click.self="showProxyDialog = false">
      <div class="modal card">
        <h2>{{ proxyEditIndex === -1 ? '添加代理' : '编辑代理' }} - {{ proxyForm.type.toUpperCase() }}</h2>
        <div class="modal-form">
          <div class="grid-2">
            <div>
              <label class="field-label">代理名称</label>
              <input v-model="proxyForm.name" placeholder="例如 ssh" />
            </div>
            <div>
              <label class="field-label">类型</label>
              <select v-model="proxyForm.type" :disabled="proxyEditIndex !== -1">
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
                <option value="http">HTTP</option>
                <option value="https">HTTPS</option>
                <option value="stcp">STCP</option>
                <option value="xtcp">XTCP</option>
                <option value="sudp">SUDP</option>
              </select>
            </div>
          </div>
          <div class="grid-2" style="margin-top:10px">
            <div>
              <label class="field-label">本地地址</label>
              <input v-model="proxyForm.localIP" placeholder="127.0.0.1" />
            </div>
            <div>
              <label class="field-label">本地端口</label>
              <input v-model.number="proxyForm.localPort" type="number" placeholder="22" />
            </div>
          </div>
          <div v-if="proxyForm.type === 'tcp' || proxyForm.type === 'udp'" style="margin-top:10px">
            <label class="field-label">远程端口</label>
            <input v-model.number="proxyForm.remotePort" type="number" placeholder="6000" />
          </div>
          <div v-if="proxyForm.type === 'http' || proxyForm.type === 'https'" style="margin-top:10px">
            <label class="field-label">自定义域名（逗号分隔）</label>
            <input v-model="proxyDomains" placeholder="example.com, *.example.com" />
            <label class="field-label" style="margin-top:10px">子域名</label>
            <input v-model="proxyForm.subdomain" placeholder="dev" />
          </div>
          <div v-if="['stcp','xtcp','sudp'].includes(proxyForm.type)" style="margin-top:10px">
            <label class="field-label">访问密钥</label>
            <input v-model="proxyForm.secretKey" type="password" placeholder="shared secret key" />
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn-secondary" @click="showProxyDialog = false">取消</button>
          <button class="btn-primary" @click="confirmProxy">保存</button>
        </div>
      </div>
    </div>

    <!-- Download progress toast -->
    <div v-if="store.downloadProgress" class="dl-toast card" :class="{ done: store.downloadProgress.phase === 'done', err: store.downloadProgress.phase === 'error' }">
      <span>{{ store.downloadProgress.binary === 'frpc' ? 'frpc' : 'WinSW' }} {{ phaseText(store.downloadProgress.phase) }}</span>
      <div v-if="store.downloadProgress.phase === 'downloading'" class="dl-bar-outer">
        <div class="dl-bar" :style="{ width: store.downloadProgress.percent + '%' }"></div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppStore } from './stores/app'
import type { FrpcConfig, ProxyConfig, ProxyType } from '@shared/types'

const store = useAppStore()
const route = useRoute()
const router = useRouter()
const isMainPage = computed(() => route.path === '/')

// ===== state =====
const currentProfileId = ref<string | null>(null)
const activeTab = ref<'server' | 'proxies' | 'file' | 'logs'>('server')
const dark = ref(localStorage.getItem('frp_dark') === '1')
const showToken = ref(false)
const saving = ref(false)
const saveMessage = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
// Safety: auto-release saving after 12s no matter what (in case try/finally is bypassed)
watch(saving, (val) => {
  if (val) {
    setTimeout(() => {
      if (saving.value) saving.value = false
    }, 12000)
  }
})
function showSaveMsg(type: 'ok' | 'err', text: string) {
  saveMessage.value = { type, text }
  setTimeout(() => {
    if (saveMessage.value?.text === text) saveMessage.value = null
  }, 5000)
}

const cfg = ref<FrpcConfig>({
  serverAddr: '127.0.0.1',
  serverPort: 7000,
  log: { level: 'info', to: 'file', maxDays: 3 },
  transport: { protocol: 'tcp', tls: {} },
  proxies: [],
  visitors: [],
})

const rawText = ref('')
const logLines = ref<string[]>([])
const logView = ref<HTMLElement | null>(null)

const selectedProxies = ref<Record<number, boolean>>({})

const tabs = [
  { key: 'server', label: '服务器' },
  { key: 'proxies', label: '添加代理' },
  { key: 'file', label: '配置文件' },
  { key: 'logs', label: '日志' },
] as const

const quickTypes = [
  { type: 'tcp', icon: '➤', desc: '端口转发' },
  { type: 'udp', icon: '💧', desc: '端口转发' },
  { type: 'http', icon: '🌐', desc: '网页服务' },
  { type: 'https', icon: '🛡', desc: '加密网页' },
  { type: 'stcp', icon: '🔒', desc: '安全隧道' },
  { type: 'xtcp', icon: '🔗', desc: '点对点' },
] as const

// dialogs
const showSwitchDialog = ref(false)
const showCreateDialog = ref(false)
const showRenameDialog = ref(false)
const profileFormName = ref('')
const profileFormDesc = ref('')
const showProxyDialog = ref(false)
const proxyEditIndex = ref(-1)
const proxyForm = ref<ProxyConfig>({ name: '', type: 'tcp', localIP: '127.0.0.1', localPort: 80 })
const proxyDomains = ref('')

// ===== computed =====
const currentProfile = computed(() => store.profiles.find(p => p.id === currentProfileId.value))
const enabledProxies = computed(() => cfg.value.proxies.filter(p => !p.disabled))
const currentStatus = computed(() => currentProfileId.value ? store.statuses.get(currentProfileId.value) : undefined)

const isRunning = computed(() => {
  const s = currentStatus.value
  if (!s) return false
  if (s.mode === 'service') return s.serviceStatus === 'running'
  if (s.mode === 'normal') return s.processRunning
  return false
})

const runBadgeText = computed(() => isRunning.value ? '运行中' : '未运行')
const runBadgeClass = computed(() => isRunning.value ? 'badge-success' : 'badge-muted')
const modeLabel = computed(() => {
  switch (currentStatus.value?.mode) {
    case 'service': return '服务模式 / 开机自启，不随 UI 关闭'
    case 'normal': return '普通模式 / 随 UI 退出而关闭'
    default: return '已停止'
  }
})

const currentMode = computed(() => currentStatus.value?.mode ?? 'stopped')
const switchingMode = ref(false)

const connText = computed(() => {
  if (!isRunning.value) return '未连接'
  const online = currentStatus.value?.proxyStatus?.some(p => p.status === 'online')
  return online ? '已连接' : '运行中'
})
const connDotClass = computed(() => {
  if (!isRunning.value) return 'dot-muted'
  return connText.value === '已连接' ? 'dot-success' : 'dot-warning'
})

const allSelected = computed(() =>
  cfg.value.proxies.length > 0 && cfg.value.proxies.every((_, i) => selectedProxies.value[i])
)

// ===== init =====
onMounted(async () => {
  applyDark()

  // Defensive: if window.api is missing (preload failed), show error
  if (!window.api) {
    console.error('window.api is undefined - preload script failed to load')
    return
  }

  try {
    await store.loadAppInfo()
    await store.loadProfiles()
    await store.refreshStatuses()
  } catch (err) {
    console.error('Init error:', err)
  }

  if (window.api.onStatusUpdate) {
    window.api.onStatusUpdate((data) => store.updateStatuses(data))
  }
  if (window.api.onDownloadProgress) {
    window.api.onDownloadProgress((data) => store.updateDownloadProgress(data))
  }

  if (store.profiles.length > 0) {
    await selectProfile(store.profiles[0].id)
  }
})

watch(activeTab, async (tab) => {
  if (tab === 'file') await loadRaw()
  if (tab === 'logs') await loadLogs()
})

// ===== profile selection =====
async function selectProfile(id: string) {
  currentProfileId.value = id
  const res = await window.api.config.load(id)
  if (res.success) {
    cfg.value = normalizeCfg(res.data)
  }
  activeTab.value = 'server'
}

function normalizeCfg(data: any): FrpcConfig {
  const c = JSON.parse(JSON.stringify(data))
  // Only ensure object structure exists for v-model binding.
  // Do NOT inject default values — UI shows exactly what the file contains.
  if (!c.transport) c.transport = {}
  if (!c.transport.tls) c.transport.tls = {}
  if (!c.log) c.log = {}
  if (!c.proxies) c.proxies = []
  if (!c.visitors) c.visitors = []
  return c
}

async function switchTo(id: string) {
  await selectProfile(id)
  showSwitchDialog.value = false
}

// ===== enable / disable profile =====
async function enableProfile() {
  if (!currentProfileId.value) return
  try {
    const res = await withTimeout(store.startProfile(currentProfileId.value))
    if (!res.success) alert(`启动失败: ${res.error}`)
  } catch (err) {
    console.log('Enable error:', err)
  }
  await store.refreshStatuses()
}

async function disableProfile() {
  if (!currentProfileId.value) return
  try {
    const res = await withTimeout(store.stopProfile(currentProfileId.value))
    if (!res.success) alert(`停止失败: ${res.error}`)
  } catch (err) {
    console.log('Disable error:', err)
  }
  await store.refreshStatuses()
}

// ===== switch mode (service / normal) =====
function translateServiceError(msg: string): string {
  if (msg.startsWith('UAC_DECLINED')) return 'UAC 授权被拒绝（请点击"是"允许管理员权限）'
  if (msg.startsWith('SERVICE_NOT_FOUND')) return '服务安装后未注册成功，可能是杀软拦截了 WinSW，或 XML 配置有误'
  if (msg.startsWith('ELEVATE_FAILED')) return '提权执行失败：' + msg.slice('ELEVATE_FAILED:'.length)
  return msg
}

async function switchToServiceMode() {
  if (!currentProfileId.value) return
  if (!confirm('切换为服务模式？\n\n将安装 Windows 服务，frpc 会开机自启，不随 UI 关闭。\n切换过程需要管理员权限（会弹出 UAC 提示）。')) return
  switchingMode.value = true
  try {
    const res = await withTimeout(store.switchMode(currentProfileId.value, 'service'), 60000)
    if (!res.success) {
      const reason = translateServiceError(res.error || '')
      alert(`切换失败: ${reason}\n\n请检查：\n1. UAC 提示是否点了"是"\n2. 杀毒软件是否拦截了 WinSW\n3. frpc.exe 是否可用`)
    }
  } catch (err: any) {
    const reason = translateServiceError(String(err.message ?? err))
    alert(`切换异常: ${reason}`)
  } finally {
    switchingMode.value = false
  }
  await store.refreshStatuses()
}

async function switchToNormalMode() {
  if (!currentProfileId.value) return
  if (!confirm('切换为普通模式？\n\n将卸载 Windows 服务，frpc 会随 UI 退出而关闭。\n切换过程需要管理员权限（会弹出 UAC 提示）。')) return
  switchingMode.value = true
  try {
    const res = await withTimeout(store.switchMode(currentProfileId.value, 'normal'), 60000)
    if (!res.success) {
      alert(`切换失败: ${res.error}`)
    }
  } catch (err: any) {
    alert(`切换异常: ${err.message ?? err}`)
  } finally {
    switchingMode.value = false
  }
  await store.refreshStatuses()
}

// ===== create / rename profile =====
function openCreate() {
  profileFormName.value = ''
  profileFormDesc.value = ''
  showSwitchDialog.value = false
  showCreateDialog.value = true
}

function startEditProfile() {
  profileFormName.value = currentProfile.value?.name ?? ''
  profileFormDesc.value = currentProfile.value?.description ?? ''
  showRenameDialog.value = true
}

function closeProfileDialogs() {
  showCreateDialog.value = false
  showRenameDialog.value = false
}

async function confirmProfileDialog() {
  const name = profileFormName.value.trim()
  if (!name) return
  if (showRenameDialog.value && currentProfileId.value) {
    await window.api.profile.update(currentProfileId.value, { name, description: profileFormDesc.value.trim() || undefined })
    await store.loadProfiles()
    showRenameDialog.value = false
  } else {
    try {
      const profile = await store.createProfile(name, profileFormDesc.value.trim() || undefined)
      showCreateDialog.value = false
      await store.loadProfiles()
      await selectProfile(profile.id)
    } catch (err) {
      alert(`创建失败: ${err}`)
    }
  }
}

// ===== server tab =====
async function saveConfigToDisk(): Promise<{ error: string | null; warnings: string[] }> {
  if (!currentProfileId.value) return { error: '未选择配置', warnings: [] }
  if (!window.api?.config?.save) {
    return { error: 'IPC 通道不可用 (window.api.config.save 不存在)', warnings: [] }
  }
  const res = await store.saveConfig(currentProfileId.value, cfg.value)
  if (!res.success) return { error: res.error, warnings: [] }
  return { error: null, warnings: res.warnings ?? [] }
}

/** Wrap any async operation with a 10s timeout so saving never gets stuck */
function withTimeout<T>(p: Promise<T>, ms = 10000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('操作超时')), ms)
    ),
  ])
}

async function saveOnly() {
  saving.value = true
  try {
    const { error, warnings } = await withTimeout(saveConfigToDisk())
    if (error) {
      showSaveMsg('err', `保存失败: ${error}`)
    } else {
      showSaveMsg('ok', '已保存')
      if (warnings.length > 0) console.log('Config warnings:', warnings)
    }
  } catch (err: any) {
    showSaveMsg('err', `保存异常: ${err.message ?? err}`)
  } finally {
    saving.value = false
  }
}

async function saveAndRestart() {
  saving.value = true
  try {
    // Step 1: Save config to TOML file — always write, regardless of validation
    const { error, warnings } = await withTimeout(saveConfigToDisk())
    if (error) {
      showSaveMsg('err', `保存失败: ${error}`)
      return
    }

    // Config file written. Verify it on disk via reload if file tab open.
    if (activeTab.value === 'file') await loadRaw()

    // Step 2: Only restart if the profile is currently running (enabled).
    if (isRunning.value) {
      try {
        await withTimeout(store.restartProfile(currentProfileId.value!))
        showSaveMsg('ok', '已保存并重启')
      } catch (err: any) {
        showSaveMsg('ok', '已保存 (重启失败)')
        console.log('Restart after save failed:', err)
      }
    } else {
      showSaveMsg('ok', '已保存到配置文件')
    }
  } catch (err: any) {
    showSaveMsg('err', `保存异常: ${err.message ?? err}`)
  } finally {
    // Always release the saving state, no matter what
    saving.value = false
  }

  await store.refreshStatuses()
}

// ===== proxies tab =====
function quickAdd(type: ProxyType) {
  proxyEditIndex.value = -1
  proxyForm.value = {
    name: `proxy${cfg.value.proxies.length + 1}`,
    type,
    localIP: '127.0.0.1',
    localPort: type === 'http' ? 80 : type === 'https' ? 443 : 22,
    remotePort: ['tcp', 'udp'].includes(type) ? 6000 + cfg.value.proxies.length : undefined,
  }
  proxyDomains.value = ''
  showProxyDialog.value = true
}

function editProxy(i: number) {
  proxyEditIndex.value = i
  proxyForm.value = JSON.parse(JSON.stringify(cfg.value.proxies[i]))
  proxyDomains.value = proxyForm.value.customDomains?.join(', ') ?? ''
  showProxyDialog.value = true
}

async function confirmProxy() {
  const f = proxyForm.value
  if (!f.name.trim()) { alert('请输入代理名称'); return }
  if (!f.localPort) { alert('请输入本地端口'); return }
  if (proxyDomains.value.trim()) {
    f.customDomains = proxyDomains.value.split(',').map(s => s.trim()).filter(Boolean)
  } else {
    f.customDomains = undefined
  }
  if (proxyEditIndex.value === -1) {
    cfg.value.proxies.push(JSON.parse(JSON.stringify(f)))
  } else {
    cfg.value.proxies[proxyEditIndex.value] = JSON.parse(JSON.stringify(f))
  }
  showProxyDialog.value = false
  saving.value = true
  try {
    const { error } = await withTimeout(saveConfigToDisk())
    if (error) showSaveMsg('err', `保存失败: ${error}`)
    else showSaveMsg('ok', '已保存')
  } catch (err: any) {
    showSaveMsg('err', `保存异常: ${err.message ?? err}`)
  } finally {
    saving.value = false
  }
}

function toggleProxy(i: number) {
  cfg.value.proxies[i].disabled = !cfg.value.proxies[i].disabled
}

function removeProxy(i: number) {
  if (!confirm(`删除代理 "${cfg.value.proxies[i].name}"？`)) return
  cfg.value.proxies.splice(i, 1)
  saveOnly()
}

function toggleAll() {
  const target = !allSelected.value
  cfg.value.proxies.forEach((_, i) => { selectedProxies.value[i] = target })
}

async function batchSetDisabled(disabled: boolean) {
  cfg.value.proxies.forEach((_, i) => {
    if (selectedProxies.value[i]) cfg.value.proxies[i].disabled = disabled
  })
  await saveOnly()
}

function typeBadge(t: string): string {
  const map: Record<string, string> = {
    tcp: 'badge-info', udp: 'badge-info',
    http: 'badge-success', https: 'badge-warning',
    stcp: 'badge-danger', xtcp: 'badge-danger', sudp: 'badge-danger',
  }
  return map[t] ?? 'badge-muted'
}

// ===== raw config tab =====
async function loadRaw() {
  if (!currentProfileId.value) return
  const res = await window.api.config.getRaw(currentProfileId.value)
  if (res.success) rawText.value = res.data
}

async function reloadRaw() { await loadRaw() }

async function saveRaw() {
  if (!currentProfileId.value) return
  saving.value = true
  try {
    // Save raw TOML
    const res: any = await withTimeout(window.api.config.setRaw(currentProfileId.value, rawText.value))
    if (!res.success) { showSaveMsg('err', `保存失败: ${res.error}`); return }

    // Only restart if currently running
    if (isRunning.value) {
      try {
        await withTimeout(store.restartProfile(currentProfileId.value))
        showSaveMsg('ok', '已保存并重启')
      } catch (err) {
        showSaveMsg('ok', '已保存 (重启失败)')
        console.log('Restart after raw save failed:', err)
      }
    } else {
      showSaveMsg('ok', '已保存到配置文件')
    }
  } catch (err: any) {
    showSaveMsg('err', `保存异常: ${err.message ?? err}`)
  } finally {
    saving.value = false
  }
  await store.refreshStatuses()
}

// ===== logs tab =====
async function loadLogs() {
  if (!currentProfileId.value) return
  const res = await window.api.log.tail(currentProfileId.value, 300)
  if (res.success) {
    logLines.value = res.data
    await nextTick()
    if (logView.value) logView.value.scrollTop = logView.value.scrollHeight
  }
}

function logClass(line: string): string {
  if (/error|fatal/i.test(line)) return 'log-err'
  if (/warn/i.test(line)) return 'log-warn'
  return ''
}

// ===== misc =====
function profileDot(id: string): string {
  const s = store.statuses.get(id)
  if (!s) return 'dot-muted'
  const running = (s.mode === 'service' && s.serviceStatus === 'running') ||
                  (s.mode === 'normal' && s.processRunning)
  return running ? 'dot-success' : 'dot-muted'
}

function modeLabelOf(p: any): string {
  switch (p.mode) {
    case 'service': return '服务模式'
    case 'normal': return '普通模式'
    default: return '已停止'
  }
}

function phaseText(phase: string): string {
  const m: Record<string, string> = { downloading: '下载中', extracting: '解压中', installing: '安装中', done: '完成', error: '失败' }
  return m[phase] ?? phase
}

function applyDark() {
  document.documentElement.classList.toggle('dark', dark.value)
}

function toggleDark() {
  dark.value = !dark.value
  localStorage.setItem('frp_dark', dark.value ? '1' : '0')
  applyDark()
}

function reload() { location.reload() }
function go(path: string) { router.push(path) }
function winMin() { window.api.window.minimize() }
function winMax() { window.api.window.toggleMaximize() }
function winClose() { window.api.window.close() }
</script>

<style scoped>
.app-root {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

.page {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px 20px;
}

/* profile bar */
.profile-bar {
  display: flex;
  align-items: stretch;
  gap: 20px;
  margin-bottom: 14px;
}

.profile-bar-buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
  justify-content: center;
}

.profile-bar-buttons button {
  min-width: 110px;
}

.profile-bar-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
}

.profile-bar-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.profile-bar-label {
  font-size: 11px;
  color: var(--muted-fg);
}

.profile-name {
  font-size: 22px;
  font-weight: 700;
}

.profile-desc {
  font-size: 12px;
  color: var(--muted-fg);
}

.profile-bar-status {
  min-width: 130px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  background: var(--card-alt);
  border-radius: var(--radius-sm);
  padding: 10px 16px;
}

.status-label {
  font-size: 11px;
  color: var(--muted-fg);
}

.status-value {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 14px;
}

/* tabs */
.tab-card {
  padding: 0 0 18px;
  overflow: hidden;
}

.tab-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
}

.tab-item {
  background: transparent;
  color: var(--muted-fg);
  padding: 7px 18px;
  border-radius: var(--radius-sm);
  font-size: 13px;
}

.tab-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.tab-right {
  margin-left: auto;
  display: flex;
  gap: 6px;
}

.tab-body {
  padding: 16px 22px 0;
}

.section-label {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 10px;
}

.grid-3 {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 14px;
}

.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.mt { margin-top: 14px; }
.mt2 { margin-top: 22px; }

.token-wrap {
  position: relative;
}

.token-wrap input {
  padding-right: 36px;
}

.eye-btn {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  background: transparent;
  border: none;
  padding: 2px 6px;
  color: var(--muted-fg);
}

.check-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  cursor: pointer;
}

.save-row {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 12px;
  margin-top: 22px;
  padding-bottom: 4px;
}

.save-msg {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
}
.save-msg.ok { background: var(--success-bg); color: var(--success); }
.save-msg.err { background: var(--danger-bg); color: var(--danger); }

.file-path {
  word-break: break-all;
}

/* quick add */
.quick-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 12px;
  margin-bottom: 18px;
}

.quick-card {
  background: var(--card-alt);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 16px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  transition: all 0.15s;
}

.quick-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.quick-icon { font-size: 22px; }
.quick-name { font-weight: 700; font-size: 13px; }
.quick-desc { font-size: 11px; color: var(--muted-fg); }

.q-tcp .quick-icon { color: #3b82f6; }
.q-udp .quick-icon { color: #06b6d4; }
.q-http .quick-icon { color: #10b981; }
.q-https .quick-icon { color: #f59e0b; }
.q-stcp .quick-icon { color: #ef4444; }
.q-xtcp .quick-icon { color: #8b5cf6; }

/* proxy list */
.list-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.list-actions {
  display: flex;
  gap: 6px;
}

.empty-inline {
  text-align: center;
  padding: 24px;
  color: var(--muted-fg);
}

/* raw config */
.toml-editor {
  width: 100%;
  min-height: 380px;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 12px;
  resize: vertical;
  line-height: 1.6;
}

/* logs */
.log-view {
  height: 380px;
  overflow-y: auto;
  background: var(--card-alt);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 10px 14px;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 12px;
  line-height: 1.55;
}

.log-line { white-space: pre-wrap; word-break: break-all; }
.log-err { color: var(--danger); }
.log-warn { color: var(--warning); }

/* switch dialog */
.switch-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  border: 1px solid transparent;
  margin-bottom: 6px;
}

.switch-item:hover { background: var(--muted); }
.switch-item.active { border-color: var(--accent); background: var(--accent-soft); }

.switch-info {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.switch-name { font-weight: 600; }
.switch-desc { font-size: 11px; color: var(--muted-fg); }

/* dialog form */
.modal-form { display: flex; flex-direction: column; }

/* empty state */
.empty-state {
  text-align: center;
  padding: 60px 24px;
}
.empty-state h2 { font-size: 18px; margin-bottom: 8px; }
.empty-state p { color: var(--muted-fg); margin-bottom: 16px; }

/* download toast */
.dl-toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  width: 280px;
  z-index: 2000;
  padding: 12px 16px;
  font-size: 12px;
}
.dl-toast.done { border-left: 4px solid var(--success); }
.dl-toast.err { border-left: 4px solid var(--danger); }
.dl-bar-outer {
  height: 5px;
  background: var(--muted);
  border-radius: 3px;
  margin-top: 8px;
  overflow: hidden;
}
.dl-bar {
  height: 100%;
  background: var(--accent);
  transition: width 0.3s;
}
</style>
