/**
 * Shared types between main process and renderer
 * Field names match frp v0.72.1 official TOML config structure.
 * Reference: https://gofrp.org/zh-cn/docs/reference/client-configures/
 */

/** Proxy type supported by frp */
export type ProxyType = 'tcp' | 'udp' | 'http' | 'https' | 'stcp' | 'xtcp' | 'sudp' | 'tcpmux'

/** Proxy transport (per-proxy network layer) */
export interface ProxyTransport {
  useEncryption?: boolean
  useCompression?: boolean
  bandwidthLimit?: string        // e.g. "1MB"
  bandwidthLimitMode?: 'client' | 'server'
  proxyProtocolVersion?: 'v1' | 'v2'
}

/** Health check config */
export interface HealthCheckConfig {
  type: 'tcp' | 'http'
  timeoutSeconds?: number
  maxFailed?: number
  intervalSeconds?: number
  path?: string                  // for http type
}

/** Load balancer config */
export interface LoadBalancerConfig {
  group: string
  groupKey?: string
}

/** Client plugin config (static_file_server, http_proxy, socks5, unix_domain_socket, http2https, tls2raw) */
export interface ClientPluginConfig {
  type: string
  [key: string]: any             // plugin-specific params (plugin_localPath, plugin_httpUser, etc.)
}

/** NAT traversal config */
export interface NatTraversalConfig {
  disableAssistedAddrs?: boolean
}

/** A single proxy entry in frpc config */
export interface ProxyConfig {
  // Base
  name: string
  type: ProxyType
  localIP?: string               // default 127.0.0.1
  localPort?: number
  enabled?: boolean              // default true; false = disabled in TOML
  // Backend plugin
  plugin?: ClientPluginConfig
  // Transport
  transport?: ProxyTransport
  // Load balancer
  loadBalancer?: LoadBalancerConfig
  // Health check
  healthCheck?: HealthCheckConfig
  // Metadata
  metadatas?: Record<string, string>
  annotations?: Record<string, string>
  // TCP/UDP
  remotePort?: number
  // HTTP/HTTPS/TCPMUX
  customDomains?: string[]
  subdomain?: string
  // HTTP only
  locations?: string[]
  httpUser?: string
  httpPassword?: string
  hostHeaderRewrite?: string     // NOTE: it's a string in frp, not boolean
  requestHeaders?: { set?: Record<string, string> }
  responseHeaders?: { set?: Record<string, string> }
  routeByHTTPUser?: string
  // TCPMUX only
  multiplexer?: string           // "httpconnect"
  // STCP/XTCP/SUDP
  secretKey?: string
  allowUsers?: string[]          // ["*"] = allow all
  // XTCP only
  natTraversal?: NatTraversalConfig
  // UI-only flag (maps to enabled=false in TOML, not deletion)
  disabled?: boolean
}

/** Visitor entry in frpc config */
export interface VisitorConfig {
  name: string
  type: 'stcp' | 'xtcp' | 'sudp'
  enabled?: boolean
  secretKey?: string
  serverUser?: string
  serverName: string
  bindAddr?: string              // default 127.0.0.1
  bindPort: number
  transport?: {
    useEncryption?: boolean
    useCompression?: boolean
  }
  // XTCP visitor only
  protocol?: 'quic' | 'kcp'
  keepTunnelOpen?: boolean
  maxRetriesAnHour?: number
  minRetryInterval?: number
  fallbackTo?: string
  fallbackTimeoutMs?: number
  natTraversal?: NatTraversalConfig
}

/** Auth config */
export interface AuthConfig {
  method?: 'token' | 'oidc'
  additionalScopes?: string[]
  token?: string
  oidc?: {
    clientID?: string
    clientSecret?: string
    audience?: string
    scope?: string
    tokenEndpointURL?: string
    additionalEndpointParams?: Record<string, string>
    trustedCaFile?: string
    insecureSkipVerify?: boolean
  }
}

/** TLS config for transport */
export interface TLSClientConfig {
  enable?: boolean
  disableCustomTLSFirstByte?: boolean
  // Embedded TLSConfig
  certFile?: string
  keyFile?: string
  trustedCaFile?: string
  useSystemCa?: boolean
  serverName?: string
}

/** QUIC options */
export interface QUICOptions {
  keepalivePeriod?: number       // default 10
  maxIdleTimeout?: number        // default 30
  maxIncomingStreams?: number    // default 100000
}

/** Transport settings (ClientTransportConfig) */
export interface TransportConfig {
  protocol?: 'tcp' | 'kcp' | 'quic' | 'websocket' | 'wss'
  wireProtocol?: 'v1' | 'v2'
  dialServerTimeout?: number     // seconds, default 10
  dialServerKeepalive?: number
  connectServerLocalIP?: string
  proxyURL?: string
  poolCount?: number
  tcpMux?: boolean               // default true
  tcpMuxKeepaliveInterval?: number
  quic?: QUICOptions
  heartbeatInterval?: number     // default 30
  heartbeatTimeout?: number      // default 90
  tls?: TLSClientConfig
}

/** Log settings */
export interface LogConfig {
  level?: 'trace' | 'debug' | 'info' | 'warn' | 'error'
  to?: string                    // file path, or "console"
  maxDays?: number               // default 3
  disablePrintColor?: boolean
}

/** Web server config (AdminServer) */
export interface WebServerConfig {
  addr?: string                  // default 127.0.0.1
  port: number
  user?: string
  password?: string
  pprofEnable?: boolean
}

/** Metrics server config */
export interface MetricsServerConfig {
  addr?: string
  port?: number
  user?: string
  password?: string
  pprofEnable?: boolean
}

/** Virtual net config (Alpha) */
export interface VirtualNetConfig {
  address: string                // CIDR e.g. "100.86.0.1/24"
}

/** Store config for dynamic proxy management */
export interface StoreConfig {
  path: string
}

/** Complete frpc client configuration (ClientConfig) */
export interface FrpcConfig {
  // Connection
  serverAddr: string
  serverPort: number
  user?: string
  clientID?: string              // v0.67.0+
  natHoleStunServer?: string     // default stun.easyvoip.com:3478
  dnsServer?: string
  loginFailExit?: boolean        // default true
  start?: string[]               // proxy names to enable
  includes?: string[]            // extra config files
  // Sections
  auth?: AuthConfig
  transport: TransportConfig
  log: LogConfig
  webServer?: WebServerConfig
  metricsServer?: MetricsServerConfig
  virtualNet?: VirtualNetConfig
  store?: StoreConfig
  metadatas?: Record<string, string>
  featureGates?: Record<string, boolean>
  udpPacketSize?: number         // default 1500
  // Proxy & visitor arrays
  proxies: ProxyConfig[]
  visitors: VisitorConfig[]
  // UI-only: original token convenience (mapped to auth.token)
  token?: string
}

/** Profile mode */
export type ProfileMode = 'service' | 'normal' | 'stopped'

/** A managed profile (one frpc instance) */
export interface Profile {
  id: string
  name: string
  description?: string
  serviceName: string
  mode: ProfileMode
  configPath: string
  logDir: string
  frpcVersion: string
  autoStart: boolean
  createdAt: string
  updatedAt: string
}

/** Service status */
export type ServiceStatus = 'running' | 'stopped' | 'starting' | 'stopping' | 'not-installed' | 'unknown'

/** Complete status for a profile */
export interface ProfileStatus {
  profileId: string
  mode: ProfileMode
  serviceStatus: ServiceStatus
  processRunning: boolean
  pid?: number
  uptime?: string
  logTail: string[]
  proxyStatus: ProxyStatusItem[]
}

/** Individual proxy connection status parsed from logs */
export interface ProxyStatusItem {
  name: string
  type: ProxyType
  status: 'online' | 'offline' | 'reconnecting' | 'unknown'
  localAddr: string
  remoteAddr?: string
  remotePort?: number
}

/** Meta.json structure */
export interface MetaData {
  version: string
  profiles: Profile[]
  settings: {
    frpcVersion: string
    frpcPath: string
    winswPath: string
    winswVersion: string
    dataDir: string
    minimizeToTray: boolean
    closeToTray: boolean
    frpRepo: string
    winswRepo: string
  }
}

/** Release info from GitHub API */
export interface GitHubRelease {
  tagName: string
  name: string
  publishedAt: string
  body: string
  htmlUrl: string
  assets: GitHubAsset[]
}

/** Asset in a GitHub release */
export interface GitHubAsset {
  name: string
  downloadUrl: string
  size: number
  contentType: string
}

/** Current binary status */
export interface BinaryStatus {
  /** Whether the binary file exists on disk */
  exists: boolean
  /** Current version (parsed from meta or file) */
  version: string | null
  /** File path */
  path: string
  /** File size in bytes */
  fileSize: number | null
}

/** Download progress event */
export interface DownloadProgress {
  /** Which binary is being downloaded: 'frpc' | 'winsw' */
  binary: 'frpc' | 'winsw'
  /** Downloaded bytes */
  downloaded: number
  /** Total bytes (0 if unknown) */
  total: number
  /** Percentage 0-100 (0 if total unknown) */
  percent: number
  /** Current speed in bytes/sec */
  speed: number
  /** Current phase */
  phase: 'downloading' | 'extracting' | 'installing' | 'done' | 'error'
  /** Error message if phase='error' */
  error?: string
}

/** Version check result */
export interface VersionCheckResult {
  current: string | null
  latest: string
  hasUpdate: boolean
  downloadUrl: string
  releaseNotes: string
  htmlUrl: string
}

/** IPC channel names */
export const IPC_CHANNELS = {
  // Config
  CONFIG_LOAD: 'config:load',
  CONFIG_SAVE: 'config:save',
  CONFIG_GET_RAW: 'config:getRaw',
  CONFIG_SET_RAW: 'config:setRaw',
  CONFIG_VALIDATE: 'config:validate',
  // Profile
  PROFILE_LIST: 'profile:list',
  PROFILE_CREATE: 'profile:create',
  PROFILE_DELETE: 'profile:delete',
  PROFILE_UPDATE: 'profile:update',
  PROFILE_GET: 'profile:get',
  // Service
  SERVICE_INSTALL: 'service:install',
  SERVICE_UNINSTALL: 'service:uninstall',
  SERVICE_START: 'service:start',
  SERVICE_STOP: 'service:stop',
  SERVICE_RESTART: 'service:restart',
  SERVICE_STATUS: 'service:status',
  SERVICE_STATUS_ALL: 'service:statusAll',
  // Process (normal mode)
  PROCESS_START: 'process:start',
  PROCESS_STOP: 'process:stop',
  PROCESS_RESTART: 'process:restart',
  PROCESS_IS_RUNNING: 'process:isRunning',
  // Mode switch
  MODE_SWITCH: 'mode:switch',
  // Log
  LOG_TAIL: 'log:tail',
  // App
  APP_GET_DATA_DIR: 'app:getDataDir',
  APP_GET_VERSION: 'app:getVersion',
  APP_CHECK_FRPC: 'app:checkFrpc',
  APP_UPDATE_SETTINGS: 'app:updateSettings',
  // Download & Update
  DL_CHECK_FRPC: 'dl:checkFrpc',
  DL_CHECK_WINSW: 'dl:checkWinsw',
  DL_GET_FRPC_RELEASES: 'dl:getFrpcReleases',
  DL_GET_WINSW_RELEASES: 'dl:getWinswReleases',
  DL_DOWNLOAD_FRPC: 'dl:downloadFrpc',
  DL_DOWNLOAD_WINSW: 'dl:downloadWinsw',
  DL_GET_BINARY_STATUS: 'dl:getBinaryStatus',
  DL_GET_ALL_BINARY_STATUS: 'dl:getAllBinaryStatus',
  DL_CANCEL_DOWNLOAD: 'dl:cancelDownload',
  DL_IMPORT_FRPC: 'dl:importFrpc',
  DL_IMPORT_WINSW: 'dl:importWinsw',
  DL_OPEN_FILE_DIALOG: 'dl:openFileDialog',
  // Window controls (frameless window)
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'window:toggleMaximize',
  WINDOW_CLOSE: 'window:close',
} as const
