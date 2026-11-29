<p align="center">
  <a href="https://github.com/Tiane-ira/my-post">
    <img src="public/icon.png" width="108" height="108" alt="mypost logo">
  </a>
</p>

<h1 align="center">mypost</h1>

<p align="center">
  <strong>专为开发者打造的纯本地、高颜值、轻量级 API 研发与调试工作台</strong><br>
  <em>Postman / Apifox 的纯本地离线替代方案 · 零登录 · 零外网 · 零数据上报 · 100% 本地明文存储</em>
</p>

<p align="center">
  <a href="README.md">简体中文</a> | <a href="README_EN.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/Tiane-ira/my-post/releases"><img src="https://img.shields.io/github/v/release/Tiane-ira/my-post?color=FA8C16&style=flat-square" alt="GitHub release"></a>
  <a href="https://github.com/Tiane-ira/my-post/blob/main/LICENSE"><img src="https://img.shields.io/github/license/Tiane-ira/my-post?style=flat-square&color=blue" alt="License"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blue?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Privacy-100%25%20Local-success?style=flat-square" alt="Privacy">
  <img src="https://img.shields.io/badge/Zero-Telemetry-brightgreen?style=flat-square" alt="Zero Telemetry">
  <a href="https://github.com/Tiane-ira/my-post/stargazers"><img src="https://img.shields.io/github/stars/Tiane-ira/my-post?style=flat-square&color=FA8C16" alt="Stars"></a>
  <a href="https://github.com/Tiane-ira/my-post/network/members"><img src="https://img.shields.io/github/forks/Tiane-ira/my-post?style=flat-square" alt="Forks"></a>
  <a href="https://github.com/Tiane-ira/my-post/issues"><img src="https://img.shields.io/github/issues/Tiane-ira/my-post?style=flat-square" alt="Issues"></a>
</p>

---

## 💡 为什么选择 mypost？

现有的 API 调试工具普遍转向**强制云端同步、强制登录账号、团队订阅收费**的重型商业化模式：
- ❌ **强制联网登录**：无网、弱网或涉密机房环境下根本无法打开或正常使用；
- ❌ **敏感数据风险**：内部私有接口地址、生产环境 Token、Authorization 与 Cookie 被悄然同步到云端数据库，存在合规与泄漏隐患；
- ❌ **软件庞大臃肿**：频繁弹窗推广商业团队版，启动缓慢，消耗大量内存；
- ❌ **私有格式锁定**：历史接口导出困难，难以无缝接入个人 Git 进行版本化管理。

> **mypost 的初心与承诺：**  
> 一款**彻底属于个人、完全运行在本地磁盘**的高性能 API 调试工作台。  
> **打开即用、无需登录、永不上传数据**，项目与接口数据全量以**标准人类可读的明文 JSON 文件**存储。

---

## ⚡ 核心优势与竞品对比

| 核心维度 | 🚀 **mypost** | **Postman** | **Apifox** | **Bruno** |
| :--- | :---: | :---: | :---: | :---: |
| **注册登录要求** | 🟢 **无需登录，开箱即用** | 🔴 强制云端登录 | 🔴 强制账号登录 | 🟢 无需登录 |
| **数据存储形态** | 📂 **标准明文 JSON 文件** | ☁️ 闭源云端数据库 | ☁️ 闭源云端数据库 | 📝 自定义 Bru 格式 |
| **Git 协作与版本回溯** | 🟢 **原生兼容（文件夹即项目）** | 🟡 仅付费团队版支持 | 🟡 需云端团队协作 | 🟢 Git 友好 |
| **隐私与离线断网** | 🔒 **100% 离线，零数据上报** | 🔴 频繁遥测与云同步 | 🔴 强制联网同步 | 🔒 离线可用 |
| **HTTP / HTTPS 深度调试** | 🟢 **HTTP/1.1 + HTTP/2 + 实际抓包** | 🟢 支持 | 🟢 支持 | 🟢 支持 |
| **SSE 流式长连接 (AI大模型)** | 🟢 **卡片/聚合双视图 + 环形防卡死** | 🟡 基础支持 | 🟡 基础支持 | 🟡 基础支持 |
| **WebSocket 全双工工作台** | 🟢 **拖拽分屏 + 自动心跳 + 连续帧序号** | 🟡 简易调试窗口 | 🟡 基础支持 | 🟡 需插件/支持弱 |
| **OpenAPI / Swagger 导入** | 🟢 **本地+在线URL全解析（含 $ref 解包）** | 🟢 支持 | 🟢 支持 | 🟡 部分支持 |
| **局域网文档分享与导出** | 🟢 **内置局域网分享服务 + Markdown** | 🔴 仅云端分享 | 🔴 仅云端分享 | 🟡 仅静态导出 |
| **国产系统与 Linux 深度适配** | 🟢 **银河麒麟/统信/Ubuntu 零黑屏** | 🔴 依赖库常冲突报错 | 🟡 闭源打包 | 🟡 通用 Linux |
| **费用模式** | 🆓 **100% 开源免费 (MIT)** | 💰 昂贵席位订阅 | 💰 商业化团队版 | 🟡 双轨制（部分高级功能收费） |

---

## 📥 立即下载与使用 (Downloads)

所有预编译发行版本均通过 GitHub Actions 自动化编译打包，安全可靠：

👉 **[前往 Releases 页面获取最新版下载](https://github.com/Tiane-ira/my-post/releases/latest)**

| 操作系统 | 推荐安装包 | 说明 |
| :--- | :--- | :--- |
| **Windows** | `mypost-Setup-x.x.x-win-x64.exe`<br>`mypost-x.x.x-win-x64-portable.exe` | 推荐标准安装包；另提供免安装即点即用绿色便携版 |
| **macOS** | `mypost-x.x.x-mac-arm64.dmg`<br>`mypost-x.x.x-mac-arm64.zip` | 深度适配 Apple Silicon (M1/M2/M3/M4 系列芯片) |
| **Linux** | `mypost-x.x.x-linux-x64.AppImage`<br>`mypost_x.x.x_amd64.deb` | 免黑屏机制，深度兼容 Ubuntu、Debian 以及**国产操作系统（银河麒麟 Kylin V10、统信 UOS）** |

---

## 🌟 核心功能一览

### 1. 📂 纯本地透明 JSON 数据管理
- **透明的目录结构**：项目数据全量以标准 JSON 保存在本地磁盘，绝不使用任何私有加密数据库：
  ```
  <userData>/offline-projects.json         # 本地项目注册表（支持挂载任意自定义路径）
  <userData>/offline-data/<project_id>/    # 默认项目存储目录
  ├── project.json                         # 项目元数据与基本信息
  ├── global_params.json                   # 全局参数、全局变量与 Cookie 管理器
  ├── envs/                                # 环境变量组（支持多服务前置 URL）
  │   ├── index.json
  │   └── <env_id>.json
  └── apis/                                # 目录树索引与接口明文独立文件
      ├── index.json
      └── <target_id>.json                 # 完整请求参数、协议版本、Headers、Body、Auth 与脚本
  ```
- **Git 极度友好**：可将项目目录直接指定到你的代码仓库中并纳入 Git 版本管理，团队成员通过 Git pull/push 即可共享接口定义，无需云端协作套件。
- **多项目生命周期管理**：支持多个独立本地项目无缝切换、项目名称与描述随时编辑，支持安全解绑或彻底物理删除本地项目文件夹。
- **极简备份与迁移**：随拷随走，换电脑只需拷贝文件夹即可完全无损恢复。

### 2. 🚀 HTTP/1.1 & HTTP/2 接口深度调试
- **原生双协议支持**：URL 栏支持按接口切换 **`http/1.1`** 与 **`http/2`**（HTTPS ALPN `h2` 协商与 `h2c` 明文连接），并自动识别标注 HTTP/2 禁用的逐跳请求头。
- **常用与扩展方法**：完整覆盖 GET、POST、PUT、DELETE、PATCH、OPTIONS、HEAD 等，支持请求发送中主动取消。
- **7 种请求体载荷模式**：
  - `none`、`form-data`（支持文件上传与行级 Content-Type）、`x-www-form-urlencoded`
  - `json` / `raw`（集成 CodeMirror 6 编辑器，支持行号、折叠、语法高亮、查找替换与结构化字段编辑器）、`binary`（二进制流文件）、`msgpack`（MessagePack 二进制编码）
- **公共参数继承与展示列**：支持项目全局参数、目录公共参数与系统 Header 分组折叠与覆盖提示，支持参数类型/必填标注、批量编辑及自定义展示列。
- **主流鉴权原生覆盖**：继承父级、Bearer Token、Basic Auth、API Key（自由注入 Header 或 Query）。
- **脚本与自动化测试**：内置安全沙箱，支持前置预处理脚本（Pre-request Script）与后置测试断言（Tests），快速提取 Token、动态赋值或断言响应字段。
- **底层“实际请求”报文查看**：清晰还原经过变量计算、重定向与网络引擎补齐后**真正发往服务器的底层报文**，接口排障快人一步。

### 3. 🌊 SSE (Server-Sent Events) 流式推送调试
*专为 ChatGPT、Claude、DeepSeek 等大语言模型（LLM）流式接口调优打造*
- **卡片 / 原始报文双视图**：
  - **美化卡片视图**：实时解析 JSON 数据包、事件类型（`event`）高亮与筛选、折叠展开；
  - **标准报文视图**：逐行呈现网络原始 `event:` / `data:` / `id:` 帧。
- **环形缓冲区流控防卡死**：针对高频推送数据流内置 FIFO 淘汰机制与微批次帧率调度，即便持续接收上万条事件推送，界面依然丝滑不卡顿。
- **后台持续监听**：切换工作标签页不会中断已建立的流式会话，只有显式关闭标签页才会断开连接。

### 4. 🔌 WebSocket 全双工通信工作台
- **广泛协议兼容**：支持 `ws://` 与 `wss://` 加密协议，支持自定义 Headers 与子协议（`Sec-WebSocket-Protocol`）。
- **拖拽式自适应分屏**：握手配置区与消息互动区支持上下自由拖拽分割高度，双击重置比例，完美匹配各类宽窄屏幕。
- **自动化心跳保活 (Heartbeat Ping)**：支持自定义心跳包内容与发送周期，配置持久化记忆。
- **双向数据流监控与搜索**：收发消息采用不同色彩标识，支持按方向筛选、实时关键词高亮搜索与快速格式化。
- **微批次合并与连续序号**：配备连续帧序号（`#seq`）跟踪机制，即使早期历史被修剪，累计统计依然精准无误。

### 5. 🧩 智能变量占位符系统 (`{{variable}}`)
- **全域可用**：在 URL 地址、Headers、Query 参数、Auth 鉴权、Body 以及长连接地址中随处调用。
- **智能联想气泡**：输入 `{{` 即可触发动态补全浮层，支持键盘上下切换选中。
- **悬停即时预览**：鼠标悬停在变量胶囊上方，即时显示当前求值结果及其来源（环境变量组 / 全局变量）。
- **多层嵌套解析**：支持变量之间层级引用计算（如 `{{baseUrl}}` 引用 `{{domain}}:{{port}}`）。

### 6. 🔄 强大的导入、导出、代码生成与局域网文档分享
- **多源无损导入**：
  - 支持通过独立 **cURL 导入弹窗** 或项目导入页直接粘贴 **cURL** 命令（自动同步 URL、Method、Headers、Cookie、Body 与 Auth）；
  - 支持导入 **Postman Collection v2/v2.1** 集合；
  - 支持从本地文件或 **在线 Swagger URL** 拉取导入 **Swagger 2.0** 与 **OpenAPI 3.0/3.1**（JSON / YAML，内置 `$ref` 自动解包、路径 `basePath`/`host` 开关与冲突覆盖策略）。
- **多语言代码生成**：内置代码抽屉（`</>`），一键生成包含变量插值与 `--http2` 标识的 cURL、Fetch、Axios、Python 等请求代码。
- **文档预览与局域网分享服务**：
  - 支持将接口、目录或整个项目预览并导出为标准 **Markdown** 技术文档；
  - 内置本地 **局域网文档分享服务（DocShareServer）**，支持按项目、目录、接口或自定义多选生成局域网访问链接，可配置访问密码与有效期。

### 7. 🎨 精致双主题与无边框沉浸工作台
- **自定义无边框顶栏**：集成新建/导入项目、项目切换、打开本地目录、磁盘刷新、浅色/深色主题切换与跨平台窗口控制。
- **多套护眼主题与字体缩放**：内置暖米白棕金（`warm-ivory`，默认）、黑曜暖金（`warm-dark`）等 7 套预设主题，支持 `90% ~ 120%` 界面字体缩放。

---

## ⌨️ 常用快捷键

| 快捷键 | 功能说明 |
| :--- | :--- |
| **`Ctrl + S`** (Mac: `⌘ + S`) | 快速保存当前接口 / 目录配置（直接持久化至磁盘 JSON） |
| **`Ctrl + Shift + S`** (Mac: `⌘ + Shift + S`) | 保存全部未保存标签页 |
| **`Ctrl + T`** (Mac: `⌘ + T`) | 新建接口标签页 |
| **`Ctrl + W`** (Mac: `⌘ + W`) | 关闭当前标签页（自动优雅断开关联的 SSE/WS 连接） |
| **`Ctrl + D`** (Mac: `⌘ + D`) | 克隆当前接口 |
| **`Ctrl + B`** (Mac: `⌘ + B`) | 折叠 / 展开左侧接口目录栏 |
| **`Ctrl + F` / `Ctrl + H`** (Mac: `⌘ + F` / `⌘ + H`) | 代码编辑器内查找 / 替换 |
| **`Ctrl + ,`** (Mac: `⌘ + ,`) | 打开系统设置弹窗 |

---

## 🐧 Linux 与国产操作系统特别优化

针对国产环境（政企内网、信创机房），mypost 进行了系统级兼容打磨：
- **消除黑屏与渲染崩溃**：深度遵循现代桌面应用标准实践，默认采用稳定的 CPU 软件渲染（Skia 引擎），彻底规避在虚拟机（VMware/VirtualBox）、Wayland 桌面、NVIDIA 闭源驱动以及**银河麒麟 Kylin V10**、**统信 UOS** 下因 GPU 驱动兼容缺陷造成的启动白屏、黑屏或渲染卡死。
  *(如需强制开启 GPU 硬件加速，启动时添加参数 `./mypost.AppImage --enable-gpu` 即可)*
- **AppImage 极简运行**：
  ```bash
  chmod +x mypost-*.AppImage
  ./mypost-*.AppImage
  ```
- **DEB 安装**：
  ```bash
  sudo dpkg -i mypost_*_amd64.deb || sudo apt-get install -f
  ```

---

## 🔒 隐私与安全性保障承诺

- **100% 离线可用**：在完全拔掉网线或断开 Wi-Fi 的环境下，所有核心功能无缝正常运作；
- **零数据上报与遥测**：源码中**无任何** Google Analytics、友盟、Sentry 或自定义遥测打点；
- **私钥与凭证绝对安全**：所有的 Authorization 密码、API Key、Bearer Token、Cookie 均严格留在你的本机硬盘中，永远不会被第三方或外部服务捕获。

---

## 🛠️ 本地参与开发与构建

欢迎任何有兴趣的开发者共同参与完善 mypost！

### 环境要求
- Node.js >= 24.0.0
- npm >= 9.0.0

### 开发步骤
```bash
# 1. 克隆代码仓库
git clone https://github.com/Tiane-ira/my-post.git
cd my-post

# 2. 安装依赖项
npm install

# 3. 启动本地开发客户端
npm run dev

# 4. 运行自动化单元测试
npm test
```

### 多平台打包构建
```bash
# 构建 Windows 安装包与便携版
npm run package:win

# 构建 macOS DMG 镜像
npm run package:mac

# 构建 Linux AppImage 与 DEB 安装包
npm run package:linux
```
构建成功后产物将生成在 `release/` 目录。

---

## ❓ 常见问题 (FAQ)

<details>
<summary><b>Q1: 为什么 mypost 不做云端同步和网页版？</b></summary>
很多优秀的独立开发者和企业工程师最反感的就是调试内部接口时数据被传到第三方云端。市面上已有太多依赖云端的收费工具，mypost 的立项宗旨就是做一个极致纯净、无任何商业干扰、全量数据归属本地磁盘的极客工具。你可以通过 Git、坚果云、Syncthing 或个人网盘轻松实现无感同步，且数据安全 100% 掌控在自己手中。
</details>

<details>
<summary><b>Q2: 相比 Bruno，mypost 有什么不同与特色？</b></summary>
Bruno 采用自创的 <code>.bru</code> 专有 DSL 语法文件，而 mypost 采用<b>国际标准的明文 JSON 结构</b>，更适合直接被脚本、CI 工具消费。同时，mypost 在 <b>SSE (流式推送)</b> 与 <b>WebSocket (全双工调试)</b> 体验上做了大量的针对性打磨（例如 AI 大模型流式卡片、心跳保活、拖拽式交互与防卡死环形流控），界面交互更现代直观。
</details>

<details>
<summary><b>Q3: 如何与团队成员共享或移交接口数据？</b></summary>
两种简易方式：
1. 直接在 mypost 中右键导出为 Markdown 文档或分享包；
2. 直接将项目的本地存储文件夹推送到 Git 私有仓库，团队成员拉取后通过“导入”或直接打开项目文件夹即可无缝同步。
</details>

---

## 🗺️ 发展路线图 (Roadmap)

- [x] HTTP/1.1 & HTTP/2 全方法与多样化 Body 配置（含 MessagePack）
- [x] SSE 流式长连接调试（双视图 + 环形流控）
- [x] WebSocket 全双工长连接（心跳保活 + 连续帧序号）
- [x] OpenAPI / Swagger (文件及 URL) / Postman / cURL 导入与 Markdown / 局域网文档分享
- [x] 多语言代码生成（cURL / Fetch / Axios / Python 等）
- [x] 动态变量系统与 `{{variable}}` 联想
- [x] Linux 国产系统（麒麟/统信）适配与免黑屏
- [ ] gRPC / Protobuf 协议支持
- [ ] 批量请求与定时运行器 (Runner)
- [ ] 本地轻量 Mock Server 服务

---

## 🤝 参与贡献与社区支持

欢迎提交 Issue 报告缺陷、提出新想法，或者直接发起 Pull Request！

如果你喜欢 **mypost**，请给本项目点亮一颗 ⭐️ **Star**，这是对我们最大的鼓励与支持！

<p align="center">
  <a href="https://star-history.com/#Tiane-ira/my-post&Date">
    <img src="https://api.star-history.com/svg?repos=Tiane-ira/my-post&type=Date" alt="Star History Chart">
  </a>
</p>

---

## 📄 开源许可证

本项目遵循 [MIT License](LICENSE) 许可协议开源。
