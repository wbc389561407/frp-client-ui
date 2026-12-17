<template>
  <div class="logs-page" v-if="profile">
    <div class="page-header">
      <div class="header-left">
        <button class="btn-secondary btn-sm" @click="$router.push(`/config/${profileId}`)">&larr; 返回</button>
        <h1>日志 - {{ profile.name }}</h1>
      </div>
      <div class="header-actions">
        <button class="btn-secondary btn-sm" @click="toggleAutoScroll">
          {{ autoScroll ? '暂停滚动' : '自动滚动' }}
        </button>
        <button class="btn-secondary btn-sm" @click="loadLogs">刷新</button>
        <button class="btn-danger btn-sm" @click="clearLogs">清空</button>
      </div>
    </div>

    <div class="card log-container">
      <div class="log-info-bar">
        <span>日志文件: {{ profile.logDir }}\frpc.log</span>
        <span>{{ logLines.length }} 行</span>
      </div>
      <div class="log-view" ref="logView">
        <div
          v-for="(line, index) in logLines"
          :key="index"
          class="log-line"
          :class="getLineClass(line)"
        >{{ line }}</div>
        <div v-if="logLines.length === 0" class="empty-log">
          暂无日志
        </div>
      </div>
    </div>
  </div>

  <div v-else class="loading">
    <p>加载中...</p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '../stores/app'

const route = useRoute()
const store = useAppStore()
const profileId = computed(() => route.params.id as string)
const profile = computed(() => store.profiles.find(p => p.id === profileId.value))

const logLines = ref<string[]>([])
const autoScroll = ref(true)
const logView = ref<HTMLElement | null>(null)

let pollTimer: ReturnType<typeof setInterval> | null = null

onMounted(async () => {
  if (store.profiles.length === 0) {
    await store.loadProfiles()
  }
  await loadLogs()
  startPolling()
})

onUnmounted(() => {
  stopPolling()
})

async function loadLogs() {
  const res = await window.api.log.tail(profileId.value, 500)
  if (res.success) {
    logLines.value = res.data
    if (autoScroll.value) {
      await nextTick()
      scrollToBottom()
    }
  }
}

function startPolling() {
  pollTimer = setInterval(async () => {
    await loadLogs()
  }, 3000)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function toggleAutoScroll() {
  autoScroll.value = !autoScroll.value
  if (autoScroll.value) {
    nextTick(() => scrollToBottom())
  }
}

function scrollToBottom() {
  if (logView.value) {
    logView.value.scrollTop = logView.value.scrollHeight
  }
}

function getLineClass(line: string): string {
  if (/error|fatal/i.test(line)) return 'log-error'
  if (/warn/i.test(line)) return 'log-warn'
  if (/info/i.test(line)) return 'log-info'
  return 'log-default'
}

async function clearLogs() {
  if (!confirm('确定清空日志？')) return
  // We don't have a direct IPC for clearing, but we can call the log clear via a custom approach
  // For now, just clear the display
  logLines.value = []
}
</script>

<style scoped>
.logs-page {
  max-width: 1000px;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-left h1 {
  font-size: 18px;
  font-weight: 600;
}

.header-actions {
  display: flex;
  gap: 6px;
}

.log-container {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}

.log-info-bar {
  display: flex;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 11px;
  color: var(--muted-fg);
  font-family: 'Consolas', 'Monaco', monospace;
}

.log-view {
  flex: 1;
  overflow-y: auto;
  padding: 8px 12px;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 12px;
  line-height: 1.5;
}

.log-line {
  white-space: pre-wrap;
  word-break: break-all;
}

.log-error {
  color: var(--danger);
}

.log-warn {
  color: var(--warning);
}

.log-info {
  color: var(--info);
}

.log-default {
  color: var(--fg);
}

.empty-log {
  text-align: center;
  padding: 48px;
  color: var(--muted-fg);
}

.loading {
  text-align: center;
  padding: 48px;
  color: var(--muted-fg);
}
</style>
