# mypost v2.0 重构需求文档（PRD）

> **文档状态**：已细化定稿（对齐原型规范与已确认需求边界）  
> **适用代码库**：`d:\code\app\mypost`（Electron + React 19 + TypeScript + Tailwind CSS v4 + Vite）  
> **产品定位**：纯本地离线、零登录、零遥测、明文 JSON 存储的轻量级 API 调试与文档工作台。

---

## 1. 重构背景与功能取舍矩阵

### 1.1 重构目标
1. **视觉与交互精准升级**：采用暖米白/古铜棕金（`warm-ivory`）主视觉及配套黑曜暖金（`warm-dark`）深色主题、统一控件尺寸、参数表格与分栏交互。
2. **自定义无边框窗口**：去除系统原生标题栏（`frame: false` / macOS `hiddenInset`），重构 `44px` 顶部控制栏（集成新建/导入项目、项目切换、打开本地位置、磁盘刷新、主题切换及窗口控制）。
3. **收敛核心业务边界**：仅保留 **`APIs`** 与 **`文档（含局域网分享）`** 两大一级模块及底部 **`设置`** 入口，去掉商业版冗余模块。
4. **原生 HTTP/2 协议支持**：URL 栏新增协议版本选择器（`http/1.1` / `http/2`），数据字段对齐 `ApiDetail.protocol` 并由主进程 `NetworkEngine` 真实执行。

### 1.2 功能取舍清单（对齐原型与实机界面）

| 区域 | 参照界面元素 | v2.0 决策 | 细化说明 |
| :--- | :--- | :--- | :--- |
| **顶部窗口栏 (`44px`)** | Logo/标题、`+ 新建/导入项目`、项目切换、`打开位置`、`↻` 刷新、窗口控制 | **保留并适配** | 品牌保留 `mypost`；窗口控制适配 Win/Linux/macOS；移除 `AI执行计划` 与 `MCP连接`；右侧增加「浅色/深色主题一键切换」 |
| **左侧导航轨 (`48px`)** | `最近`、`APIs`、`文档`、`字典`、`配置`、`Git`、`回收站`、`设置` | **精简保留** | 一级入口仅保留 **`APIs`**、**`文档`**；底部保留 **`设置`** |
| **目录侧边栏 (`258px`)** | 搜索框（`关键字/URL`）、`● 全部` 状态筛选、`+` 主按钮、`全部接口` 树头、`+ 新建` | **部分保留** | 保留关键字/URL 搜索、`+` 新建菜单、树操作图标、`+ 新建` 引导；**移除状态筛选下拉** |
| **接口标题工具栏** | 子模式胶囊（设计/调试/用例/压测/Mock）、`开发中` 状态、名称输入、右侧操作 | **精简保留** | **移除子模式胶囊与状态下拉**；保留接口名称输入框、所属目录胶囊及右侧操作（另存为/分享/文档预览/生成代码） |
| **URL 与操作行 (`40px`)** | 方法下拉、URL 输入框（`请输入URL或粘贴cURL文本`）、协议下拉、`发送`、`保存` | **完整保留并增强** | 协议下拉支持 **`http/1.1`** 与 **`http/2`**；`发送` 支持拆分下拉（`发送` / `发送并保存`）及请求中切换「取消」；`保存` 支持 `Ctrl+S` |
| **请求配置区** | `Header` / `Query` / `Path` / `Body` / `认证` / `Cookie` / `预执行操作` / `后执行操作` | **完整保留并细化** | 保留可折叠 **`公共参数（Header/Query）`** 与 **`系统（Header）`**；参数表增加 **`批量编辑`**、**`展示列`（参数类型/必填、参数描述）** 与行内 `string *` 标注 |
| **响应结果区** | `实时响应` / `响应头` / `Cookie` / `响应示例` / `实际请求` / `控制台` | **保留核心 5 项** | 保留 `实时响应`（美化/原生/预览 + 搜索 `Ctrl+F`）、`响应头`、`Cookie`、`实际请求`、`控制台`；**不包含 `响应示例`** 及右下角分屏模式切换 |
| **底部状态栏** | `« 精简模式`、序列号、设置 | **移除底栏** | 不设底栏；侧栏折叠由 `APIs` 图标 / `Ctrl+B` / 折叠按钮承担 |

---

## 2. 全局窗口架构与精确尺寸规范

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ [TitleBar 44px · #F4EDDF]  mypost  [+ 新建/导入项目▾]   [📁 默认项目▾] [打开位置] [↻]   ☀/🌙  ─ □ ✕ │
├────┬──────────────────┬────────────────────────────────────────────────────────┤
│    │ [🔍 关键字/URL] [+]│ [POST 未命名接口 ●] [+] [⋯]       [默 默认环境 ▾] [👁] │  ← 36px TabBar
│ A  ├──────────────────┼────────────────────────────────────────────────────────┤
│ P  │ 📁 全部接口 ↻ ⇕ ⇤ │ 接口名称输入框  [📁 根目录 ▾]      [另存为][分享][文档][</>]│  ← 42px Header
│ I  ├──────────────────┼────────────────────────────────────────────────────────┤
│ s  │  [ + 新建 ]      │ [POST▾|请输入URL或粘贴cURL文本|http/1.1▾] [发送|▾] [保存|▾]│  ← 40px URL Row
│    │  ▸ 📁 用户模块   ├────────────────────────────────────────────────────────┤
│ 文 │    GET 获取详情   │ Header | Query | Path | Body | 认证 | Cookie | 预 | 后  │  ← 36px SubTabs
│ 档 │    POST 登录     │ ⌄ 公共参数 (Header)   |   ⌄ 系统 (Header)               │
│    │                  │ [✓] 参数名         | 参数值         | 描述  [批量编辑][展示列]│
│    │                  │ ══════════════════════ (5px 可拖拽分栏条) ═════════════════│
│    │                  │ 实时响应 | 响应头 | Cookie | 实际请求 | 控制台            │  ← 36px ResTabs
│ ⚙  │                  │              🚀 请输入url点击发送按钮获取响应结果          │
└────┴──────────────────┴────────────────────────────────────────────────────────┘
 48px       258px                           自适应剩余宽度 (flex-1)
```

### 2.1 尺寸与交互契约
- **窗口启动/最小尺寸**：默认 `1280px × 820px`（若主屏宽度大于 `1800px`，可按工作区比例自适应）；最小尺寸 `980px × 640px`。
- **TitleBar（`44px`）**：
  - 整条顶栏设置 `-webkit-app-region: drag`；
  - `.header-left` 与 `.header-right` 保持 `drag`，内部所有交互元素（`button`、`input`、`.dropdown-trigger`、`a`）必须显式声明 `-webkit-app-region: no-drag`；
  - `.header-center` 设为 `no-drag`；
  - macOS 下 `.header-mac-wrap` 左侧增加 `padding-left: 62px` 避让红绿灯，隐藏右侧 Win/Linux 控制按钮。
- **ActivityBar（`48px`）**：固定宽 `48px`，背景 `--bg-rail`，右侧 `1px solid var(--border-color)`。
- **Sidebar（`258px`）**：展开宽 `258px`，折叠时宽 `0px` 并平滑过渡 `200ms`。
- **TabBar（`36px`）**：高度 `36px`，标签最大宽 `190px`，横向溢出可滚动且支持鼠标滚轮横向滚动。
- **URL 控制行**：输入框与方法/协议复合框高度 **`40px`**，`发送` 拆分按钮主按钮宽 `70px` + `26px` 下拉箭头，圆角 `4px`。

---

## 3. 精确双主题视觉 Token 规范

以下色值作为 **暖米白棕金（`warm-ivory`，默认）** 与 **黑曜暖金（`warm-dark`，深色开关）** 两套主预设：

| 语义变量 (`index.css`) | 用途说明 | 暖米白棕金 (`warm-ivory`) | 黑曜暖金 (`warm-dark`) |
| :--- | :--- | :--- | :--- |
| `--bg-primary` | 主画布/响应区背景 (`colorBgRight`) | `#FFFFFF` | `#1D1913` |
| `--bg-card` | 编辑器/弹窗/输入框背景 (`modalContentBg`) | `#FFFFFF` | `#1D1913` |
| `--bg-secondary` | 表头/折叠面板/标签槽 (`colorBgGray` / `tableHeaderBgColor`) | `#F3EAD8` | `#241F17` |
| `--bg-sidebar` | 左侧目录侧边栏 (`colorBgTreePage` / `colorBgPage`) | `#FAF5EA` | `#17140F` |
| `--bg-rail` | 顶部 TitleBar (`headerBgColor`) 与左轨背景 | `#F4EDDF` / `#FAF5EA` | `#14110D` / `#17140F` |
| `--bg-hover` | 树节点/下拉项悬浮高亮 (`colorBgFolderHover`) | `rgba(156, 124, 74, 0.14)` | `rgba(196, 164, 115, 0.14)` |
| `--bg-deep` | 滚动条默认色/深暖灰 (`colorDeepGray`) | `#EAE0CB` | `#2A241A` |
| `--border-color` | 分割线与控件描边 (`colorBorder` / `dividerColor`) | `rgba(147, 117, 63, 0.16)` | `rgba(196, 164, 115, 0.14)` |
| `--border-light` | 输入框/复选框强边框 (`checkBoxBorderColor`) | `rgba(147, 117, 63, 0.32)` | `rgba(196, 164, 115, 0.28)` |
| `--text-primary` | 标题与主内容文字 (`fontTitleColor`) | `#2C2214` | `#F1E9D8` |
| `--text-secondary` | 正文与未选中标签 (`fontContentColor`) | `#6B5D48` | `#B9AE9A` |
| `--text-muted` | 占位符与弱图标 (`fontLightColor` / `iconColor`) | `#9C9080` | `#7D7568` |
| `--accent` | 主品牌色 (`colorPrimary`) | `#8A6B3B` | `#E4C990` |
| `--accent-hover` | 主品牌激活态 (`colorPrimaryActive`) | `#715830` | `#BBA576` |
| `--accent-soft` | 选中浅底 (`colorPrimaryOpacity`) | `rgba(156, 124, 74, 0.08)` | `rgba(196, 164, 115, 0.10)` |
| `--status-success` | GET / 2xx / 断言通过 (`colorSuccess`) | `#26CEA4` (深字 `#0E9B77`) | `#26CEA4` |
| `--status-warning` | POST / 3xx / 必填 `*` (`colorWarning`) | `#FFB400` (深字 `#C97A00`) | `#FFB400` |
| `--status-info` | PUT / SSE / 环境标识 (`colorInfo`) | `#097BED` | `#097BED` |
| `--status-error` | DELETE / 4xx-5xx / 失败 (`colorError`) | `#FF583E` | `#FF583E` |
| `--status-purple` | PATCH | `#835CFF` | `#7958F0` |
| `--scrollbar-thumb` | 滚动条滑块 | `#EAE0CB` (hover `#DCCBA8`) | `#2A241A` (hover `#332B1E`) |

> 字体与圆角规范：全局基础圆角 `borderRadius: 4px`（大弹窗 `8px`），支持界面字体缩放 `90% ~ 120%`（默认 `100%`，基础字号 `12px` / 工具按钮 `14px`）。

---

## 4. 模块功能与交互细化

### 4.1 顶部自定义窗口栏（`TitleBar.tsx`）
1. **左区**：
   - `mypost` 品牌图标 + 名称；
   - **`+ 新建/导入项目`** 下拉按钮（参考新截图 2）：点击弹出简洁双项菜单：
     - `📁 新建项目`：弹出居中 **`新建项目` 弹窗**；
     - `📥 导入项目`：进入 **`导入项目（手动）` 视图/弹窗**（亦支持切换回 `APIs` 工作台）。
2. **中区**：
   - **项目切换下拉**（`📁 默认项目 v`）：支持搜索/切换本地项目、编辑项目名与简介、打开项目管理；
   - **`打开位置`** 按钮：调用 `window.mypostAPI.openPath(currentProject.path)` 直接在系统资源管理器打开当前项目文件夹；
   - **`↻ 刷新`** 图标按钮：从磁盘重新加载当前项目的 `tree.json`、`envs.json`、`global_params.json` 与未修改的接口 JSON；若存在脏数据（`isDirty`），弹出提示避免覆盖正在编辑的内容。
3. **右区**：
   - **浅色/深色模式切换按钮**：在 `warm-ivory` 与 `warm-dark` 之间一键切换并持久化到 `localStorage`；
   - **自定义窗口控制按钮**：最小化（`window:minimize`）、最大化/还原（`window:maximize`，同步主进程 `maximize`/`unmaximize` 事件改变图标）、关闭（`window:close`，遵循系统托盘设置）。

### 4.2 左侧导航轨（`ActivityBar.tsx`）
1. **`APIs`**：激活工作台与左侧接口目录树；再次点击或 `Ctrl/Cmd + B` 折叠/展开目录侧边栏。
2. **`文档`**：切换主视图至「项目文档与局域网分享中心」。
3. **底部 `设置`**：打开 `880px` 宽的双栏设置弹窗（`SettingsModal`）。

### 4.3 `文档` 模块（文档浏览 + 局域网分享管理）
融合实机 `9226` 分享管理交互与 `mypost` 现有 `DocShareServer` / `DocPreview` 能力：
1. **顶部服务栏**：
   - 展示局域网文档分享服务地址（如 `http://<LAN_IP>:30990`）与运行状态；
   - 操作按钮：`+ 新建分享`（支持选择分享范围：整个项目 / 指定目录 / 单个接口 / 自定义多选勾选、设置访问密码与有效期）、`导出项目 Markdown`。
2. **分类筛选与批量管理**：
   - 分类筛选标签：`全部` | `自定义分享` | `目录` | `HTTP` | `SSE` | `WebSocket`；
   - 搜索框实时过滤分享标题与 URL；
   - 支持列表项复选框多选，选中后顶部出现批量操作条：`已选择 N 项 · 批量删除 · 取消`。
3. **单条分享卡片/行操作**：
   - 展示分享标题、范围类型徽标、访问链接、密码保护角标、剩余有效期；
   - 快捷动作：`打开链接`（默认浏览器打开预览）、`复制链接`（一键复制局域网/本机地址）、`预览/导出文档`（切换 Markdown 渲染/源码预览并下载 `.md`）、`编辑`、`删除`。

### 4.4 接口目录侧边栏（`Sidebar.tsx`）
1. **搜索与网格新建面板**：
   - 搜索框占位符 **`关键字/URL`**，支持关键字匹配接口名、URL、HTTP 方法并自动展开命中的祖先目录，带一键清空图标；
   - 右侧 **`+` 主色按钮**（`#8A6B3B`）：点击展开 **2 列网格弹出面板**（参考新截图 5 交互，按 `mypost` 实际支持能力收敛）：
     - **新建** 分组（2 列圆角卡片）：`HTTP` | `Event Stream Request (SSE)`、`WebSocket` | `目录`；
     - **导入** 分组（2 列 + 通栏卡片）：`cURL 导入` | `粘贴接口/文本`、通栏 `其他文件导入（OpenAPI / Swagger / Postman）`。
2. **目录树头与选中态**：
   - 左侧 `📁 全部接口`（点击打开根目录公共参数与全局概览）；右侧工具按钮：`刷新树`、`全部展开 / 全部折叠`、`收起侧边栏 (Ctrl+B)`；
   - **选中目录/节点高亮**：选中的目录或接口采用暖棕金实底块（`--accent` / `--bg-secondary`）高对比呈现，子级节点缩进清晰；
   - 支持拖拽排序与跨目录拖入、双击行内重命名、右键菜单。

### 4.5 标签栏、环境与全局配置大弹窗（`TabManager.tsx` & `EnvModal.tsx`）
1. **标签管理**：
   - 展示方法/协议色标（`GET`、`POST`、`SSE`、`WS`、目录图标）+ 名称 + 未保存红点 `●` + 关闭 `×`；
   - 紧随 `+` 新建标签按钮（`Ctrl+T`）及 `⋯` 更多菜单（保存全部标签 `Ctrl+Shift+S`、关闭其他、关闭左侧、关闭右侧、关闭全部）；
   - 支持鼠标滚轮横向滚动标签栏；关闭含未保存修改的标签时弹出确认保存弹窗。
2. **右侧环境选择器与统一配置大弹窗（参考新截图 1/2/3）**：
   - `🌐 默认环境 v` 下拉切换「无环境」或项目下任意环境，或点击「环境与变量管理」打开 **双栏统一配置大弹窗（`EnvModal`，宽 `860px`）**；
   - **弹窗左侧导航栏**（暖米白底 `#FAF5EA`）：
     - **全局** 分组：`Cookie管理器`、`全局参数`、`全局变量`；
     - **环境管理** 分组：各环境条目（带首字角标如 `默`）+ 底部虚线 **`+ 新建环境`** 按钮。
   - **右侧面板**：
     - **`环境设置`**：顶部暖黄提示条（说明 `{{ 变量名 }}` 用法）、`环境名称` 输入框、**`服务（前置URL）` 表格**（支持 `+ 添加服务`、默认服务标记与 `...` 操作）、**`环境变量` 搜索框（`搜索变量名、描述`）** + 环境变量表（`变量名` | `变量值` | `描述`）；
     - **`全局参数`**：顶部暖黄提示条（说明对当前项目生效，全局 Body 仅在 `form-data`/`urlencode` 时生效）、7 个子页签 **`Header` | `Body` | `Query` | `认证` | `Cookie` | `预执行操作` | `后执行操作`**（含折叠 `系统 (Header)` 与 `string *` 类型/必填标注）；
     - **`全局变量`**：顶部暖黄提示条（说明不受环境切换影响，同项目全域生效）、通栏搜索框 `搜索变量名、描述` + 全局变量表；
     - **`Cookie管理器`**：按域名管理自动携带/回写的本地 Cookie 列表；
     - **底部统一操作**：`保存并关闭`（描边按钮）| `保存`（主色实心按钮）。
   - `👁 Quick Look` 图标弹窗保留：一键速览当前生效 `baseUrl`、环境变量与全局变量并点击复制 `{{key}}`。

### 4.6 HTTP / SSE / WebSocket 接口调试工作台（符合协议规范的精细化参数编辑）

#### 4.6.1 三大协议能力与参数规范矩阵

| 维度 | HTTP (`http/1.1` / `http/2`) | SSE (`text/event-stream`) | WebSocket (RFC 6455) |
| :--- | :--- | :--- | :--- |
| **URL 与协议头** | `http://` / `https://`（支持 `http/1.1`、`http/2` 下拉切换） | `http://` / `https://`（基于 HTTP/1.1 长连接，不展示协议切换） | `ws://` / `wss://`（校验并提示协议头，不展示 HTTP Method 与协议切换） |
| **请求方法** | `GET`/`POST`/`PUT`/`DELETE`/`PATCH`/`HEAD`/`OPTIONS` | 仅限 **`GET` / `POST`**（GET 为标准 EventSource，POST 适配 LLM 流式接口） | 固定为 RFC 6455 HTTP Upgrade `GET` 握手（界面隐藏方法下拉） |
| **主操作按钮** | `发送` / `取消`（拆分支持 `发送并保存`） | `开始连接` / `关闭连接` | `连接` / `断开连接`（连接后启用右侧消息发送器） |
| **参数 Tabs** | `Header` \| `Query` \| `Path` \| `Body` \| `认证` \| `Cookie` \| `预执行操作` \| `后执行操作` | `Header` \| `Query` \| `Path` \| `Body` \| `认证` \| `Cookie` \| `预执行操作` \| `后执行操作` | `Headers` \| `Query` \| `Path` \| `子协议` \| `心跳保活` \| `认证`（**无 Body 与单次 HTTP 断言**） |
| **系统自动注入头** | `User-Agent`、按 Body 自动推导 `Content-Type` | **`Accept: text/event-stream`**、**`Cache-Control: no-cache`** | 握手阶段自动生成 `Upgrade: websocket`、`Sec-WebSocket-Key` 等标准握手头 |
| **协议合规校验** | 1. `http/2` 下自动过滤并提示禁用逐跳头（`Connection`、`Keep-Alive`、`Transfer-Encoding`、`Upgrade`）<br>2. `GET`/`HEAD` 配置非 `none` Body 时给出规范警告 | 1. `GET` 方法下若存在非空 Body 给出提示<br>2. 支持 `Last-Event-ID` 断线续传头快捷联想 | 1. 禁止在握手 `Headers` 手动覆盖 `Sec-WebSocket-Key`/`Upgrade` 等受保护握手头<br>2. 子协议列表自动规范为 `Sec-WebSocket-Protocol` |
| **交互响应区** | `实时响应`（美化/原生/预览）\| `响应头` \| `Cookie` \| `实际请求` \| `控制台` | 左右分栏 **`事件流`** + **`消息聚合`** \| `响应头` \| `实际请求` \| `控制台` | 上半区左右分栏（左侧握手参数 \| 右侧 JSON/Text 消息发送器），下半区连续帧 `#seq` 双向消息流 |

#### 4.6.2 接口名称工具栏（无状态标签）
- **左侧**：可编辑接口名称输入框（回车失焦并保存）+ 所属目录选择胶囊（`📁 根目录 v` 点击打开 `MoveToModal`）。
- **右侧**：`另存为`、`分享`、`文档预览`（只读 Markdown 渲染与导出）、`</> 生成代码`（右侧 `CodeDrawer` 抽屉）。

#### 4.6.3 URL 与协议控制行（`40px`）
- **URL 输入框（`VariableInput`）**：占位符 `请输入URL或粘贴cURL文本`；前置高亮显示当前环境的默认 `pre_url`；支持 `{{变量}}` 联想补全与悬停求值预览；支持直接粘贴 `cURL` 自动解析填充；URL 输入 `?a=1` 自动同步至 `Query` 表，输入 `:id` 或 `{id}` 自动同步提取至 `Path` 表。
- **协议版本下拉框（HTTP 接口专用）**：紧贴 URL 输入框右侧，支持 **`http/1.1`**（默认）与 **`http/2`** 切换，变更即标脏并持久化至 `api.protocol`。
- **`保存` 拆分按钮**：主按钮保存当前接口（`Ctrl+S`），下拉支持 **`另存为`**。

#### 4.6.4 各协议请求参数精细化编辑规范

1. **通用参数表增强（`Header` / `Query` / `Path` / `Cookie`）**：
   - **可折叠公共参数与系统参数区**：顶部展示可折叠 **`公共参数（Header/Query）`** 与 **`系统（Header）`**，按行标注 **`全局`**、**`目录`**、**`Auth`** 或 **`系统`** 徽标；若当前接口定义了同名启用参数，继承行自动显示 **`已覆盖`** 删除线状态提示（Header 按大小写不敏感匹配，Query 按精确键名匹配）。
   - **表头与行控件**：`[✓]` 启用复选框 | `参数名` | `数据类型 & 必填 *`（`string` / `integer` / `number` / `boolean` / `array` / `object`）| `参数值`（支持 `{{变量}}` 联想与常见 Header 值快捷提示）| `描述`。
   - **表格工具栏**：
     - **`批量编辑`**：弹窗支持 `Key-Value`（`key:value` 逐行文本）与 `Raw-Json` 导入/覆盖参数表；
     - **`展示列`**：勾选控制是否显示「参数类型/必填」与「参数描述」列（全局持久化）；
     - **协议选项**：`Query` 页签支持 `array` 类型（JSON 数组自动展开为同名多值 `?k=v1&k=v2`）与 **「空值时自动添加 `=`」**（`query_add_equal`）；`Cookie` 页签支持 **「请求时对 Cookie 值进行 URL 编码」** 开关。

2. **HTTP 参数细化编辑**：
   - **`Header`**：内置标准 HTTP Header 键名与常用值智能提示；切换至 **`http/2`** 时，对 `Connection`、`Keep-Alive`、`Proxy-Connection`、`Transfer-Encoding`、`Upgrade` 等 RFC 9113 禁止的逐跳头高亮标注 **`HTTP/2 自动忽略`**。
   - **`Path`**：仅展示 URL 路径中提取的 `:param` / `{param}` 占位符，不允许随意孤立新增未在路径中出现的键；编辑值时保留路径模板本身（发送时自动做 `encodeURIComponent` 替换）。
   - **`Body`（7 种载荷模式）**：
     - `none`：展示居中空盒插画 + **`"当前请求未包含 Body"`**；当请求方法为 `GET`/`HEAD` 但 Body 非 `none` 时，工具栏显示柔和协议提醒；
     - `form-data`：支持行级切换 **`Text` / `File`**（调用原生文件选择框选取本地文件并显示文件名与路径）、支持行级 `Content-Type`（默认自动推导），发送时自动构造 `multipart/form-data; boundary=...`；
     - `x-www-form-urlencoded`：键值表格编辑，自动注入 `Content-Type: application/x-www-form-urlencoded`；
     - `raw` / `json`：提供 **`JSON`**（语法高亮、校验、格式化 Beautify、结构化嵌套字段弹窗 `VisualFieldModal`）、**`XML`**（格式化与可视化字段编辑）、**`Text`** 三种子格式独立缓存互不覆盖；
     - `binary`：本地二进制文件选择卡片，发送时以 `application/octet-stream` 原始字节流传输；
     - `msgpack`：JSON 文本编辑器，发送时通过 `@msgpack/msgpack` 编码为 `application/msgpack` 二进制载荷。
   - **`认证（Auth）`**：支持 `继承父级 (inherit)`、`无认证 (none)`、`Bearer Token`、`Basic Auth`、`API Key`（可选注入 `Header` 或 `Query`），实时联动预览自动生成的鉴权参数。
   - **`预执行操作` / `后执行操作`**：保留 JS 安全沙箱编辑器与快捷代码片段（设置变量、动态签名、状态码/JSON 字段断言）。

3. **SSE（Server-Sent Events）参数细化编辑**：
   - **方法与协议约束**：Method 下拉收敛为 `GET` 与 `POST`；`Header -> 系统 (Header)` 默认注入并展示 `Accept: text/event-stream` 与 `Cache-Control: no-cache`，同时支持快捷插入 `Last-Event-ID` 断点续传头。
   - **Body 适配**：`POST` 模式下默认推荐 `raw (json)`（适配 OpenAI / Claude / DeepSeek 等流式接口）；`GET` 模式下若配置了 Body 则提示标准 `EventSource` 不携带请求体。

4. **WebSocket（RFC 6455）参数与消息编辑**：
   - **上半区左右分栏**（可拖拽调整左右比例与上下分栏比例）：
     - **左侧握手与连接配置（6 Tabs）**：`Headers`（自定义握手请求头，过滤冲突握手保留头）、`Query`（握手 URL 参数）、`Path`（路径变量）、**`子协议 (Protocols)`**（逗号分隔配置 `Sec-WebSocket-Protocol`）、**`心跳保活 (Heartbeat)`**（开关 + 发送间隔 `1~3600` 秒 + 心跳载荷文本/JSON，持久化到 `api.websocket.heartbeat`）、`认证`；
     - **右侧全双工消息发送器**：支持 `JSON` / `Text` 格式切换、草稿持久化（`api.websocket.messageDraft`）、字符统计、`Ctrl+Enter` 发送（未连接时禁用并提示）。

#### 4.6.5 响应结果区交互规范
- **HTTP 响应（5 个 Tab）**：`实时响应`（`美化` / `原生` / `预览` + `JSON`/`UTF-8` 选择器 + 行号折叠 + 搜索 `Ctrl+F`）| `响应头 (N)` | `Cookie` | `实际请求 ●` | `控制台`；状态栏展示 `200 · 43ms · 150B · HTTP/1.1|HTTP/2`。
- **SSE 响应（左右分栏工作台）**：左侧连接状态横幅 + 实时事件流列表（带 `‹/›` 折叠按钮），右侧 **`事件流`**（单条事件 JSON/原始帧）+ **`消息聚合`**（增量文本拼接）+ 环形缓冲防卡死机制。
- **WebSocket 响应**：下半区连续帧序号 `#seq` 双向消息流（`↑ 发送` / `↓ 接收` / `• 系统` 色彩区分 + 方向筛选 + 搜索高亮 + 自动滚动）。

### 4.7 设置弹窗（`SettingsModal.tsx`）
参考实机 `880px` 左右分栏布局，收敛为以下 5 个设置页签：
1. **主题外观**：`暖米白棕金 (浅色)` / `黑曜暖金 (深色)` / 其他已有主题预设切换 + **字体缩放 (`90%~120%`)**。
2. **请求设置**：默认请求超时时间（`ms`，`0` 为不限）、自动跟随重定向及最大重定向次数（`0~50`）。
3. **证书管理**：SSL 证书校验开关（默认忽略自签名证书校验，可手动开启严格校验）。
4. **常规与系统**：关闭窗口最小化到系统托盘开关（保持局域网分享服务运行）、打开数据目录。
5. **版本信息**：当前版本号、更新检查与开源仓库地址。

### 4.8 新建项目与数据导入（`ProjectModal.tsx` & `ImportModal.tsx` 重构）

#### 4.8.1 新建项目弹窗（参考新截图 2）
- 表单字段：
  - **`项目名称`**：必填单行输入（占位符 `请输入项目名称`）；
  - **`存储位置`**：展示默认本地项目存储路径（如 `~/.mypost/projects/<id>` 或用户上次所选目录），右侧 **`📁 选择位置`** 按钮调用 `dialog:selectDirectory` 选择本地任意目录；
  - **`项目描述`**：多行文本域（选填，占位符 `请输入项目描述`）。
- 底部按钮：`取消` | `确定`（创建本地目录及 `project.json` / `tree.json` / `envs.json`，并自动切换为当前项目）。
- 现有项目列表管理（重命名/修改简介、切换、移除或删除磁盘目录）归入顶栏 **`项目切换下拉 -> 管理所有项目`** 与 `设置`。

#### 4.8.2 导入项目（手动）流程（参考新截图 1 / 3）
入口：顶栏 **`+ 新建/导入项目 -> 导入项目`** 或侧边栏 **`+ -> 其他文件导入`**，以主工作区页面或大尺寸弹窗形式呈现：
1. **数据来源**（单选卡片网格，仅保留 `mypost` 实际支持且可完整落地的来源）：
   - **`Swagger`**（本地 OpenAPI 3.0/3.1 与 Swagger 2.0 `.json` / `.yaml` / `.yml` 文档上传或文本粘贴）；
   - **`Swagger URL`**（输入 OpenAPI/Swagger 在线数据地址，主进程 `net:fetchDocUrl` 拉取并解析 `$ref`）；
   - **`cURL导入`**（粘贴 cURL 命令文本，支持同时解析多条或单条）；
   - **`Postman`**（Postman Collection v2/v2.1 `.json` 文件）。
2. **导入位置**：
   - `● 导入当前项目`（下拉选择导入目标目录，默认 `根目录`，支持任意已有子目录）；
   - `○ 作为新项目`（展开输入新项目名称与存储位置，自动新建项目并落盘）。
3. **路径处理方式与冲突策略**（选择 `Swagger`、`Swagger URL`、`Postman` 时显示）：
   - Switch 开关 **`接口路径加上 basePath`**：控制是否将 Swagger `basePath` / OpenAPI `servers` 路径前缀拼接到接口 `url`；
   - Switch 开关 **`接口路径加上 host`**：控制是否将 `host` / 协议域名写入接口 `url`（关闭时仅导入相对路径，便于配合环境 `pre_url` 切换）；
   - 冲突策略单选：`覆盖已有接口` | `跳过冲突接口`。
4. **动态数据输入与预览确认**：
   - 选中 **`Swagger URL`**：展示 `输入swagger地址` 输入框（占位符 `输入OpenAPI/Swagger数据URL`）+ `查看详细说明` 提示；点击 **`继续`** 拉取并解析文档 -> 展示目录分组与接口清单预览 -> 确认导入；
   - 选中 **`Swagger`（文档）**：支持点击/拖拽本地 `.json` / `.yaml` / `.yml` 文件（或切换粘贴文档源码），解析预览后确认导入；
   - 选中 **`cURL导入`**：展示带行号代码编辑器，支持解析 Method、URL、Headers、Cookie、Body、Auth 并预览导入。

#### 4.8.3 从 CURL 导入接口独立弹窗（参考新截图 4）
- 入口：侧边栏 **`+ -> cURL 导入`**。
- 弹窗形态：宽 `680px`、标题 **`从CURL导入接口`**，主体为带**行号**（`1, 2, 3...`）的代码编辑器，支持直接粘贴含换行 `\` / `^` / `` ` `` 的 bash / CMD / PowerShell cURL 命令，底部提供目标目录选择与 `取消` | **`导入`** 按钮。
- 行为：点击 **`导入`** 调用 `DataImporters.curlToApiDetail` 解析生成新接口并保存至当前项目（或当前选中目录），同时打开对应工作台标签页。

---

## 5. 数据模型与主进程技术方案

### 5.1 `src/common/types.ts` 扩展
- `ApiDetail` 新增 `protocol?: 'http/1.1' | 'http/2'`（缺省按 `'http/1.1'` 处理）。
- `EnvironmentInfo` 新增可选 `services?: Array<{ service_id: string; name: string; pre_url: string; is_default?: boolean }>`（同时将默认服务的 `pre_url` 同步写入顶层 `EnvironmentInfo.pre_url`，保持向下兼容）。
- `GlobalParams` 新增可选 `auth?: ApiDetail['request']['auth']`、`cookie?: KeyValueItem[]`、`pre_tasks?: { type: string; script?: string }[]`、`post_tasks?: { type: string; script?: string }[]` 及 `cookieManager?: Array<{ domain: string; cookies: string }>`，以完整支撑统一全局配置弹窗。
- `HttpResponseResult` 与 `actualRequest` 新增 `protocol?: 'http/1.1' | 'http/2'`。
- `GlobalParams` / 持久化配置支持 `displayColumns`（控制参数表展示列显隐）与字体缩放 `fontScale`。

### 5.2 主进程与预加载改造
1. `src/main/index.ts`：
   - `BrowserWindow` 改为 `frame: false`（macOS 使用 `titleBarStyle: 'hiddenInset'`），`minWidth: 980, minHeight: 640`；
   - 监听窗口 `maximize` / `unmaximize` 事件推送 `window:maximized-changed`；
   - 移除默认应用菜单中的 `Reload` / `Force Reload`，保留调试期或 macOS 必要快捷键，防止 `Ctrl+R` 误重载整页丢失未保存草稿。
2. `src/preload/index.ts`：
   - 暴露 `platform: process.platform` 与 `onMaximizedChange(cb)` 监听。

### 5.3 `src/main/network.ts` HTTP/2 执行引擎
1. **统一前置与后置管线**：环境变量与全局变量插值、Path/Query/Headers/Cookie/Auth/Body 组装、Pre-script 与 Post-script 测试断言全部复用现有管线，避免重复代码。
2. **协议路由**：
   - `protocol === 'http/1.1'`：沿用现有 Axios + `http.Agent` / `https.Agent`；
   - `protocol === 'http/2'`：调用新增 `executeHttp2Request(...)`，基于 Node.js 内置 `node:http2`：
     - 解析目标 URL 构建 `:method`、`:path`、`:scheme`、`:authority` 伪头部；
     - 过滤 HTTP/2 禁止的逐跳头（`connection`、`keep-alive`、`proxy-connection`、`transfer-encoding`、`upgrade`），Header 键规范为小写；
     - `https://` 启用 ALPN `['h2']` 协商，若协商失败返回明确诊断（`"目标服务器不支持 HTTP/2 或 ALPN 协商失败"`）；`http://` 支持 `h2c` 明文连接；
     - 将 `FormData` / `Buffer` / 字符串安全写入 `reqStream`，绑定 `AbortSignal` 取消时调用 `reqStream.close(http2.constants.NGHTTP2_CANCEL)` 与 `session.close()`；
     - 返回标准 `HttpResponseResult` 并标注 `protocol: 'http/2'`。
3. **`src/common/codeGenerator.ts`**：`api.protocol === 'http/2'` 时生成带 `--http2` 的 `cURL` 代码。

---

## 6. 快捷键与验收标准

### 6.1 快捷键表
- `Ctrl/Cmd + Enter`（或 URL 输入框内 `Enter`）：发送请求
- `Ctrl/Cmd + S`：保存当前接口/目录
- `Ctrl/Cmd + Shift + S`：保存全部未保存标签页
- `Ctrl/Cmd + T`：新建接口标签页
- `Ctrl/Cmd + W`：关闭当前标签页
- `Ctrl/Cmd + D`：克隆当前接口
- `Ctrl/Cmd + B`：折叠/展开左侧接口目录栏
- `Ctrl/Cmd + F`：聚焦搜索响应内容
- `Ctrl/Cmd + ,`：打开设置弹窗

### 6.2 验收标准
1. 界面视觉与交互细节（暖米白/棕金与黑曜暖金双主题、`44px` 无边框顶栏、`40px` URL 行、公共参数/系统 Header 折叠区、批量编辑/展示列）与原型一致。
2. 精简边界严格落实：仅 `APIs` 与 `文档` 两大模块 + 底部 `设置`，无接口状态下拉、无多余子模式、无响应示例、无底栏、无 AI/MCP 入口。
3. HTTP/1.1 与 HTTP/2 均可真实发包、支持主动取消、输出完整 `实际请求` 与 `控制台` 日志，且全部原有及新增 `vitest` 用例通过。
