import * as fs from 'fs'
import * as path from 'path'
import { parse, stringify } from '@iarna/toml'
import type {
  FrpcConfig,
  ProxyConfig,
  VisitorConfig,
  ProxyType,
  AuthConfig,
  TransportConfig,
  LogConfig,
  WebServerConfig,
  ProxyTransport,
  HealthCheckConfig,
  LoadBalancerConfig,
  ClientPluginConfig,
} from '../../shared/types'

/**
 * Manages frpc TOML configuration files.
 * Maps between frp v0.72.1 official TOML structure and our internal FrpcConfig type.
 * Reference: https://gofrp.org/zh-cn/docs/reference/client-configures/
 *
 * Key mapping rules:
 * - UI "disabled" proxy → writes `enabled = false` (NOT removed from file)
 * - UI "token" (convenience) → maps to `auth.token`
 * - UI "stunServer" → maps to `natHoleStunServer` (top-level, NOT transport)
 *   NOTE: frp docs say transport has no stunServer; the field is `natHoleStunServer`
 * - Proxy `hostHeaderRewrite` is a STRING in frp (e.g. "example.com"), not boolean
 */
export class ConfigManager {

  loadConfig(configPath: string): FrpcConfig {
    const raw = fs.readFileSync(configPath, 'utf-8')
    return this.parseTOML(raw)
  }

  saveConfig(configPath: string, config: FrpcConfig): void {
    // Read original file to preserve formatting/comments.
    // Only replace fields that the UI modified; keep everything else as-is.
    // New fields get appended in their proper section.
    let raw = ''
    if (fs.existsSync(configPath)) {
      raw = fs.readFileSync(configPath, 'utf-8')
    }

    // If file is empty or missing, generate from template (first save)
    if (!raw.trim()) {
      const toml = this.generateTOML(config)
      fs.writeFileSync(configPath, toml, 'utf-8')
      return
    }

    // Otherwise: in-place patch the raw text
    const patched = this.patchTOML(raw, config)
    fs.writeFileSync(configPath, patched, 'utf-8')
  }

  /**
   * Remove TOML-spec-allowed underscores in numeric literals.
   * @iarna/toml writes 16521 as "16_521"; frp configs conventionally use plain digits.
   */
  private stripNumberUnderscores(toml: string): string {
    return toml.replace(/(\d)_(\d)/g, '$1$2')
  }

  /**
   * Format a TOML scalar value (string, number, boolean, array) for output.
   */
  private formatTOMLValue(val: any): string {
    if (typeof val === 'string') {
      // Escape backslash and double-quote, wrap in double quotes
      return '"' + val.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
    }
    if (typeof val === 'boolean') return val ? 'true' : 'false'
    if (typeof val === 'number') return String(val)
    if (Array.isArray(val)) {
      if (val.length === 0) return '[]'
      return '[' + val.map(v => this.formatTOMLValue(v)).join(', ') + ']'
    }
    if (val === null || val === undefined) return '""'
    // Object: shouldn't reach here for scalar fields
    return JSON.stringify(val)
  }

  /**
   * Patch an existing TOML string in-place, replacing only changed fields
   * and appending new ones. Preserves comments, blank lines, and ordering.
   *
   * Strategy:
   * - For top-level scalar keys (serverAddr, serverPort, loginFailExit, etc.):
   *   find the line and replace its value. If not found, append at end.
   * - For section keys (transport.xxx, webServer.xxx, log.xxx):
   *   find the [section] header, then the key within it. Replace or append
   *   after the header (or before next section).
   * - Proxies/visitors arrays: full regeneration of those blocks only,
   *   replacing all [[proxies]] / [[visitors]] blocks with fresh content.
   */
  private patchTOML(raw: string, config: FrpcConfig): string {
    let lines = raw.split(/\r?\n/)
    const originalLines = [...lines]

    // ===== 1. Top-level scalars =====
    const topLevelScalars: Record<string, any> = {}
    if (config.serverAddr !== undefined) topLevelScalars.serverAddr = config.serverAddr
    if (config.serverPort !== undefined) topLevelScalars.serverPort = config.serverPort
    if (config.user) topLevelScalars.user = config.user
    if (config.clientID) topLevelScalars.clientID = config.clientID
    if (config.natHoleStunServer) topLevelScalars.natHoleStunServer = config.natHoleStunServer
    if (config.dnsServer) topLevelScalars.dnsServer = config.dnsServer
    if (config.loginFailExit !== undefined) topLevelScalars.loginFailExit = config.loginFailExit
    if (config.udpPacketSize !== undefined) topLevelScalars.udpPacketSize = config.udpPacketSize

    for (const [key, val] of Object.entries(topLevelScalars)) {
      lines = this.replaceOrAppendTopLevel(lines, key, val)
    }

    // ===== 2. Section keys (transport, webServer, log, etc.) =====
    // transport.*
    if (config.transport) {
      const t = config.transport
      const transportFields: Record<string, any> = {}
      if (t.protocol !== undefined) transportFields.protocol = t.protocol
      if (t.tcpMux !== undefined) transportFields.tcpMux = t.tcpMux
      if (t.tcpMuxKeepaliveInterval !== undefined) transportFields.tcpMuxKeepaliveInterval = t.tcpMuxKeepaliveInterval
      if (t.heartbeatInterval !== undefined) transportFields.heartbeatInterval = t.heartbeatInterval
      if (t.heartbeatTimeout !== undefined) transportFields.heartbeatTimeout = t.heartbeatTimeout
      if (t.poolCount !== undefined) transportFields.poolCount = t.poolCount
      if (t.proxyURL) transportFields.proxyURL = t.proxyURL
      if (t.wireProtocol) transportFields.wireProtocol = t.wireProtocol
      if (t.dialServerTimeout !== undefined) transportFields.dialServerTimeout = t.dialServerTimeout
      if (t.dialServerKeepalive !== undefined) transportFields.dialServerKeepalive = t.dialServerKeepalive

      // Also handle transport.tls.* as nested (dotted keys under [transport])
      if (t.tls) {
        if (t.tls.enable !== undefined) transportFields['tls.enable'] = t.tls.enable
        if (t.tls.serverName) transportFields['tls.serverName'] = t.tls.serverName
        if (t.tls.disableCustomTLSFirstByte !== undefined) transportFields['tls.disableCustomTLSFirstByte'] = t.tls.disableCustomTLSFirstByte
      }

      for (const [key, val] of Object.entries(transportFields)) {
        // In TOML, transport fields can be written as:
        //   transport.protocol = "tcp"   (dotted top-level style)
        //   [transport]\n protocol = "tcp"  (section style)
        // We support both by trying dotted first, then section.
        lines = this.replaceOrAppendDottedOrSection(lines, 'transport', key, val)
      }
    }

    // webServer.*
    if (config.webServer) {
      const w = config.webServer
      const fields: Record<string, any> = {}
      if (w.addr) fields.addr = w.addr
      if (w.port !== undefined) fields.port = w.port
      if (w.user) fields.user = w.user
      if (w.password) fields.password = w.password
      if (w.pprofEnable !== undefined) fields.pprofEnable = w.pprofEnable
      for (const [key, val] of Object.entries(fields)) {
        lines = this.replaceOrAppendDottedOrSection(lines, 'webServer', key, val)
      }
    }

    // log.*
    if (config.log) {
      const l = config.log
      const fields: Record<string, any> = {}
      if (l.level) fields.level = l.level
      if (l.to) fields.to = l.to
      if (l.maxDays !== undefined) fields.maxDays = l.maxDays
      if (l.disablePrintColor !== undefined) fields.disablePrintColor = l.disablePrintColor
      for (const [key, val] of Object.entries(fields)) {
        lines = this.replaceOrAppendDottedOrSection(lines, 'log', key, val)
      }
    }

    // auth.token (convenience)
    const token = config.token ?? config.auth?.token
    if (token) {
      lines = this.replaceOrAppendDottedOrSection(lines, 'auth', 'token', token)
    }

    // ===== 3. Proxies and visitors arrays (full regeneration of those blocks) =====
    lines = this.replaceProxyBlocks(lines, config.proxies)

    // Clean up: remove underscores in numbers
    let result = lines.join('\n')
    result = this.stripNumberUnderscores(result)

    // Preserve trailing newline if original had one
    if (raw.endsWith('\n') && !result.endsWith('\n')) {
      result += '\n'
    }

    return result
  }

  /**
   * Replace a top-level scalar key in the TOML text.
   * If the key exists as `key = value` at top level (not inside a section),
   * replace the value. If not found, append `key = value` at the end.
   */
  private replaceOrAppendTopLevel(lines: string[], key: string, val: any): string[] {
    const formatted = this.formatTOMLValue(val)
    let inSection = false
    let found = false

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const trimmed = line.trim()

      // Track section context
      if (/^\[/.test(trimmed)) {
        inSection = true
        continue
      }

      // Only replace top-level keys (when not inside a section)
      if (!inSection) {
        const match = trimmed.match(/^([\w]+)\s*=\s*(.*)$/)
        if (match && match[1] === key) {
          lines[i] = line.replace(/^(\s*)([\w]+)\s*=\s*(.*)$/, `$1${key} = ${formatted}`)
          found = true
          break
        }
      }
    }

    if (!found) {
      // Append at end
      lines.push(`${key} = ${formatted}`)
    }

    return lines
  }

  /**
   * Replace or append a key within a section.
   * Supports both styles:
   *   section.key = value          (dotted top-level)
   *   [section]\n key = value      (section block)
   *
   * If the key exists in either form, replace it.
   * If not, append under the section block (creating it if needed).
   */
  private replaceOrAppendDottedOrSection(
    lines: string[],
    section: string,
    key: string,
    val: any
  ): string[] {
    const formatted = this.formatTOMLValue(val)

    // Style 1: dotted key (e.g. "transport.protocol = "tcp"")
    const dottedPattern = new RegExp(`^\\s*${this.escapeRegex(section)}\\.${this.escapeRegex(key)}\\s*=`)
    for (let i = 0; i < lines.length; i++) {
      if (dottedPattern.test(lines[i])) {
        lines[i] = `${section}.${key} = ${formatted}`
        return lines
      }
    }

    // Style 2: section block ([section] header + key = value)
    let sectionStart = -1
    let sectionEnd = lines.length

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()
      if (trimmed === `[${section}]` || trimmed === `[[${section}]]`) {
        sectionStart = i
        continue
      }
      // End of section = next [section] header
      if (sectionStart >= 0 && /^\[/.test(trimmed)) {
        sectionEnd = i
        break
      }
    }

    if (sectionStart >= 0) {
      // Section exists — look for the key within it
      const keyPattern = new RegExp(`^\\s*${this.escapeRegex(key)}\\s*=`)
      for (let i = sectionStart + 1; i < sectionEnd; i++) {
        if (keyPattern.test(lines[i])) {
          // Replace the value, preserve leading whitespace
          const indent = lines[i].match(/^(\s*)/)?.[1] ?? ''
          lines[i] = `${indent}${key} = ${formatted}`
          return lines
        }
      }
      // Key not found in section — insert before the next section (or at end)
      const insertAt = sectionEnd
      // Find a good insertion point (after last non-empty line in section)
      let insertIdx = insertAt
      while (insertIdx > sectionStart + 1 && lines[insertIdx - 1].trim() === '') {
        insertIdx--
      }
      lines.splice(insertIdx, 0, `${key} = ${formatted}`)
      return lines
    }

    // Section doesn't exist — create it at end with the key
    lines.push('')
    lines.push(`[${section}]`)
    lines.push(`${key} = ${formatted}`)
    return lines
  }

  /**
   * Toggle proxy blocks in-place: comment out disabled ones, uncomment enabled ones.
   * Does NOT delete or regenerate blocks — only adds/removes "# " prefixes.
   * New proxies (not found in file) are appended at the end.
   * Deleted proxies (in file but not in config) are removed.
   */
  private replaceProxyBlocks(lines: string[], proxies: ProxyConfig[]): string[] {
    // 1. Parse existing [[proxies]] blocks from the raw text.
    //    Each block = the [[proxies]] header line + following lines until next section.
    //    A block may be active (header is "[[proxies]]") or commented (header is "# [[proxies]]").
    type Block = { startIdx: number; endIdx: number; name: string; commented: boolean; rawLines: string[] }

    const blocks: Block[] = []
    let i = 0
    while (i < lines.length) {
      const trimmed = lines[i].trim()

      // Match active or commented [[proxies]] header
      const activeMatch = trimmed === '[[proxies]]'
      const commentedMatch = /^#\s*\[\[proxies\]\]/.test(trimmed)

      if (activeMatch || commentedMatch) {
        const startIdx = i
        const commented = commentedMatch
        i++

        // Collect lines until next section header (active or commented)
        const blockLines: string[] = [lines[startIdx]]
        while (i < lines.length) {
          const t = lines[i].trim()
          // Stop at next section header (but allow blank lines and key=value inside block)
          if (/^\[/.test(t) || /^#\s*\[\[/.test(t)) break
          blockLines.push(lines[i])
          i++
        }

        // Extract proxy name from block (strip # prefix if commented)
        let name = ''
        for (const bl of blockLines) {
          const bt = bl.trim().replace(/^#\s*/, '')
          const m = bt.match(/^name\s*=\s*"(.+)"/)
          if (m) { name = m[1]; break }
        }

        blocks.push({ startIdx, endIdx: i, name, commented, rawLines: blockLines })
      } else {
        i++
      }
    }

    // 2. Build a name→proxy map for quick lookup
    const proxyMap = new Map<string, ProxyConfig>()
    for (const p of proxies) {
      proxyMap.set(p.name, p)
    }

    // 3. Process: rebuild lines, replacing blocks in-place
    const result: string[] = []
    let blockIdx = 0
    let inBlockSkip = false

    for (let li = 0; li < lines.length; li++) {
      // Check if we're entering a proxies block
      const block = blocks[blockIdx]
      if (block && li === block.startIdx) {
        const proxy = proxyMap.get(block.name)

        if (proxy) {
          // Proxy exists in config — toggle comment state
          if (proxy.disabled && !block.commented) {
            // Comment out: add "# " to each line
            for (const bl of block.rawLines) {
              if (bl.trim() === '') continue // skip blank lines
              result.push('# ' + bl)
            }
            result.push('')
          } else if (!proxy.disabled && block.commented) {
            // Uncomment: remove "# " from each line
            for (const bl of block.rawLines) {
              if (bl.trim() === '') continue
              result.push(bl.replace(/^#\s?/, ''))
            }
            result.push('')
          } else {
            // Keep as-is (active stays active, commented stays commented)
            for (const bl of block.rawLines) {
              if (bl.trim() === '') continue
              result.push(bl)
            }
            result.push('')
          }
          // Remove from map so we know it's been handled
          proxyMap.delete(block.name)
        } else {
          // Proxy not in config — delete the block (skip all its lines)
        }

        // Skip past this block's lines
        li = block.endIdx - 1
        blockIdx++
      } else {
        // Normal line — keep it
        result.push(lines[li])
      }
    }

    // 4. Append new proxies that weren't found in the file
    const newProxies = Array.from(proxyMap.values())
    if (newProxies.length > 0) {
      // Remove trailing empty lines
      while (result.length > 0 && result[result.length - 1].trim() === '') {
        result.pop()
      }
      result.push('')

      for (const p of newProxies) {
        if (p.disabled) {
          result.push('# [[proxies]]')
          result.push(`# name = "${p.name}"`)
          result.push(`# type = "${p.type}"`)
          if (p.localIP) result.push(`# localIP = "${p.localIP}"`)
          if (p.localPort) result.push(`# localPort = ${p.localPort}`)
          if (p.remotePort) result.push(`# remotePort = ${p.remotePort}`)
          if (p.customDomains?.length) result.push(`# customDomains = [${p.customDomains.map(d => `"${d}"`).join(', ')}]`)
          if (p.subdomain) result.push(`# subdomain = "${p.subdomain}"`)
          if (p.secretKey) result.push(`# secretKey = "${p.secretKey}"`)
          result.push('')
        } else {
          result.push('[[proxies]]')
          result.push(`name = "${p.name}"`)
          result.push(`type = "${p.type}"`)
          if (p.localIP) result.push(`localIP = "${p.localIP}"`)
          if (p.localPort) result.push(`localPort = ${p.localPort}`)
          if (p.remotePort) result.push(`remotePort = ${p.remotePort}`)
          if (p.customDomains?.length) result.push(`customDomains = [${p.customDomains.map(d => `"${d}"`).join(', ')}]`)
          if (p.subdomain) result.push(`subdomain = "${p.subdomain}"`)
          if (p.secretKey) result.push(`secretKey = "${p.secretKey}"`)
          if (p.allowUsers?.length) result.push(`allowUsers = [${p.allowUsers.map(u => `"${u}"`).join(', ')}]`)
          if (p.httpUser) result.push(`httpUser = "${p.httpUser}"`)
          if (p.httpPassword) result.push(`httpPassword = "${p.httpPassword}"`)
          if (p.hostHeaderRewrite) result.push(`hostHeaderRewrite = "${p.hostHeaderRewrite}"`)
          result.push('')
        }
      }
    }

    return result
  }

  private escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  getRaw(configPath: string): string {
    if (!fs.existsSync(configPath)) return ''
    return fs.readFileSync(configPath, 'utf-8')
  }

  setRaw(configPath: string, raw: string): void {
    fs.writeFileSync(configPath, raw, 'utf-8')
  }

  /**
   * Parse TOML string into FrpcConfig.
   * Reads exactly what the file contains — does NOT inject defaults.
   * UI shows what the file has; empty fields stay empty.
   */
  parseTOML(raw: string): FrpcConfig {
    const parsed = parse(raw) as any

    // Auth: token may be at top level (legacy) or under auth.token
    const auth: AuthConfig | undefined = parsed.auth
      ? {
          method: parsed.auth.method,
          additionalScopes: parsed.auth.additionalScopes,
          token: parsed.auth.token,
          oidc: parsed.auth.oidc,
        }
      : undefined

    // Convenience: expose auth.token as config.token for UI
    const token = auth?.token ?? parsed.token

    // Transport — read as-is, no defaults
    const transport: TransportConfig = parsed.transport
      ? {
          protocol: parsed.transport.protocol,
          wireProtocol: parsed.transport.wireProtocol,
          dialServerTimeout: parsed.transport.dialServerTimeout,
          dialServerKeepalive: parsed.transport.dialServerKeepalive,
          connectServerLocalIP: parsed.transport.connectServerLocalIP,
          proxyURL: parsed.transport.proxyURL,
          poolCount: parsed.transport.poolCount,
          tcpMux: parsed.transport.tcpMux,
          tcpMuxKeepaliveInterval: parsed.transport.tcpMuxKeepaliveInterval,
          quic: parsed.transport.quic,
          heartbeatInterval: parsed.transport.heartbeatInterval,
          heartbeatTimeout: parsed.transport.heartbeatTimeout,
          tls: parsed.transport.tls ? {
            enable: parsed.transport.tls.enable,
            disableCustomTLSFirstByte: parsed.transport.tls.disableCustomTLSFirstByte,
            certFile: parsed.transport.tls.certFile,
            keyFile: parsed.transport.tls.keyFile,
            trustedCaFile: parsed.transport.tls.trustedCaFile,
            useSystemCa: parsed.transport.tls.useSystemCa,
            serverName: parsed.transport.tls.serverName,
          } : undefined,
        }
      : {}

    // Log — read as-is, no defaults
    const log: LogConfig = parsed.log ?? {}

    const config: FrpcConfig = {
      serverAddr: parsed.serverAddr ?? '',
      serverPort: parsed.serverPort,
      user: parsed.user,
      clientID: parsed.clientID,
      natHoleStunServer: parsed.natHoleStunServer,
      dnsServer: parsed.dnsServer,
      loginFailExit: parsed.loginFailExit,
      start: parsed.start,
      includes: parsed.includes,
      auth,
      transport,
      log,
      webServer: parsed.webServer,
      metricsServer: parsed.metricsServer,
      virtualNet: parsed.virtualNet,
      store: parsed.store,
      metadatas: parsed.metadatas,
      featureGates: parsed.featureGates,
      udpPacketSize: parsed.udpPacketSize,
      proxies: [],
      visitors: [],
      token,
    }

    if (Array.isArray(parsed.proxies)) {
      config.proxies = parsed.proxies.map((p: any) => this.normalizeProxy(p))
    }

    if (Array.isArray(parsed.visitors)) {
      config.visitors = parsed.visitors.map((v: any) => this.normalizeVisitor(v))
    }

    // Also scan for commented-out [[proxies]] blocks (disabled proxies)
    // @iarna/toml skips comments, so we parse them manually
    const commentedProxies = this.parseCommentedProxies(raw)
    for (const cp of commentedProxies) {
      // Only add if not already in the list (avoid duplicates)
      if (!config.proxies.some(p => p.name === cp.name)) {
        config.proxies.push(cp)
      }
    }

    return config
  }

  /**
   * Scan raw TOML text for commented-out [[proxies]] blocks.
   * These are proxies that were disabled (commented out) by the UI.
   * Returns them as ProxyConfig with disabled=true.
   */
  private parseCommentedProxies(raw: string): ProxyConfig[] {
    const lines = raw.split(/\r?\n/)
    const result: ProxyConfig[] = []
    let i = 0

    while (i < lines.length) {
      const trimmed = lines[i].trim()

      // Match "# [[proxies]]"
      if (/^#\s*\[\[proxies\]\]/.test(trimmed)) {
        i++
        const fields: Record<string, any> = {}

        // Collect commented key=value lines until next section or blank gap
        while (i < lines.length) {
          const t = lines[i].trim()
          if (t === '') { i++; continue }
          // Stop at next section header (commented or active)
          if (/^#\s*\[\[/.test(t) || /^\[\[/.test(t) || /^\[/.test(t)) break
          // Match "# key = value"
          const m = t.match(/^#\s*(\w+)\s*=\s*(.*)$/)
          if (m) {
            const key = m[1]
            let val: any = m[2]
            // Strip quotes from strings
            if (typeof val === 'string' && val.startsWith('"') && val.endsWith('"')) {
              val = val.slice(1, -1)
            } else if (/^\d+$/.test(val)) {
              val = parseInt(val, 10)
            } else if (/^\[.*\]$/.test(val)) {
              // Array: ["a", "b"]
              val = val.replace(/[\[\]]/g, '').split(',').map((s: string) => s.trim().replace(/^"|"$/g, '')).filter(Boolean)
            }
            fields[key] = val
          }
          i++
        }

        if (fields.name) {
          result.push({
            name: fields.name,
            type: fields.type ?? 'tcp',
            localIP: fields.localIP ?? '127.0.0.1',
            localPort: fields.localPort,
            remotePort: fields.remotePort,
            customDomains: Array.isArray(fields.customDomains) ? fields.customDomains : undefined,
            subdomain: fields.subdomain,
            secretKey: fields.secretKey,
            httpUser: fields.httpUser,
            httpPassword: fields.httpPassword,
            disabled: true,
          } as ProxyConfig)
        }
      } else {
        i++
      }
    }

    return result
  }

  /**
   * Generate TOML string from FrpcConfig.
   * Disabled proxies are written with `enabled = false` (not removed).
   */
  generateTOML(config: FrpcConfig): string {
    const obj: any = {}

    // Top-level connection
    obj.serverAddr = config.serverAddr
    obj.serverPort = config.serverPort
    if (config.user) obj.user = config.user
    if (config.clientID) obj.clientID = config.clientID
    if (config.natHoleStunServer) obj.natHoleStunServer = config.natHoleStunServer
    if (config.dnsServer) obj.dnsServer = config.dnsServer
    if (config.loginFailExit !== undefined) obj.loginFailExit = config.loginFailExit
    if (config.start?.length) obj.start = config.start
    if (config.includes?.length) obj.includes = config.includes
    if (config.udpPacketSize) obj.udpPacketSize = config.udpPacketSize

    // Auth
    const token = config.token ?? config.auth?.token
    if (config.auth || token) {
      obj.auth = {
        method: config.auth?.method ?? 'token',
        ...(token ? { token } : {}),
      }
      if (config.auth?.additionalScopes) obj.auth.additionalScopes = config.auth.additionalScopes
      if (config.auth?.oidc) obj.auth.oidc = config.auth.oidc
    }

    // Log — only write section if at least one field is set
    const logObj: any = {}
    if (config.log.level) logObj.level = config.log.level
    if (config.log.to) logObj.to = config.log.to
    if (config.log.maxDays !== undefined) logObj.maxDays = config.log.maxDays
    if (config.log.disablePrintColor !== undefined) logObj.disablePrintColor = config.log.disablePrintColor
    if (Object.keys(logObj).length > 0) obj.log = logObj

    // Transport — only write section if at least one field is set
    const transportObj: any = {}
    const t = config.transport
    if (t.protocol) transportObj.protocol = t.protocol
    if (t.wireProtocol) transportObj.wireProtocol = t.wireProtocol
    if (t.dialServerTimeout !== undefined) transportObj.dialServerTimeout = t.dialServerTimeout
    if (t.dialServerKeepalive !== undefined) transportObj.dialServerKeepalive = t.dialServerKeepalive
    if (t.connectServerLocalIP) transportObj.connectServerLocalIP = t.connectServerLocalIP
    if (t.proxyURL) transportObj.proxyURL = t.proxyURL
    if (t.poolCount !== undefined) transportObj.poolCount = t.poolCount
    if (t.tcpMux !== undefined) transportObj.tcpMux = t.tcpMux
    if (t.tcpMuxKeepaliveInterval !== undefined) transportObj.tcpMuxKeepaliveInterval = t.tcpMuxKeepaliveInterval
    if (t.quic) transportObj.quic = t.quic
    if (t.heartbeatInterval !== undefined) transportObj.heartbeatInterval = t.heartbeatInterval
    if (t.heartbeatTimeout !== undefined) transportObj.heartbeatTimeout = t.heartbeatTimeout
    if (t.tls) {
      const tlsObj: any = {}
      if (t.tls.enable !== undefined) tlsObj.enable = t.tls.enable
      if (t.tls.disableCustomTLSFirstByte !== undefined) tlsObj.disableCustomTLSFirstByte = t.tls.disableCustomTLSFirstByte
      if (t.tls.certFile) tlsObj.certFile = t.tls.certFile
      if (t.tls.keyFile) tlsObj.keyFile = t.tls.keyFile
      if (t.tls.trustedCaFile) tlsObj.trustedCaFile = t.tls.trustedCaFile
      if (t.tls.useSystemCa !== undefined) tlsObj.useSystemCa = t.tls.useSystemCa
      if (t.tls.serverName) tlsObj.serverName = t.tls.serverName
      if (Object.keys(tlsObj).length > 0) transportObj.tls = tlsObj
    }
    if (Object.keys(transportObj).length > 0) obj.transport = transportObj

    // WebServer
    if (config.webServer) {
      obj.webServer = {}
      if (config.webServer.addr) obj.webServer.addr = config.webServer.addr
      obj.webServer.port = config.webServer.port
      if (config.webServer.user) obj.webServer.user = config.webServer.user
      if (config.webServer.password) obj.webServer.password = config.webServer.password
      if (config.webServer.pprofEnable !== undefined) obj.webServer.pprofEnable = config.webServer.pprofEnable
    }

    // MetricsServer
    if (config.metricsServer) {
      obj.metricsServer = {}
      if (config.metricsServer.addr) obj.metricsServer.addr = config.metricsServer.addr
      if (config.metricsServer.port !== undefined) obj.metricsServer.port = config.metricsServer.port
      if (config.metricsServer.user) obj.metricsServer.user = config.metricsServer.user
      if (config.metricsServer.password) obj.metricsServer.password = config.metricsServer.password
      if (config.metricsServer.pprofEnable !== undefined) obj.metricsServer.pprofEnable = config.metricsServer.pprofEnable
    }

    // VirtualNet
    if (config.virtualNet) obj.virtualNet = config.virtualNet

    // Store
    if (config.store) obj.store = config.store

    // Metadatas
    if (config.metadatas) obj.metadatas = config.metadatas

    // FeatureGates
    if (config.featureGates) obj.featureGates = config.featureGates

    // Proxies
    // Proxies (only write if non-empty)
    if (config.proxies.length > 0) {
      obj.proxies = config.proxies.map(p => this.denormalizeProxy(p))
    }

    // Visitors
    // Visitors (only write if non-empty)
    if (config.visitors.length > 0) {
      obj.visitors = config.visitors.map(v => this.denormalizeVisitor(v))
    }

    // Post-process: remove underscores in numbers for standard frp format
    return this.stripNumberUnderscores(stringify(obj))
  }

  validate(config: FrpcConfig): string[] {
    const errors: string[] = []

    if (!config.serverAddr) {
      errors.push('服务器地址 (serverAddr) 必填')
    }
    if (!config.serverPort || config.serverPort < 1 || config.serverPort > 65535) {
      errors.push('服务器端口 (serverPort) 必须在 1-65535 之间')
    }

    const names = new Set<string>()
    for (const proxy of config.proxies) {
      if (proxy.disabled) continue
      if (!proxy.name) {
        errors.push('代理名称必填')
      } else if (names.has(proxy.name)) {
        errors.push(`代理名称重复: ${proxy.name}`)
      } else {
        names.add(proxy.name)
      }

      // Plugin proxies don't need localIP/localPort
      if (!proxy.plugin) {
        if (!proxy.localIP) {
          errors.push(`代理 "${proxy.name}": localIP 必填`)
        }
        if (!proxy.localPort || proxy.localPort < 1 || proxy.localPort > 65535) {
          errors.push(`代理 "${proxy.name}": localPort 必须在 1-65535 之间`)
        }
      }

      if ((proxy.type === 'tcp' || proxy.type === 'udp') && !proxy.remotePort) {
        errors.push(`代理 "${proxy.name}": ${proxy.type} 类型需要 remotePort`)
      }

      if ((proxy.type === 'http' || proxy.type === 'https') &&
          (!proxy.customDomains?.length && !proxy.subdomain)) {
        errors.push(`代理 "${proxy.name}": ${proxy.type} 类型需要 customDomains 或 subdomain`)
      }

      if (proxy.type === 'tcpmux' && !proxy.multiplexer) {
        errors.push(`代理 "${proxy.name}": tcpmux 类型需要 multiplexer 字段`)
      }
    }

    return errors
  }

  checkPortConflict(proxies: ProxyConfig[], excludeName?: string): Map<number, string[]> {
    const portMap = new Map<number, string[]>()
    for (const p of proxies) {
      if (p.name === excludeName || p.disabled) continue
      if (p.remotePort) {
        const existing = portMap.get(p.remotePort) ?? []
        existing.push(p.name)
        portMap.set(p.remotePort, existing)
      }
    }
    const conflicts = new Map<number, string[]>()
    for (const [port, names] of portMap) {
      if (names.length > 1) conflicts.set(port, names)
    }
    return conflicts
  }

  // ===== Private: proxy normalization =====

  private normalizeProxy(p: any): ProxyConfig {
    const proxy: ProxyConfig = {
      name: p.name ?? '',
      type: (p.type ?? 'tcp') as ProxyType,
      localIP: p.localIP ?? '127.0.0.1',
      localPort: p.localPort,
      enabled: p.enabled,
      remotePort: p.remotePort,
      customDomains: this.asArray(p.customDomains),
      subdomain: p.subdomain,
      locations: this.asArray(p.locations),
      httpUser: p.httpUser,
      httpPassword: p.httpPassword,
      hostHeaderRewrite: p.hostHeaderRewrite,
      requestHeaders: p.requestHeaders,
      responseHeaders: p.responseHeaders,
      routeByHTTPUser: p.routeByHTTPUser,
      multiplexer: p.multiplexer,
      secretKey: p.secretKey,
      allowUsers: this.asArray(p.allowUsers),
      natTraversal: p.natTraversal,
      metadatas: p.metadatas,
      annotations: p.annotations,
      // Transport
      transport: p.transport ? {
        useEncryption: p.transport.useEncryption,
        useCompression: p.transport.useCompression,
        bandwidthLimit: p.transport.bandwidthLimit,
        bandwidthLimitMode: p.transport.bandwidthLimitMode,
        proxyProtocolVersion: p.transport.proxyProtocolVersion,
      } : undefined,
      // Load balancer
      loadBalancer: p.loadBalancer,
      // Health check
      healthCheck: p.healthCheck,
      // Plugin
      plugin: p.plugin,
      // UI flag: if enabled === false, treat as disabled
      disabled: p.enabled === false ? true : false,
    }
    return proxy
  }

  private denormalizeProxy(p: ProxyConfig): any {
    const obj: any = {
      name: p.name,
      type: p.type,
    }

    // enabled: write false if disabled (default true is omitted)
    if (p.disabled) {
      obj.enabled = false
    } else if (p.enabled === false) {
      obj.enabled = false
    }

    // Backend (localIP/localPort) - skip if plugin is set
    if (!p.plugin) {
      if (p.localIP) obj.localIP = p.localIP
      if (p.localPort) obj.localPort = p.localPort
    }

    // Plugin
    if (p.plugin) obj.plugin = p.plugin

    // TCP/UDP
    if (p.remotePort) obj.remotePort = p.remotePort

    // HTTP/HTTPS/TCPMUX
    if (p.customDomains?.length) obj.customDomains = p.customDomains
    if (p.subdomain) obj.subdomain = p.subdomain

    // HTTP
    if (p.locations?.length) obj.locations = p.locations
    if (p.httpUser) obj.httpUser = p.httpUser
    if (p.httpPassword) obj.httpPassword = p.httpPassword
    if (p.hostHeaderRewrite) obj.hostHeaderRewrite = p.hostHeaderRewrite
    if (p.requestHeaders) obj.requestHeaders = p.requestHeaders
    if (p.responseHeaders) obj.responseHeaders = p.responseHeaders
    if (p.routeByHTTPUser) obj.routeByHTTPUser = p.routeByHTTPUser

    // TCPMUX
    if (p.multiplexer) obj.multiplexer = p.multiplexer

    // STCP/XTCP/SUDP
    if (p.secretKey) obj.secretKey = p.secretKey
    if (p.allowUsers?.length) obj.allowUsers = p.allowUsers
    if (p.natTraversal) obj.natTraversal = p.natTraversal

    // Transport
    if (p.transport) {
      obj.transport = {}
      if (p.transport.useEncryption !== undefined) obj.transport.useEncryption = p.transport.useEncryption
      if (p.transport.useCompression !== undefined) obj.transport.useCompression = p.transport.useCompression
      if (p.transport.bandwidthLimit) obj.transport.bandwidthLimit = p.transport.bandwidthLimit
      if (p.transport.bandwidthLimitMode) obj.transport.bandwidthLimitMode = p.transport.bandwidthLimitMode
      if (p.transport.proxyProtocolVersion) obj.transport.proxyProtocolVersion = p.transport.proxyProtocolVersion
    }

    // Load balancer
    if (p.loadBalancer) obj.loadBalancer = p.loadBalancer

    // Health check
    if (p.healthCheck) obj.healthCheck = p.healthCheck

    // Metadata
    if (p.metadatas) obj.metadatas = p.metadatas
    if (p.annotations) obj.annotations = p.annotations

    return obj
  }

  // ===== Private: visitor normalization =====

  private normalizeVisitor(v: any): VisitorConfig {
    return {
      name: v.name ?? '',
      type: (v.type ?? 'stcp') as 'stcp' | 'xtcp' | 'sudp',
      enabled: v.enabled,
      secretKey: v.secretKey,
      serverUser: v.serverUser,
      serverName: v.serverName ?? '',
      bindAddr: v.bindAddr ?? '127.0.0.1',
      bindPort: v.bindPort ?? 0,
      transport: v.transport,
      // XTCP visitor
      protocol: v.protocol,
      keepTunnelOpen: v.keepTunnelOpen,
      maxRetriesAnHour: v.maxRetriesAnHour,
      minRetryInterval: v.minRetryInterval,
      fallbackTo: v.fallbackTo,
      fallbackTimeoutMs: v.fallbackTimeoutMs,
      natTraversal: v.natTraversal,
    }
  }

  private denormalizeVisitor(v: VisitorConfig): any {
    const obj: any = {
      name: v.name,
      type: v.type,
      serverName: v.serverName,
      bindPort: v.bindPort,
    }
    if (v.enabled === false) obj.enabled = false
    if (v.secretKey) obj.secretKey = v.secretKey
    if (v.serverUser) obj.serverUser = v.serverUser
    if (v.bindAddr) obj.bindAddr = v.bindAddr
    if (v.transport) obj.transport = v.transport
    // XTCP
    if (v.protocol) obj.protocol = v.protocol
    if (v.keepTunnelOpen !== undefined) obj.keepTunnelOpen = v.keepTunnelOpen
    if (v.maxRetriesAnHour) obj.maxRetriesAnHour = v.maxRetriesAnHour
    if (v.minRetryInterval) obj.minRetryInterval = v.minRetryInterval
    if (v.fallbackTo) obj.fallbackTo = v.fallbackTo
    if (v.fallbackTimeoutMs) obj.fallbackTimeoutMs = v.fallbackTimeoutMs
    if (v.natTraversal) obj.natTraversal = v.natTraversal
    return obj
  }

  private asArray(v: any): string[] | undefined {
    if (Array.isArray(v)) return v.length > 0 ? v : undefined
    if (typeof v === 'string') return [v]
    return undefined
  }

  /**
   * Create a minimal config for new profiles.
   * Uses the user-specified standard template with required defaults
   * that must always be present (webServer for hot reload, loginFailExit
   * to prevent crash on connection failure, heartbeat/tcpMux settings).
   */
  createDefaultConfig(): FrpcConfig {
    return {
      serverAddr: '127.0.0.1',
      serverPort: 7000,
      loginFailExit: false,
      transport: {
        protocol: 'tcp',
        tcpMux: true,
        tcpMuxKeepaliveInterval: 30,
        heartbeatInterval: 30,
        heartbeatTimeout: 90,
      },
      webServer: {
        addr: '127.0.0.1',
        port: 7405,
      },
      proxies: [],
      visitors: [],
      log: {},
    }
  }
}

export const configManager = new ConfigManager()
