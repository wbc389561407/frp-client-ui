# FRP Client UI

Windows 图形化 FRP 客户端管理工具，基于 Electron + Vue 3 构建。

## 功能

- **多配置管理**：创建多个独立的 frpc 配置方案，各自管理代理列表
- **图形化配置**：通过表单编辑 frpc.toml，也支持直接编辑原始 TOML
- **服务模式**：将配置注册为 Windows 服务，开机自启，UI 关闭不影响运行
- **普通模式**：UI 主进程直接管理 frpc，UI 关闭时 frpc 一并退出
- **模式切换**：服务模式 <-> 普通模式一键切换
- **状态监控**：实时显示各配置的运行状态、代理连接状态
- **日志查看**：实时查看 frpc 运行日志，按级别着色
- **系统托盘**：最小化到托盘，后台常驻
- **自动下载**：从 GitHub Releases 下载 frpc.exe 和 WinSW，无需手动放置
- **更新检测**：检查 frp 和 WinSW 的最新版本，一键更新替换
- **版本历史**：浏览历史版本，选择指定版本下载安装

## 技术栈

| 组件 | 技术 |
|------|------|
| UI 框架 | Electron 28 + Vue 3 |
| 状态管理 | Pinia |
| 路由 | Vue Router (hash mode) |
| 配置格式 | TOML (@iarna/toml) |
| 服务管理 | WinSW (Windows Service Wrapper) |
| 打包 | electron-builder (NSIS) |
| 语言 | TypeScript |

## 架构

```
┌─────────────────────────────────────────┐
│         UI 层 (Vue 3 渲染进程)            │
│   概览页 | 代理配置 | 服务端设置 | 日志    │
└──────────────────┬──────────────────────┘
                   │ IPC (preload bridge)
┌──────────────────┴──────────────────────┐
│         核心控制层 (Electron 主进程)       │
│  ProfileManager (编排入口)               │
│  ├─ ConfigManager   (TOML 读写/校验)     │
│  ├─ MetaStore       (meta.json 元数据)    │
│  ├─ ServiceManager  (WinSW 服务管理)      │
│  ├─ ProcessManager  (普通模式进程管理)     │
│  ├─ StatusMonitor   (状态轮询)            │
│  └─ LogTail         (日志读取)            │
└──────────────────┬──────────────────────┘
                   │
┌──────────────────┴──────────────────────┐
│              frpc.exe + WinSW             │
│  服务模式: WinSW 包装 frpc 为 Windows 服务 │
│  普通模式: 主进程直接 spawn frpc.exe       │
└─────────────────────────────────────────┘
```

## 目录结构

```
frp-client-ui/
├── package.json
├── electron-builder.yml          # 打包配置
├── tsconfig.json                 # 渲染进程 TS 配置
├── tsconfig.main.json            # 主进程 TS 配置
├── vite.config.ts                # Vite 构建配置
├── src/
│   ├── main/                     # Electron 主进程
│   │   ├── index.ts              # 入口，窗口/托盘创建
│   │   ├── preload.ts            # 预加载脚本 (IPC bridge)
│   │   ├── core/
│   │   │   ├── Paths.ts          # 路径管理
│   │   │   ├── ConfigManager.ts  # TOML 配置读写
│   │   │   ├── MetaStore.ts      # 元数据管理
│   │   │   ├── ServiceManager.ts # WinSW 服务管理
│   │   │   ├── ProcessManager.ts # 进程管理
│   │   │   ├── StatusMonitor.ts  # 状态监控
│   │   │   ├── LogTail.ts        # 日志读取
│   │   │   └── ProfileManager.ts # 高级编排
│   │   └── ipc/
│   │       └── index.ts          # IPC handler 注册
│   ├── renderer/                 # Vue 3 前端
│   │   ├── App.vue               # 主布局 + 侧边栏
│   │   ├── main.ts               # Vue 应用入口
│   │   ├── style.css             # 全局样式
│   │   ├── stores/
│   │   │   └── app.ts            # Pinia 状态管理
│   │   └── views/
│   │       ├── Overview.vue      # 概览页 (多配置列表)
│   │       ├── ProxyConfig.vue   # 代理配置页
│   │       ├── ServerConfig.vue  # 服务端设置页
│   │       ├── Logs.vue          # 日志查看页
│   │       ├── Downloads.vue     # 下载管理页 (frpc/WinSW 下载更新)
│   │       └── Settings.vue      # 设置页
│   └── shared/
│       ├── types.ts              # 共享类型定义 + IPC 通道
│       └── utils.ts              # 共享工具函数
├── resources/                    # 可选 (也可通过 UI 下载)
│   ├── frpc.exe                  # 可从 UI 下载管理页自动下载
│   ├── winsw-template.exe        # 可从 UI 下载管理页自动下载
│   └── icon.ico                  # 应用图标
└── build/
    └── icon.ico                  # 打包用图标
```

## 准备工作

### 1. 安装依赖

```bash
npm install
```

### 2. 应用图标

准备一个 `icon.ico` 文件，放到 `build/` 目录。打包时需要。

### 3. frpc.exe 和 WinSW（可选）

**方式一（推荐）：通过 UI 自动下载**

首次运行应用后，进入侧边栏"下载管理"页面，点击"检查更新"即可从 GitHub 自动下载最新版本的 frpc.exe 和 WinSW。

**方式二：手动放置**

如果需要手动放置：
- 从 [frp releases](https://github.com/fatedier/frp/releases) 下载 `frp_*_windows_amd64.zip`，解压取出 `frpc.exe` 放到 `resources/`
- 从 [WinSW releases](https://github.com/winsw/winsw/releases) 下载 `WinSW-x64.exe`，重命名为 `winsw-template.exe` 放到 `resources/`

## 开发运行

```bash
# 开发模式 (同时启动 vite dev server 和 electron)
npm run dev

# 仅构建
npm run build

# 打包为 Windows 安装包
npm run pack:win
```

## 运行时数据目录

安装后，数据存储在以下位置：

```
C:\ProgramData\FrpClient\
├── config\
│   └── <profileId>.toml          # 各配置方案的 frpc 配置
├── logs\
│   └── <profileId>\
│       └── frpc.log              # 运行日志
├── bin\
│   ├── FrpClient_<id>.exe        # WinSW 副本
│   └── FrpClient_<id>.xml        # WinSW 服务配置
└── meta.json                     # 所有配置方案元数据
```

## 使用流程

1. **新建配置**：点击侧边栏"新建配置"，输入名称
2. **编辑代理**：进入配置详情，添加/编辑代理（TCP/HTTP/STCP 等）
3. **保存配置**：点击保存，写入 TOML 文件
4. **选择模式**：
   - **注册为服务**：需 UAC 提权，注册后开机自启，UI 关闭不影响
   - **普通启动**：UI 直接启动 frpc，关闭 UI 则 frpc 退出
5. **状态监控**：概览页实时显示各配置的运行状态
6. **修改重启**：编辑配置保存后，点击"重启"使新配置生效

## 模式说明

| 特性 | 服务模式 | 普通模式 |
|------|---------|---------|
| 开机自启 | 是 | 否 |
| UI 关闭后运行 | 是 | 否 |
| 需要管理员权限 | 注册/卸载时需要 | 不需要 |
| 日志位置 | WinSW 管理 (logs 目录) | 主进程管道写入 |

## 许可证

MIT
