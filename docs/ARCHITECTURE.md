# mypost v2.0 架构设计文档

> **适用版本**：v2.0.0+  
> **技术栈**：Electron + React 19 + TypeScript + Vite + Tailwind CSS v4 + CodeMirror 6 + Vitest

---

## 1. 总体分层架构

`mypost` 采用标准 Electron 多进程安全隔离架构，各层职责边界清晰，所有核心领域逻辑下沉至无 UI 依赖的 `src/common/`，并通过受控的 Preload ContextBridge 暴露能力给渲染进程。

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                       Renderer Process (React 19)                        │
│  TitleBar (44px) │ ActivityBar (48px) │ Sidebar (258px) │ Workbench      │
│  TabManager │ ApiWorkbench / SseWorkbench / WebSocketWorkbench           │
│  ShareManagementPage │ EnvModal │ ImportModal │ CurlImportModal │ Settings│
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ window.mypostAPI (contextBridge)
┌───────────────────────────────────▼─────────────────────────────────────┐
│                        Preload (src/preload/index.ts)                   │
│  Window Controls · FileDB IPC · Network/SSE IPC · Dialog/Shell · Share   │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ ipcRenderer.invoke / ipcMain.handle
┌───────────────────────────────────▼─────────────────────────────────────┐
│                        Main Process (src/main/)                         │
│  index.ts (Window/Tray/Menu/IPC) · fileDB.ts (JSON 原子持久化)            │
│  network.ts (HTTP/1.1 + HTTP/2) · scriptRunner.ts (沙箱脚本)             │
│  docParser.ts (Swagger/OpenAPI $ref 解包) · docShareServer.ts (局域网分享)│
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼─────────────────────────────────────┐
│                    Shared Common Layer (src/common/)                    │
│  types.ts · paramUtils.ts · urlUtils.ts · headerConstants.ts            │
│  importers.ts · codeGenerator.ts · docGenerator.ts · treeUtils.ts       │
│  responseFormatter.ts · responseUtils.ts · visualBodyUtils.ts           │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. 进程与目录职责

### 2.1 主进程 (`src/main/`)
| 模块 | 职责说明 |
| :--- | :--- |
| `index.ts` | 应用生命周期、无边框窗口（`frame: false` / macOS `hiddenInset`、`minWidth: 980`、`minHeight: 640`）、系统托盘（最小化驻留）、精简应用菜单、SSE 流式生命周期管理（`sse:start` / `sse:stop`）以及全部 IPC 通道注册。 |
| `fileDB.ts` | 纯本地明文 JSON 文件存储引擎，通过临时文件 + `renameSync`（含 Windows `EPERM`/`EBUSY` 回退）实现原子写入；管理项目注册表、目录树、接口详情、环境配置与全局参数，并对嵌套结构与历史字段进行向后兼容归一化。 |
| `network.ts` | 统一网络执行引擎（`NetworkEngine`）。负责变量插值、前置/后置脚本执行、Header/Query/Path/Cookie/Auth/Body 组装，以及按 `api.protocol` 路由至 HTTP/1.1（Axios + `http.Agent`/`https.Agent`）或 HTTP/2（`node:http2` ALPN `h2` / `h2c`），支持 `AbortController` 请求取消与完整 `actualRequest` 抓包还原。 |
| `scriptRunner.ts` | 基于 Node `vm` 沙箱的前置（Pre-request）与后置（Tests）脚本运行器，支持环境变量读写、响应状态/字段断言与控制台日志收集。 |
| `docParser.ts` | 基于 `@apidevtools/swagger-parser` 解析并解包 Swagger 2.0 / OpenAPI 3.0 / 3.1 文档（支持 JSON 与 YAML）。 |
| `docShareServer.ts` | 内置轻量 HTTP 局域网文档分享服务（`DocShareServer`），支持项目/目录/单接口/自定义勾选范围、访问密码校验、有效期控制与局域网 IP 探测。 |

### 2.2 预加载桥接 (`src/preload/index.ts`)
通过 `contextBridge.exposeInMainWorld('mypostAPI', apiBridge)` 暴露受控 API，渲染进程不开启 `nodeIntegration`，确保本地文件读写、网络请求与系统对话框全部经由 IPC 安全边界执行：
- 窗口与托盘控制：`minimize`、`maximize`、`close`、`isMaximized`、`onMaximizedChange`、`quitApp`、`getCloseToTray`、`setCloseToTray`
- 文件数据库：`listProjects`、`createProject`、`updateProject`、`deleteProject`、`getProjectTree`、`saveProjectTree`、`getApiDetail`、`saveApiDetail`、`deleteApi`、`clearProjectApis`、`batchImportApis`、`moveApi`、`saveResponseExample`、`getEnvs`、`saveEnv`、`deleteEnv`、`getGlobalParams`、`saveGlobalParams`
- 网络与文档：`sendRequest`、`cancelRequest`、`fetchDocUrl`、`parseApiDoc`、`startSseStream`、`stopSseStream`、`onSseConnected` / `onSseChunk` / `onSseEnd` / `onSseError`
- 对话框与系统：`openFile`、`readDocFile`、`selectDirectory`、`saveFile`、`openPath`、`openExternal`
- 局域网分享：`createDocShare`、`listDocShares`、`deleteDocShare`、`clearAllDocShares`、`getShareServerInfo`

### 2.3 共享领域层 (`src/common/`)
| 模块 | 职责说明 |
| :--- | :--- |
| `types.ts` | 全局统一类型定义（`ApiDetail`、`ApiTreeNode`、`ProjectInfo`、`EnvironmentInfo`、`GlobalParams`、`HttpResponseResult`、`DocShareRecord` 等）。 |
| `paramUtils.ts` | 公共参数继承计算（全局参数 + 多级目录公共参数 + Auth 自动注入 + 系统 Header）、同名覆盖检测、参数格式化与变量解析。 |
| `urlUtils.ts` | URL 规范化、环境 `pre_url` 拼接、`Query` / `Path` 参数与 URL 双向同步解析。 |
| `headerConstants.ts` | 常用 HTTP Header 键名与值自动提示字典、HTTP/2 禁用逐跳头定义与 WebSocket 握手保留头校验。 |
| `importers.ts` | cURL 命令解析、Postman Collection v2/v2.1 导入、OpenAPI/Swagger 转换（含 `basePath`/`host` 策略）。 |
| `codeGenerator.ts` | 多语言客户端代码生成（cURL 含 `--http2`、Fetch、Axios、Python 等）及变量插值处理。 |
| `docGenerator.ts` | 将目录与接口结构转换为标准 Markdown 接口文档。 |
| `responseFormatter.ts` & `responseUtils.ts` | 响应体美化/格式化、编码识别（UTF-8 / JSON / XML / HTML）及 SSE 流式消息聚合处理。 |
| `treeUtils.ts` & `visualBodyUtils.ts` | 目录树节点检索/排序/拖拽重组、可视化嵌套 JSON/XML 字段树双向转换。 |

### 2.4 渲染进程 (`src/renderer/src/`)
- **全局壳层**：`App.tsx` 统一管理项目状态、多标签页（`TabManager.tsx`）、脏数据保护、全局快捷键与模块切换；`TitleBar.tsx` 实现 44px 自定义无边框窗口顶栏；`ActivityBar.tsx` 提供 `APIs` / `文档` / `设置` 三元收敛入口；`Sidebar.tsx` 提供关键字/URL 搜索、快捷新建/导入网格面板与可拖拽目录树。
- **三大协议工作台**：
  - `ApiWorkbench.tsx`：HTTP/1.1 & HTTP/2 调试工作台（含 URL 协议切换、拆分发送/保存按钮、`RequestEditor.tsx`、`ResponseViewer.tsx`、`CodeDrawer.tsx`）。
  - `SseWorkbench.tsx`：SSE 流式长连接工作台（支持 GET/POST、事件流与消息聚合双视图、环形缓冲区流控）。
  - `WebSocketWorkbench.tsx`：WebSocket 全双工工作台（握手配置、子协议、心跳保活、JSON/Text 发送器与连续帧 `#seq` 消息流）。
- **配置与管理界面**：
  - `FolderWorkbench.tsx`：目录元信息与目录级公共参数/Auth 配置。
  - `EnvModal.tsx`：双栏统一配置中心（Cookie 管理器、全局参数、全局变量、环境与多服务前置 URL）。
  - `ImportModal.tsx` & `CurlImportModal.tsx`：支持 Swagger 文件、Swagger URL、cURL 与 Postman 多源导入及预览。
  - `ShareManagementPage.tsx` & `ShareModal.tsx` & `DocPreview.tsx`：局域网分享管理、Markdown 文档预览与导出。
  - `SettingsModal.tsx` & `ProjectModal.tsx`：主题与字体缩放、请求超时与重定向、SSL 校验、托盘设置、版本更新检查及项目 CRUD。
  - `JsonCodeEditor.tsx` & `KeyValueTable.tsx` & `VariableInput.tsx`：基于 CodeMirror 6 的代码编辑器（行号、折叠、搜索替换）与统一参数编辑表格。

---

## 3. 本地磁盘存储模型 (`FileDB`)

所有业务数据以人类可读的明文 JSON 存储，不依赖任何私有数据库或云端账号体系：

```text
<userData>/
├── offline-projects.json              # 已管理本地项目注册表（支持指向任意自定义路径）
└── offline-data/
    └── <project_id>/                  # 默认项目存储目录
        ├── project.json               # 项目名称、简介、创建与更新时间
        ├── global_params.json         # 全局 Header/Query/Body/Vars/Auth/Cookie/脚本/CookieManager
        ├── envs/
        │   ├── index.json             # 环境索引列表
        │   └── <env_id>.json          # 单环境配置（含多服务列表 services 与变量 list）
        └── apis/
            ├── index.json             # 目录树索引（folder 与 api 节点层级、排序）
            └── <target_id>.json       # 单个接口或目录的完整明文配置
```

---

## 4. 主题与设计系统

- 样式系统基于 Tailwind CSS v4 与 CSS 变量语义化 Token（定义于 `src/renderer/src/index.css` 与 `src/renderer/src/utils/themePresets.ts`）。
- 默认浅色预设为 **暖米白棕金 (`warm-ivory`)**，配套深色预设为 **黑曜暖金 (`warm-dark`)**，另内置 5 套拓展主题预设，并通过 `themeManager.ts` 支持 `90% ~ 120%` 全局界面字体缩放持久化。

---

## 5. 构建、测试与多平台发布

- **自动化测试**：`npm test`（基于 Vitest，覆盖网络引擎、HTTP/2、FileDB、参数继承、导入器、代码生成、文档分享、打包钩子与组件渲染诊断）。
- **构建产物**：`npm run build`（`tsc && vite build` 生成前端 `dist/` 与主进程/预加载 `dist-electron/`）。
- **多平台打包**：基于 `electron-builder` 与 `scripts/afterPack.cjs`（裁剪非必要语言包减小体积），通过 `.github/workflows/release.yml` 在推送 `v*` 标签时自动构建并发布 Windows（NSIS + Portable，x64/arm64）、macOS（DMG + ZIP，arm64）与 Linux（AppImage + DEB）安装包。
