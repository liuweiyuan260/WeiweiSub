# WeiweiSub · 共享前端（Web UI）交付说明

> 版本：v1.0.0 · 主题：**午夜墨色 Midnight Ink** · 中文界面 · 纯静态、无构建、无 CDN、无外部字体/图片
> 源码：`weiweiSub/web/`（同一份代码被复制进 Windows 安装包与 Android APK）
> 截图：`docs/screenshots/ui-*.png`（1440×900 桌面 / 390×844 移动）

---

## 1. 交付物一览

| 文件 | 说明 |
| --- | --- |
| `web/index.html` | 应用外壳、内联 SVG 图标精灵（约 80 个 1.75px 图标）、标题栏、侧栏、移动顶栏/底栏、遮罩挂载点 |
| `web/app.css` | 设计令牌与全部界面样式（约 1,700 行），含桌面 1440×900、移动 390×844、Android 平板强制移动外壳、`prefers-reduced-motion` |
| `web/app.js` | 单文件应用逻辑：路由、状态、持久化、自绘组件、全部页面、演示后端、真实 API 适配、任务轮询、快捷键（约 4,950 行） |
| `web/demo.js` | 演示数据：3 个演示项目（含「城市漫游 · 第 12 期」10 条字幕）、模型、Qwen 校对结果、AI 场景绘制数据 |
| `web/assets/logo-mark.svg` | 自定义品牌标记：波形 + 字幕条（薄荷→长春花渐变） |
| `web/assets/favicon.svg` | 浏览器/WebView 图标 |
| `web/assets/logo-lockup.svg` | 品牌横版组合（品牌展示用，界面文字为实时渲染） |
| `web/assets/demo-scene.svg` | 手绘感「夜色城市漫游」场景（1920×1080，极光/月亮/楼群/路面/路灯），用于演示预览、样式预览与烧录缩略图 |
| `web/assets/grain.png` | 160×160 本地噪点纹理，用于柔和胶片颗粒（不使用外链） |
| `assets/brand/*` | 品牌资产副本（logo mark / favicon / lockup） |
| `docs/UI.md` | 本文件 |

**构建/部署注意**
- 必须**整体复制 `web/`（包含 `web/assets/` 下 5 个文件）**到宿主静态目录；只复制 `index.html/app.css/app.js` 会导致品牌图、颗粒与演示场景缺失。
- 所有资源均为相对路径；无 ES Module、无构建、无 `fetch` 外部地址；`index.html` 仅加载 `app.css`、`demo.js`、`app.js` 与 `assets/*`。
- 建议宿主静态服务至少覆盖：`/`、`/index.html`、`/app.css`、`/app.js`、`/demo.js`、`/assets/*`。hash 路由，无需 SPA 回退。
- 当前宿主实现（Windows C++）已验证可服务上述路径（`assets/demo-scene.svg`、`assets/grain.png` 为 `image/svg+xml`、`image/png`）。

---

## 2. 视觉方向与设计令牌

### 2.1 品牌
- 名称：**WeiweiSub**；字标为实时文本（`Weiwei` 白 + `Sub` 薄荷→长春花渐变），左侧为自绘 SVG 标记（7 根波形柱 + 两条字幕条）。
- 标语：**把声音，变成字幕。**
- 气质：深夜墨色、克制留白、极光点缀、胶片颗粒；避免通用「紫黑 SaaS」感；琥珀色**只**保留给 AI/Qwen 与 AI 状态提示。

### 2.2 颜色令牌

| Token | 值 | 用途 |
| --- | --- | --- |
| `--bg` | `#07090D` | 页面底色（叠加薄荷/长春花/琥珀极光径向光晕） |
| `--bg-deep` | `#05070B` | 视频舞台底色 |
| `--panel` | `#11151E` | 面板（实际以 18/23/33→12/16/24 微渐变 + 1px 发丝边呈现） |
| 发丝线 | `rgba(255,255,255,.07/.11/.16)` | 分隔、输入框、悬浮态 |
| 正文 | `#F3F6FA` / `#D7DEE9` | 标题 / 正文 |
| 次级 | `#A9B3C3` / `#8A94A6` / `#697386` | 说明 / 辅助 / 弱提示 |
| 薄荷 `--mint` | `#5EEAD4`（高光 `#9BF8EC`） | 主操作、选中、进度、播放头、成功 |
| 长春花 `--peri` | `#7C8CFF`（高光 `#AEB8FF`） | 波形渐变、演示模式、次要强调 |
| 琥珀 `--amber` | `#FFB86B`（高光 `#FFD8AF`） | Qwen / AI 校对 / AI 已改 / 提示 |
| 危险 `--red` | `#FF7A7A` / `#E5484D` | 删除、错误、关闭按钮悬停 |

- 渐变只用于：主按钮、文字渐变（标题关键词、进度条、波形已播放段）、极光光晕；不做大面积渐变卡片。
- 颗粒：`assets/grain.png` 叠加在 body、Hero、舞台画面、离线屏（`mix-blend-mode: overlay`）。
- 阴影：面板 `0 26px 70px -42px rgba(0,0,0,.95)`；弹层 `0 24px 64px -16px rgba(0,0,0,.85)`；主按钮薄荷色辉光。

### 2.3 字体与层级
- `--font-sans`：`"Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", sans-serif`（Windows / Android 系统字体，零下载）。
- `--font-mono`：`"Cascadia Mono", "Cascadia Code", "SF Mono", Consolas, "Microsoft YaHei", monospace`（时间码、SRT 预览、路径、数字）。
- 页面标题 32px / 650 / -0.028em；工作室标题 27px；Home 主标题 `clamp(38px, 3.9vw, 56px)` / 700 / -0.045em；正文 12.5–13.5px；UI 小字 9–11px；时间码 9–11px 等宽。
- 中文字体回退到 `Microsoft YaHei UI`，艺术字字段（宋体/圆体/等宽）映射见 `FONT_STACKS`；与后端 ASS 字体映射（Microsoft YaHei / SimSun / YouYuan / Consolas）一致。

### 2.4 尺寸 / 圆角 / 动效
- 圆角：面板 18px；预览/主视觉 22px；卡片 11–16px；按钮 9–12px；胶囊 999px；输入框 10px。
- 标题栏 42px；侧栏 216px；视图内边距 26/32px（≤1180px 时 22/24px）；剧集面包屑与自动保存位于标题栏中部。
- 动效：160–240ms，`cubic-bezier(.22,.61,.36,1)`；菜单 140ms；弹层淡入 + 8–12px 位移/0.975 缩放；进度条 shimmer；播放时波形播放头；主视觉漂浮卡片 6–7s；极光缓慢漂移。
- `prefers-reduced-motion: reduce` 时全局关闭动画/过渡并将滚动改为即时。颗粒、极光在减弱动效下仍保留静态视觉。
- 所有按钮/可点击行均有 hover / active / `:focus-visible`（2px 薄荷描边 + 2px 偏移）；`touch-action` 与移动端 ≥ 42–48px 触控目标。

### 2.5 自绘组件（不使用原生外观控件）
自定义：按钮、图标按钮、下拉选择（`showMenu` 悬浮层 + 键盘 ↑↓/Enter/Esc）、滑块（`input[type=range]` 仅保留无障碍语义，轨道/拇指自绘，渐变填充 `--p`）、开关、复选行、分段控件、输入框/文本域、文本域、颜色色板 + HEX 输入、工具提示（全局浮层，延迟 380ms）、模态框/确认框、Toast、右键菜单、抽屉、滚动条、播放进度条、音量条、时间微调按钮（−/+ 50ms）、波形 Canvas 滑块（`role=slider`，支持 ←/→/Home/End）。
原生 `<video>`/`<audio>` 仅作为解码与播放引擎：`controls` 未启用，界面完全使用自绘播放条、时间、音量、大播放按钮；`<audio>` 隐藏，画面为音频可视化舞台。没有原生 `<select>`、`<input type=color>`、`<input type=checkbox>` 的外观。

### 2.6 图标
- 全部为内联 SVG symbol（`index.html` 顶部 sprite），24×24 网格、1.75px 描边、圆头圆角；播放/暂停/前后跳/停止等少量实心图标用于播放控制。
- 无 emoji 作为功能图标；无图标字体；无外链。装饰性「点/像素」为 CSS 小圆点。
- 应用图标由 `assets/logo-mark.svg` 提供；Android/Windows 的启动图标由各自宿主用 `assets/brand/logo-mark.svg` 派生。

---

## 3. 应用外壳与响应式

### 3.1 桌面（≥ 901px；主校验 1440×900）
- **标题栏 42px**：品牌区（标记 + 字标 + 字幕工作台小标签）｜中部（演示模式胶囊 + 当前项目按钮 + 保存状态）｜右侧窗口控制（最小化 / 最大化 / 关闭，46×42 悬停反馈，关闭悬停红底）。
- **左侧栏 216px**：创作（工作台、字幕工作台 + 字幕条数徽标、字幕样式、烧录、导出）｜资源（模型中心 + 状态点、设置）；底部 Qwen 迷你卡、模型占用/可用空间与三枚模型状态条、版本与模式。
- **主视图**：最大宽 1280px 居中；各页统一页头（eyebrow + 标题 + 副文案 + 右侧动作）。
- 面板采用 `linear-gradient` 微渐变 + 发丝边 + 内高光，避免「一块块纯灰」。
- 所有二级滚动（字幕列表、预览代码、弹层内容）使用自定义滚动条。

### 3.2 移动（≤ 900px；主校验 390×844）
- 隐藏标题栏与侧栏；顶部 **54px app bar**（标记 + 字标 + 当前页名 + 演示胶囊 + 菜单按钮），底部 **60px 固定 tab bar**（工作台 / 字幕 / 样式 / 烧录 / 更多），「更多」打开左侧抽屉。
- 抽屉：品牌、当前项目、全部 7 个路由、Qwen 状态、模型状态、演示模式说明、版本；“更多”页签在 `export / models / settings` 时高亮。
- 内容单列：`view` 左右内边距 14px，底部预留 `88px + safe-area`；**无横向溢出**（所有页面 `documentElement.scrollWidth === 390` 已实测）。
- 按钮最小高度 42px（主操作 46–48px）；icon-btn 40–44px；分段按钮 32–36px；时间微调按钮 38×44px；tab 项 ≥ 56px；抽屉导航 48px。
- 页面重排：Home 隐藏 Hero 画面（保留文案与动作）；Studio 预览→播放条→波形→转写条→字幕列表→编辑器；样式页预览→预设→控件；烧录/导出预览摘要优先；模型单列；设置单列；弹层改为底部贴靠的 sheet（10px 边距）。
- 窗口控制按钮在移动端不渲染（标题栏隐藏）；Android 端无需处理窗口按钮。
- **Android 外壳兜底**：当 `health.platform === 'android'` 时给 `body` 添加 `platform-android`，无论 WebView 宽度是否超过 900px（平板/横屏）都强制使用移动顶栏 + 底部 tab bar + 移动视图内边距，并隐藏标题栏/侧栏/窗口按钮；`platform-windows` 用于常规桌面外壳。

### 3.3 窗口控制契约（Windows 宿主）
标题栏 `.titlebar` 为拖拽区（`-webkit-app-region: drag`），按钮/链接为 `no-drag`。`web/app.js` 内 `winAction(action)`：
1. 若存在 `window.__weiwei?.win`，调用 `window.__weiwei.win(action)`；
2. 否则（非演示模式）`POST /api/window/action`，body `{action}`；
3. 演示/离线模式：不发起请求；关闭按钮在演示模式给出一条轻提示。
- 发送的 action：最小化 `minimize`；最大化按钮 `maximize`；关闭 `close`；标题栏按下拖拽 `drag`（仅当 `window.__weiwei.win` 存在时由 JS 调用，否则依赖 CSS `-webkit-app-region: drag`）；标题栏双击 `toggleMaximize`。
- 读取 `window.__WEIWEI_BOOT__` / `window.__WEIWEI_HOST__` 仅用于添加 `is-host` 与 `data-platform` 提示，不依赖端口注入；API 全部使用相对路径。
- Android 端无需 `__weiwei` 与 `/api/window/action`；移动端不显示窗口按钮，标题栏被移动顶栏替代。

---

## 4. 路由与页面

hash 路由（后端/宿主可直接导航）：`#/home`、`#/studio`、`#/style`、`#/burn`、`#/export`、`#/models`、`#/settings`。无 hash 时自动落到 `#/home`。每次路由变化：关闭弹出层/菜单/抽屉/模态、重置滚动、`updateChrome` 更新导航与标题。

### 4.1 `#/home` 工作台
- 动态问候（按本地时间）+ 日期 + 三种运行环境就绪胶囊：识别模型（就绪 / 未下载 / 下载中 % / 模型状态未知）、Qwen 校对（就绪 / 不可用）、FFmpeg（可用 + 短版本 / 不可用）。点击进入对应页。
- Hero 面板：「本地 AI 字幕流水线」胶囊 + 「无需联网 · 无需账号」；大标题 **「把声音，变成字幕。」**；说明文案；主操作 **导入音视频**（`POST /api/media/pick`）、**开始录音**（仅 `capabilities.record`）、**进入工作台**；格式说明；右侧自绘「城市漫游」预览框（SVG 夜景 + 实时波形 + 飘浮的「识别完成 / Qwen 校对」状态卡）。演示模式与真实模式均使用本地 SVG 场景，不依赖媒体文件。
- 「继续创作」：localStorage 最近项目卡片（城市漫游 / 周末厨房 / 深夜电台，最多 6 张）；封面按项目类型使用夜景 SVG / 厨房暖光 / 电台环形声波；显示类型、当前项目、时长、字幕数、模型、相对时间、样式色点；悬浮上浮、更多按钮菜单（打开 / 重命名 / 删除）；空态为带插画的「还没有项目」面板（导入 / 录音）。
- 4 项能力条：本机离线识别 / Qwen 逐条校对 / 样式实时预览 / 一键烧录成片。
- 真实模式空态与演示模式 `?empty=1` 空态均已截图验证。

### 4.2 `#/studio` 字幕工作台（核心）
**无媒体 — 引导态**：标题「从一段声音开始，剩下的交给本机 AI。」；左侧价值说明 + 导入/录音/管理模型 + 4 步流程；右侧「识别设置」卡（模型、语言、模型状态/下载 CTA、禁用的开始识别）；底部 3 条提示。`?empty=1` 可截图/验证。

**有媒体 — 工作态**
- 页头：项目标题 + 行内重命名、字幕数/时长/模型/画布/自动保存；「AI 校对（Qwen）」琥珀按钮、烧录、导出。
- **预览**：真实模式为 `<video>`/`<audio>` 经 `/media?path=…`（自定义播放条；隐藏原生控件）；演示模式为 1920×1080 夜景 SVG（或厨房/电台画面）+ 标题卡，播放头由 rAF 模拟。字幕层由当前 `style` 实时渲染（字体/字号/粗体/描边/阴影/底框/位置/垂直边距/对齐/最大宽度/行高；CSS `-webkit-text-stroke` + `paint-order`，按舞台高度换算 1080p 字号）。大播放按钮（暂停时显示）；音频素材的播放按钮移至右侧避免遮挡音频标题。无标题卡项目（如新导入素材）只显示主标题。
- **自绘播放条**：播放/暂停、上一条/下一条字幕、当前/总时长、可拖动进度条、静音、音量条（移动端进度条换到第二行）。当前时间显示 `mm:ss`，总时长 `mm:ss`。
- **波形时间轴**：Canvas 绘制（DPR 适配、ResizeObserver、base 缓存 + 播放头重绘）；字幕区间块（选中薄荷 / AI 已改琥珀 / 其他白 4% 透明）、声纹柱、刻度与时间标签；点击/拖动定位；支持 ←/→/Home/End；鼠标/触摸指针捕获；播放头与波形已播放段渐变。
- **转写条**：模型选择（仅已下载可选；未下载项禁用并标注状态/大小）、语言（自动/中文/English/日本語/한국어/粤语）、开始/重新识别；有字幕时注明「将替换 N 条」并弹确认；模型缺失时内联下载 CTA（不换页面）；下载中显示进度、取消下载、完成后自动识别（`S.autoTranscribe`）；下载失败显示重试。运行中显示当前阶段/百分比并提供「查看进度 / 取消」。
- **转写进度模态**：阶段步进（抽取音频 → 检测语音 → 识别语音 → 整理字幕）、百分比、已用时、动态消息（如「正在识别语音 4 / 10 段」）、取消（`POST /api/job/cancel`）、后台运行（关闭模态但继续轮询；转写条恢复为运行态 + 查看进度）。完成：结果写入 cues、选中第一条、播放头到第一条、重新生成演示波形、历史入栈（可撤销）、toast；无语音结果时保留旧字幕并提示。失败：模态错误态 + 重试；取消：toast。
- **字幕列表**：序号、起止时间（`mm:ss.cc`）、文本（最多 3 行移动端 / 2 行桌面端）、AI 已改琥珀徽标、选中态（左侧渐变条 + 薄荷描边 + 玻璃底）；点击/Enter 定位播放头并进入编辑；右键自绘菜单（从此处播放、编辑文本、拆分、合并下一条、复制文本、删除）；键盘 ↑/↓ 切换；滚动保持选中可见；空态引导。
- **编辑区**：文本域（自动保存；输入期间不重建列表、实时同步行文本、预览字幕与字符数；撤销按输入批次合并）；开始/结束时间 −/+ 50ms 微调与 `00:00.80` 文本输入（非法输入提示并还原；自动约束不越过相邻字幕、不短于 120ms）；拆分（播放头不在选中条内取中点，按字数比例分配文本，选中新条）、合并下一条（补「，」、继承 AI 标记、结束时间取后者）、删除（toast 带撤销）、添加（在当前播放头后/当前条之后插入 1.8s 新条并聚焦文本域）；撤销/重做（最多 80 步，Ctrl/⌘+Z、Ctrl+Y / ⌘+Shift+Z）；按钮禁用态随选中/边界变化。
- **AI 校对（Qwen）**：`POST /api/llm/correct`（`standard`，只送 id+text）→ 琥珀主题进度模态（读取字幕 → Qwen 校对 → 生成对照；动态「正在校对 X / N 条」；可取消/后台运行）→ 结果对照模态：检查/保持/修改统计、筛选（仅看修改 / 全部字幕）、逐条 before/after 字符级 LCS 高亮（删除红、增加薄荷）、未修改项折叠在“全部”中；[放弃修改] / [应用 N 处修改]。应用时仅当当前文本等于 `before` 才写入 `after`（任务期间被手改的会跳过并提示）；被改字幕带 `aiChanged` 琥珀徽标（列表行 + 编辑区 + 波形块 + 图例）；顶部「Qwen 已修改 N 条字幕 · 撤销」banner；toast 带「撤销」；撤销恢复原文与标记；Ctrl+Z 也可撤销并自动隐藏 banner；关闭对照模态后保留「校对结果待查看」banner 可再次打开；任务进行中切走页面，完成时若不在工作室则 toast 提示，回到工作室可查看；Qwen 不可用/503 时 toast 明确报错。
- **自动保存**：任何 cue/选中/时间/样式/标题/模型/语言变化 420ms 防抖写入 localStorage；标题栏与页头显示「保存中… → 已自动保存 · HH:MM」；离开/隐藏页面时立即落盘；项目进入最近列表。
- **快捷键提示条**位于底部：空格 / ←→ / ↑↓ / Enter / S / M / Del / Ctrl+Z。

**空字幕（有媒体无字幕）**：预览 + 可播放波形 + 列表空态（开始识别 / 添加字幕）+ 编辑区空态提示；转写条可用；「AI 校对」禁用；烧录/导出会给出引导。

### 4.3 `#/style` 字幕样式
- 页头：重置、保存样式；左列实时预览舞台（真实视频时静音循环自动播放；无媒体/音频时使用夜景/厨房演示画面；字幕由当前样式渲染，默认使用选中字幕文本，可在「预览文本」中覆盖）；预览下方样本输入 + 当前摘要；「风格预设」5 张带真实样字的小卡（经典白字 / 电影暗金 / 清爽青柠 / 黑底字幕 / 顶部标题；一键应用、toast 撤销、当前样式匹配时高亮）；继续流程按钮（返回工作台 / 前往烧录 / 导出字幕）。
- 右侧参数面板（全部实时、自动保存）：字体（现代黑体 / 人文宋体 / 圆润 / 等宽，含样字与说明）；字号 28–72；加粗开关；文字颜色 8 色板 + HEX；描边颜色 7 色板 + HEX；描边粗细 0–8；阴影 无/轻/中/强（0–3）；底框开关 + 背景颜色 + 不透明度 0–100%；位置 底部/顶部/居中；垂直边距 20–140；对齐 左/中/右（图标）；最大宽度 60–100%；行高 1.10–1.60。
- 滑块拖动即时更新字幕与读数、不重建控件；色板/HEX/预设/开关重绘并保持滚动；HEX 非法校验；恢复默认带撤销；保存样式成功提示；样式同时写入当前项目与 `style` 全局键，烧录、ASS 导出与重新打开项目均沿用。
- 颜色/描边在预览中的换算：`fontSize * (舞台高 / 1080)`（移动端按 760 基准放大以保证可读）；`marginV`、`outlineWidth`、底框内边距与圆角同步缩放；阴影按字号比例；`maxWidth` 以舞台宽度百分比限制；`lineHeight` 直传。
- 移动端：控件单列，预览在前；隐藏右下角「样式实时渲染」胶囊避免与字幕重叠。

### 4.4 `#/burn` 烧录
- 前置检查：无项目 → 引导（导入素材 / 打开工作台）；有媒体无字幕 → 引导去工作台；**仅音频** → 琥珀警告面板「当前素材仅含音频，无法烧录」+ 去导出字幕 / 更换为视频素材（已用「深夜电台」验证）；有视频 + 有字幕 → 表单 + 概览。
- 输出设置：输出文件名（默认 `<素材名>_字幕版`，后缀 `.mp4` 固定显示）；保存位置提示（`health.paths.videosDir`）；CRF 滑块 16–28（读数 + 高画质/均衡/较小体积/小体积）；编码预设 快速/均衡/高压缩（fast/medium/slow）；预计耗时（按预设与时长估算，随 CRF/预设联动）；开始烧录。
- 概览卡：场景缩略图 + 实时字幕样式（mini 舞台）、项目名、素材、时长、分辨率、字幕数、样式摘要（字体/字号/位置/描边/底框）、输出规格、本地处理说明；「修改样式」链接。
- 进度：琥珀主题卡（阶段步进 准备素材 → 烧录字幕 → 封装输出、百分比、已用时、动态消息、当前输出文件名/目录、取消按钮）；关闭页面/切走再回来仍显示进度（任务状态在全局，轮询不中断）；取消 → `POST /api/job/cancel`；完成后结果卡。
- 结果：成功徽标、文件名、绝对路径、大小、CRF/预设，[打开成片 / 打开所在文件夹 / 再烧录一次 / 分享（仅 `capabilities.share`）]；打开通过 `POST /api/system/open`，分享通过 `POST /api/system/share`；演示模式以 toast 模拟打开并显示路径；失败显示错误卡（重试 / 改为导出 / 返回工作台）；结果持久化到 `lastBurn`，重开应用仍可见（项目匹配时）。
- 移动端：概览卡置顶，表单/进度/结果在下；按钮整行。

### 4.5 `#/export` 导出
- 格式卡：SRT / VTT / ASS / TXT / LRC（扩展名、中文名、说明；选中薄荷描边 + 对勾）；无字幕时引导去工作台。
- 选项（随项目持久化）：文件名称（后缀随格式）、字幕标题（VTT NOTE / ASS Title / LRC ti）、TXT 包含时间戳（仅在 TXT 时可勾选，其它格式点击给出说明）、标注说话人（`S1: ` 前缀，五种格式均生效）；导出位置提示；[导出 XX 文件] [复制纯文本]。
- 右侧实时预览（本地生成，**不调用后端**）：`mono` 代码块按格式着色（时间码薄荷、序号灰、ASS 键名琥珀、注释暗）；文件名、字幕数、行数、UTF-8 字节数随输入实时更新；复制使用 `navigator.clipboard`，失败回退 `execCommand('copy')`，toast 确认（已实测成功）。
- 本地构建规则：SRT `HH:MM:SS,mmm`；VTT `WEBVTT` + NOTE 标题 + `HH:MM:SS.mmm` + 序号；TXT 纯文本逐行（可选 `[mm:ss]` 前缀、说话人前缀）；LRC `[ti:标题]` + `[mm:ss.xx]`；ASS 输出完整 `[Script Info]` / `[V4+ Styles]`（1920×1080、文本/描边/底框/阴影/对齐/边距/行高/粗体/字体映射）/ `[Events]`，底框用 BorderStyle=3 + 透明度，`\N` 换行。**注意**：ASS 预览为前端镜像实现，最终文件由后端生成；两者字段语义一致，但后端可能按实际视频分辨率换算 PlayRes。
- 导出：`POST /api/export` → 轮询 `/api/job?id=`（300–400ms；任务同步完成仍统一走 job）→ 结果写入「最近导出」（最多 10 条，含格式、文件名、路径、大小、时间，可打开文件/文件夹）+ 成功条 + toast（带打开文件夹动作）；按钮运行态；失败/取消 toast 并恢复按钮。
- 最近导出：演示模式预置 2 条；真实模式记录本地导出历史；空态说明；移动端隐藏大小/时间列，预览置顶。
- TXT 时间戳/说话人/格式切换、ASS/LRC 输出、复制、导出落盘均已通过脚本验证。

### 4.6 `#/models` 模型中心
- 页头：说明本地/隐私 + 刷新状态；**Qwen 内置英雄卡**（琥珀主题：Qwen3.5-0.8B、随安装包内置、本地 CPU 推理、文本不出设备、约 755 MB、无额外下载；右侧「已就绪 / 当前不可用」环 + 状态）；**存储卡**（按模型大小的分段条、已下载 N/3、模型占用、可用空间、Qwen 内置说明；占用优先取 `storage.modelsBytes`，当 API 返回 0 时回退为已下载模型 `sizeBytes` 之和——真实宿主 dev 实例曾返回 0，已兼容）。
- **下载管理**：空闲态（当前无下载 + 默认源说明 + 状态已同步）；进行中显示每项名称、下载/校验阶段、进度条、百分比、取消；随 `/api/models` 轮询刷新。真实模式在存在 downloading/verifying 时每 ~420ms 拉取；演示模式由本地模拟器推进。
- 模型卡（SenseVoice Small 主模型/推荐、Paraformer 中文、Whisper Base 多语种）：图标、标签、默认徽标、名称、副标题、描述、语言 chips、体积、来源、状态区：
  - missing：下载模型按钮（含体积）→ `POST /api/models/download`，进入轮询；
  - downloading：进度条 + 已下载/总量 + 取消（`POST /api/models/cancel`）；
  - verifying：校验中文案 + 进度；
  - ready：已下载 + 设为默认 / 当前默认 + 删除（确认弹层 → `POST /api/models/remove`；演示模式先取消定时器）；
  - error：错误文案 + 重试下载 + 忽略（`?demoFail=1` 可触发首次下载失败再重试）。
  - 设为默认：本地偏好（`prefs.defaultModel`），因为 API 未提供 set-default；优先于 `health.defaultModelId` 与 `models[].default`，并用于转写条与新建项目；删除默认模型时自动清除偏好并回退到其它 ready 模型。
  - 下载完成 toast；若此前点击过「下载并开始识别」（`S.autoTranscribe`），完成后自动开始转写。
- 底部 3 条说明（下载校验、识别引擎、Qwen 校对）；加载骨架；获取模型失败错误条 + 重试；刷新手动 toast。
- 移动端：Qwen/存储单列、下载管理全宽、模型卡单列、刷新按钮不拉伸。

### 4.7 `#/settings` 设置
- 应用信息：品牌卡（标记 + WeiweiSub + 标语 + 版本 chip）；版本、平台（Windows/WebView2 或 Android/WebView）、运行模式（本机服务 / 演示模式 / 演示模式（未连接本机服务））、界面主题、FFmpeg（短版本）、录音能力。
- 模型与 AI：默认识别模型自定义下拉（仅 ready；调用本地偏好）；Qwen 状态行（随包内置 + 已就绪 / 当前设备暂不支持）；模型中心链接。
- 数据与隐私：localStorage 范围说明、3 条隐私要点、「清除本地数据」（确认弹层：仅清 localStorage 项目/样式/导出记录/偏好；不删模型与导出文件；演示模式重置后恢复初始数据；确认后 `location.reload()`）。
- 键盘快捷键：10 行键帽（Space、←/→、↑/↓、Enter、S、M、Delete、Ctrl/⌘+Z、Ctrl/⌘+Y、Esc），并说明输入框内规则。
- 存储与路径：数据/模型/媒体/导出/视频目录（来自 `health.paths`），逐项复制按钮（toast）；缺失时提示。
- 界面主题：午夜墨色预览块 + 5 个色板（午夜墨/面板/薄荷/长春花/琥珀）+ 仅深色说明。
- 关于与开源许可：sherpa-onnx（Apache-2.0）、ONNX Runtime（MIT）、Qwen3.5-0.8B（Apache-2.0）、FFmpeg（LGPL-2.1+/GPL，以随包构建为准）、Silero VAD（MIT）、WebView2 / Android WebView；完整许可随安装包说明。
- 页脚：标记 + 标语 + 本地离线运行 + 版本。

---

## 5. 演示模式（Demo Mode）

### 5.1 进入方式
| 方式 | 行为 |
| --- | --- |
| `?demo=1` | 强制演示模式；不请求任何 API；标题栏/移动顶栏显示「演示模式」胶囊；不显示连接警告条 |
| 无 `?demo` 且 `GET /api/health` 失败（超时 3.8s / 非 2xx / 网络错误） | **自动回退**演示模式，`window.WEIWEI_DEMO = true`，`body.is-fallback`；主视图上方出现琥珀提示条「未检测到本机服务，已自动切换到演示模式」+ [重试连接] [查看原因]；「查看原因」打开离线屏 |
| `?offline=1` | 直接显示全屏离线说明屏（不先请求 health）；[重试连接] 成功则去掉 offline/demo 参数并重载进入真实模式；失败 toast + 更新技术细节；[继续使用演示模式] 关闭离线屏（演示数据已在背后就绪） |
| `?empty=1`（配合 demo 或真实模式） | 演示模式不预置项目与导出记录，用于空态截图/首次使用体验（模型仍为演示数据） |
| `?demoFail=1`（配合 demo） | 下一次模型下载在约 54% 时模拟失败 → 错误态 + 重试；重试后成功 |

`window.WEIWEI_DEMO`：`true`（演示/回退/离线预览）或 `false`（真实模式）。`window.__WEIWEI_BOOT__`/`__weiwei` 仅用于宿主提示，不决定模式。

### 5.2 演示数据
- **项目 1（当前）**：`城市漫游 · 第 12 期`，1920×1080 / 64.8s / 10 条中文字幕（S1），选中第 1 条，播放头在 00:00.80；`经典白字` 样式；演示场景；含 3 处典型 ASR 错别字/漏标点（`收十书架`→`收拾书架`、`年青时`→`年轻时`、第 9 条补句号），供 Qwen 校对演示。
- **项目 2**：`周末厨房 · 葱油拌面`（视频，5 条，`清爽青柠`，厨房暖光 CSS 场景）。
- **项目 3**：`深夜电台 · 第 11 期`（音频，6 条，`电影暗金`，环形声波音频舞台；用于音频-only 烧录拦截图）。
- 波形：按字幕区间确定性合成「语音包络」峰值（420 桶），转写/重新识别后重新生成；真实模式从 `POST /api/media/waveform` 获取，失败时回退同款合成波形。
- 模型：SenseVoice（ready、默认）、Paraformer（missing）、Whisper Base（missing）；Qwen 内置 ready；`storage` 模拟 128 GB 可用。模型下载通过前端模拟器（0→92% 下载、92–100% 校验、完成；下载管理/卡片/侧栏/存储同步更新；已下载状态写入 localStorage）。
- 最近导出：预置 SRT 与 TXT 两条记录。
- 导入/录音：演示模式「导入音视频」返回 `夜晚的便利店_片段.mp4`（34.2s 视频），创建新项目（空字幕 → 识别后生成 6 条「便利店」字幕并使用同一夜景场景）；「开始录音」弹出自绘录音模态（计时 + 波形条），停止后生成音频项目并进入工作台，识别后生成同组字幕（按录音时长裁剪）。`?empty=1` 下也能完整走通。
- 任务模拟：转写 ~4.3s（extract→vad→asr→merge，动态消息）；校对 ~2.8s（prepare→correct→done）；烧录 ~5.6s（prepare→burn→done，输出 `videosDir\<名>.mp4`）；导出 ~0.9s；模型下载 ~4–5s。全部通过 `demoApi` 返回 jobId 并复用统一 `/api/job` 轮询路径，因此真实/演示走同一套 UI 状态机。
- 自动保存/项目/样式/导出选项/偏好/最近导出一律写入演示命名空间 `weiwei.demo.v1.*`；真实模式为 `weiwei.v1.*`，互不污染。演示模式清空数据后刷新即恢复初始演示项目。

### 5.3 演示模式已验证的关键流程（无控制台错误）
- 首页 → 导入素材（含 `?empty=1`）→ 新项目 → 开始识别（模拟）→ 6 条字幕 → 关闭/重开。
- 工作室：播放/暂停（rAF 模拟）、进度条 seek、波形点击/拖动（指针事件）、选条定位、空格播放、↑↓ 切条、S 拆分、M 合并、Delete 删除 + Ctrl+Z 撤销、−/+ 50ms、时间输入、文本输入实时同步预览/行文本、添加字幕并聚焦、重命名项目、AI 校对全流程（进度 → 对照 → 应用 3 处 → 撤销 banner/徽标）、重新识别（确认 → 进度 → 高亮重置）。
- 样式：预设（电影暗金）、字号滑块（46→60）、文字色板、保存；切回工作室确认预览与持久化一致（宋体、60px、#EAFFF5）。
- 模型：下载 Paraformer（0→68%→校验→ready，存储/下载管理/卡片同步）、取消、失败重试（`?demoFail=1` 代码路径）、设为默认、删除确认。
- 导出：SRT 导出 → 最近导出 + 成功条 + toast；切换 TXT、勾选时间戳/说话人、预览变 `[00:00] S1: …`；ASS/LRC 输出；复制纯文本（toast 成功）；格式切换后时间戳项禁用态。
- 烧录：表单 → 进度 → 结果（打开/文件夹/再烧录）、CRF/预设联动、音频-only 拦截、错误/取消分支。
- 离线屏重试、自动回退提示条、清空数据确认、移动端抽屉与底部导航、AI 对照移动端 sheet。

---

## 6. 真实模式与 API 对接

### 6.1 使用的接口（全部相对路径）
`GET /api/health`（启动探测，3.8s 超时）· `GET /api/models` · `POST /api/models/download` · `POST /api/models/cancel` · `POST /api/models/remove` · `POST /api/media/pick`（长超时 10 分钟；`{ok:false,cancelled:true}` 静默） · `POST /api/media/waveform`（buckets 420） · `POST /api/transcribe` · `POST /api/llm/correct` · `POST /api/burn` · `POST /api/export` · `GET /api/job?id=`（400ms 轮询；导出 320ms） · `POST /api/job/cancel` · `POST /api/system/open` · `POST /api/system/share` · `POST /api/record/start` · `POST /api/record/stop` · `GET /media?path=<encodeURIComponent>`（视频/音频源） · `POST /api/window/action`（宿主回退）。
未调用：`/api/project`（项目持久化走 localStorage + 任务恢复键；按架构文档为可选项）、`/api/quit`（关闭由 `/api/window/action` 或 `__weiwei.win('close')` 完成）、`/api/jobs`、`/api/file`、`/api/media/inspect`（可选；UI 不需要，因为 pick 已返回 media）。

### 6.2 错误与任务状态
- 统一 `fetch` 封装：非 2xx / `{ok:false}` → `ApiError(message, code, status)`；网络错误 → 「无法连接本机服务，请确认 WeiweiSub 已启动」；超时 → 「本机服务响应超时」；`cancelled` 标记静默处理；health 探测失败触发演示回退。
- 所有用户触发的动作都有 try/catch + 中文 toast；不会因单个接口失败白屏；初始化失败提供兜底错误卡。
- 任务轮询：统一 `pollTranscribe / pollCorrect / pollBurn / pollExport`，每次 400ms（导出 320ms）；连续 4 次轮询失败后报错；`state: done|error|cancelled` 分流；取消先 POST `/api/job/cancel`，等待轮询看到 `cancelled`；`cancelling` 期间按钮禁用显示「正在取消…」。
- **后台恢复**：真实模式把运行中任务（jobId / projectId / 目标名 / 最近 job 快照）写入 `weiwei.v1.pending`；启动时 `restorePending()` 恢复轮询，并在工作室自动打开进度模态（转写/校对）或烧录页显示进度；完成/失败/取消后清除。切走页面（SPA 内）时轮询持续，模态关闭但进度保留；完成时若不在对应页面，通过 toast 提示并在返回时呈现结果（转写直接写入项目；校对保留待查看 banner；烧录结果持久化；导出写入最近列表）。
- 取消/失败/无语音/项目被删等边界均有分支处理。

### 6.3 与 API 契约的差异 / 兼容处理（供后端与验收参考）
1. **`storage.modelsBytes` 可能为 0**（真实宿主 dev 实例在 3 个模型 ready 时返回 0）：UI 取 `max(ready 模型 sizeBytes 之和, storage.modelsBytes)`；模型页/侧栏/存储卡均正确显示占用。建议后端补算；不阻塞。
2. **`ffmpeg.version` 为长字符串**（如 `7.1-essentials_build-www.gyan.dev`）：首页胶囊与设置页仅显示前导版本号 `7.1`；不改变 API。
3. **设为默认模型**：API 未定义设置默认的接口，UI 以 `prefs.defaultModel` 本地偏好实现，优先于 `health.defaultModelId` / `models[].default`；转写请求始终显式携带 `modelId`，因此不影响后端行为。删除默认模型时清除偏好并回退。
4. **窗口控制**：`POST /api/window/action {action}` 为 windows-app 追加接口（`minimize|maximize|restore|close|toggleMaximize|drag`）；优先走 `window.__weiwei.win(action)`；移动端不显示窗口按钮。Android 无需实现。
5. **ASS 预览**：导出页的 ASS 代码块为前端镜像（用于即时预览/复制），`POST /api/export` 仍把 `style` 交给后端生成最终文件；后端可能按真实分辨率换算 PlayRes，属预期差异。
6. **`/api/media/pick` 超时**：10 分钟，适配原生文件对话框；取消静默。
7. **旧任务恢复**：依赖 `/api/job?id=` 在应用重载后仍可查询；若后端不支持跨重载查询，轮询失败 4 次后自动降级报错并清理 pending，不崩溃。
8. **`/api/models` 下载状态**：通过轮询 `/api/models` 的 `state/progress/downloaded` 驱动；不使用 `download` jobId 的 `/api/job`（符合「下载状态体现在 /api/models」的契约）。若后端在 POST 后延迟写入状态，UI 会 650ms 后补拉一次并自动开始轮询。
9. **`/api/file`**：未使用；复制/预览均为本地生成，避免 exportsDir 之外路径 403 与跨端差异。
10. **`capabilities.record`**：false 时隐藏首页/引导页录音入口；真实录音 `POST /api/record/start` 失败（501/无麦克风）时 toast 报错，不打开模态。

### 6.4 真实模式联调记录（2026-12-18）
> 说明：Windows 宿主在联调期间由 windows-app 多次重启/换端口（38765 → 38767 → 38768），最终时刻部分深链路被宿主下线打断；以下区分「已实测」与「待最终复测」，不夸大验证范围。

**已在真实宿主 / 真实 API 上实测**
- `GET /api/health`、`GET /api/models`：真实模式启动成功，无演示胶囊、`window.WEIWEI_DEMO === false`；`body.platform-windows`；首页空态、模型/存储渲染正常（Lead 亦在 `lead-win-real-home.png` 验证）。演示/真实互不串数据。
- 真实模型页：3/3 模型 ready；模型占用显示 **598 MB**（按 3 个 ready 模型 `sizeBytes` 汇总，`storage.modelsBytes` 为 0 时回退生效）、可用 186 GB；下载管理空闲；Qwen 已就绪。
- 真实媒体链路（用 `tests/media/sample_zh.mp4` 预置项目，经由本地静态+API 代理连接真实宿主）：`<video>` 经 `/media?path=…` 加载成功（`rreadyState=4`、`duration=16.776s`、`1280×720`、无错误）；`/api/media/waveform` 返回并渲染（`aria-valuemax=16780`）；舞台错误态未触发；真实项目标题/素材/时长/自动保存/最近项目正常。
- 真实转写：从 UI 点击「开始识别」→ `POST /api/transcribe` 成功 → 进度模态出现（`正在加载识别模型… 16%`，SenseVoice 首次加载较慢）→ 宿主日志显示任务实际完成（`transcribe done: cues=3, elapsed≈16.2s`，如 `tr_828a3886`）。期间发现并修复：识别完成时未立即持久化 cues（曾导致任务完成后立刻关页丢结果）；现 `finishTranscribe` 会 `autosave(true)` 立即写入项目与 `currentProjectId`。真实任务恢复（`pending` → 重启后轮询）代码路径已实现，但未能在宿主稳定窗口内完成端到端复测。
- 自动回退：联调中代理后端返回 502 时，UI 按设计自动进入演示模式并显示「未检测到本机服务」提示条（`body.is-demo.is-fallback`），无 JS 异常——真实故障场景下的回退行为得到一次真实触发验证。
- `POST /api/media/inspect` 对 `tests/media/sample_zh.mp4` 返回 1280×720 / 16.78s / 750,181 B，与文件一致。

**待最终复测（宿主稳定在线时）**
- 真实识别完成后的 cues 落地/编辑/撤销；真实 AI 校对（Qwen 约 60–90s，重点看进度/取消/恢复与对照应用）；真实导出落盘 + 最近导出（`/api/export` → `/api/file` 可选核对）；真实烧录（FFmpeg）与取消；真实录音（需麦克风权限）。这些路径的 UI 状态机与演示模式共用，演示模式下已全量验证；真实 API 调用、轮询、取消、错误与 `outputName` 传参均按 API.md 实现。
- 宿主静态目录请整体同步 `web/`：Lead 的真实模式截图（`lead-win-real-home.png`）显示的是旧一轮 `dist`（FFmpeg 长版本、占用 0 B、Hero 场景缺失）。当前 `web/` 已修复前两项并同步至 `windows/dist/app/web`（23:15 之后仍有 Android 外壳与音频播放按钮等小改动，需再同步一次），Hero/场景已加入渐变兜底并依赖 `web/assets/demo-scene.svg` 完整复制；重启宿主后刷新即可看到夜景。

- 已知限制：本机无真实文件选择自动化（原生对话框）；录制需麦克风；真实 Qwen 校对较慢（约 60–90s），进度模态每 250ms 刷新、每 400ms 轮询且不限制时长；占位/错误态均有兜底。

---

## 7. 本地持久化键

| 键 | 模式 | 内容 |
| --- | --- | --- |
| `weiwei.v1.*` / `weiwei.demo.v1.*` | 真实 / 演示（互不污染） | 前缀由模式决定 |
| `projects` | 两种 | 完整项目数组（最多 8 个，含 media/cues/style/peaks/cover/modelId/language/updatedAt） |
| `currentProjectId` | 两种 | 当前项目 id |
| `style` | 两种 | 最近使用样式（无项目时也保存） |
| `exports` | 两种 | 最近导出（最多 10 条） |
| `exportOpts` | 两种 | 导出格式/时间戳/说话人/标题/文件名/projectId |
| `burnOpts` | 两种 | CRF/预设/输出名/projectId |
| `prefs` | 两种 | `defaultModel` / `volume` / `language` |
| `models` | 仅演示 | 演示模型下载状态（ready 等） |
| `lastBurn` | 两种 | 最近烧录结果（带 projectId，仅同项目展示） |
| `pending` | 仅真实 | 运行中 job 恢复信息 |
| `weiwei.demo.v1.projects` 等 | 演示 | 清空后刷新恢复初始演示；真实模式清除后回到空态 |

- 数据重置只删除当前模式命名空间；不动模型文件、媒体与导出文件。
- `localStorage` 异常（隐私模式/配额）被 try/catch 包裹，不阻塞界面；写入失败时仅丢失草稿持久化。

---

## 8. 键盘快捷键（工作室）

| 按键 | 行为 |
| --- | --- |
| `Space` | 播放 / 暂停（焦点在按钮/链接/输入框时保留原生行为；鼠标点击动作按钮后自动失焦以让空格可用） |
| `←` / `→` | 后退 / 前进 1 秒 |
| `↑` / `↓` | 上一条 / 下一条字幕（定位播放头） |
| `Enter` | 焦点在字幕行：选中并聚焦编辑；否则编辑选中字幕（无选中时选第一条） |
| `S` | 在播放头处拆分选中字幕（不在范围内则取中点） |
| `M` | 与下一条合并 |
| `Delete` / `Backspace` | 删除选中字幕（toast 带撤销） |
| `Ctrl/⌘ + Z` | 字幕级撤销（输入框内同样生效；文本修改按输入批次合并） |
| `Ctrl/⌘ + Y` 或 `Ctrl/⌘ + Shift + Z` | 重做 |
| `Esc` | 关闭菜单/弹层/抽屉；输入框内退出编辑 |
| 波形聚焦时 `←/→/Home/End` | 播放头 ±500ms / 首尾 |
| 输入框内 | 空格与方向键用于文本编辑；原生上下键在时间输入中用于数值/滑块 |

需求方列出的全部快捷键均已实现；按钮、下拉、菜单、模态均支持键盘操作与焦点恢复。

---

## 9. 无障碍与健壮性
- 语义角色：`nav`/`main`/`aside`/`dialog`（`aria-modal`、`aria-labelledby`）/`role=menu` + `menuitem` / `listbox` + `option` / `switch` / `checkbox` / `slider` / `status` / `alert`；所有图标按钮有 `aria-label`，装饰图标 `aria-hidden`；弹出层与抽屉支持 `Esc`；遮罩点击关闭（非破坏性）；模态打开时聚焦主操作，关闭后尽量恢复焦点。
- 焦点环：`:focus-visible` 薄荷 2px；输入框/滑块/色板有独立聚焦样式；滚动容器可键盘滚动。
- 不会出现原生 `alert/confirm/prompt`；全部走自绘组件。
- 无横向滚动：1440 与 390 下各页 `scrollWidth === viewport`（移动端逐页实测）；Cue 列表与预览代码是仅有的内部纵向滚动区。
- 长文本：标题/文件名/路径省略号或换行；字幕文本自动换行、最多行数截断 + 完整编辑区。
- 媒体加载失败：舞台错误层（说明 + 重新加载），不崩溃；波形获取失败回退合成波形；任务状态获取失败重试 4 次后报错；接口超时/取消/非 JSON 响应统一处理。
- 多标签/刷新：真实模式 pending 恢复；演示模式任务不跨刷新（模拟任务），刷新后回到已保存草稿。
- 移动端安全区：tabbar/内容底部 `env(safe-area-inset-bottom)`；`100dvh` 适配地址栏变化。
- 无外部依赖/分析/追踪/网络请求（除本机 API 与模型下载由后端发起）；静态审计：`web/` 中除 SVG 的 `xmlns` 外无 `http(s)://`，无 `@import`、Google Fonts、CDN、外部图片；无 `eval`；仅使用系统字体。

---

## 10. 测试与截图

### 10.1 测试方式
- 静态服务：`python -m http.server 8799 --directory weiweiSub/web`（或仓库根 `python -m http.server`），访问 `http://127.0.0.1:8799/?demo=1`。
- 浏览器校验：Chrome 140 + CDP（Node 24 脚本，无第三方依赖）设置精确视口 1440×900 / 390×844、清空 localStorage 后逐流程执行并截图；采集 `Runtime.exceptionThrown`、`console.error`、`Log.entryAdded`；核对 `scrollWidth`、弹层数量、状态文案、DOM 值。
- 真实 API：Windows 宿主 `127.0.0.1:38765` + 本地静态/代理（8800）验证 health/models；直接调用 `/api/media/inspect`。
- 静态审计：`grep` 扫描外链/CDN/`@import`；`node --check` 校验 `app.js` / `demo.js`。

### 10.2 已执行的功能断言（演示模式）
- 工作室：选条定位（`00:10`/`00:10.40`）、播放（1.3s 后 `00:02`，`aria-valuenow=2272`）、暂停、进度条 seek（`00:20` + 字幕切换）、选第 5 条（`00:22` + 叠加文案）、空格播放、拆分（10→11，按比例分字）、合并（11→10）、删除（10→9，toast）、Ctrl+Z（→10，选中恢复）、−/+ 50ms（`00:10.40`→`00:10.45`）、文本输入（行/预览同步，保存中→已保存）、添加（→11，聚焦 `cue-text`）、重命名（标题栏/页头/localStorage 一致）、AI 校对（进度 31%→对照 3 处→应用后 3 个徽标 + banner + toast→撤销路径）、重新识别（确认 → 进度 52% 两步 → 完成 10 条）。
- 样式：预设「电影暗金」（Songti 栈、`rgb(246,231,200)`、摘要与 localStorage `font:serif`）、字号 60（预览 19.78px、摘要 60px）、色板 `#EAFFF5`、保存（toast + 项目/全局样式持久化）、切回工作室样式生效（17.76px 宋体金色）。
- 模型：下载 68% 进度、取消、完成（3/3，下载管理回到空闲）；`?demoFail=1` 错误/重试分支。
- 导出：SRT 导出（最近 3 条 + 成功条 + toast + 文件大小）、切换 TXT（时间戳项启用）、勾选时间戳/说话人（`[00:00] S1: …`）、ASS 样式行（`Microsoft YaHei,46,...&H00120D0B,...`）、LRC、复制成功。
- 烧录：进度 47%（`正在烧录字幕 43%` 已对齐为同一进度）、结果文件 `城市漫游_第12期_字幕版.mp4` / 78.2 MB / 按钮组正确；音频-only 警告与操作；错误态/取消路径。
- 移动端：390 下各页 `scrollWidth=390`；工作室最大滚动后编辑器底 727 < tab 顶 784；AI 对照 sheet 宽度 370；抽屉/底栏/顶栏正常。
- 空态/离线/回退：`?empty=1` 首页/工作室空态；`?offline=1` 离线屏；无 demo 参数自动回退 + 提示条（仅预期的 `/api/health` 404 网络日志，无 JS 异常）。
- 识别持久化：识别完成后 `stored=10`、`已自动保存`；页面刷新后仍为 `#/studio`、10 条字幕、首条文本正确、无残留模态（已实测）。
- Android 外壳：1280×800 视口下 `platform-windows` 显示标题栏/侧栏；切到 `platform-android` 后标题栏/侧栏隐藏、移动顶栏与底部 tab 显示、无横向溢出（已实测）。

### 10.3 截图清单（`docs/screenshots/`）
**桌面 1440×900**
- `ui-home-1440.png` — 工作台（Hero、最近项目、就绪胶囊）
- `ui-home-empty-1440.png` — 工作台空态（`?empty=1`）
- `ui-studio-1440.png` — 字幕工作台（预览/播放条/波形/字幕列表/编辑器）
- `ui-studio-empty-1440.png` — 工作室引导态（无媒体，含模型/语言/开始识别）
- `ui-studio-ai-review-1440.png` — Qwen 校对对照（3 处修改高亮）
- `ui-studio-ai-applied-1440.png` — 应用校对后（AI 徽标、banner、波形琥珀块、toast 撤销）
- `ui-studio-transcribe-1440.png` — 识别进度模态（阶段/百分比/取消）
- `ui-studio-transcribed-1440.png` — 识别完成（10 条 + toast）
- `ui-studio-audio-1440.png` — 音频项目舞台（深夜电台）
- `ui-style-1440.png` — 字幕样式（实时预览、预设、参数面板）
- `ui-burn-1440.png` — 烧录表单 + 概览
- `ui-burn-progress-1440.png` — 烧录进度
- `ui-burn-result-1440.png` — 烧录结果
- `ui-burn-audio-1440.png` — 音频-only 烧录拦截
- `ui-export-1440.png` — 导出（格式/选项/实时 SRT 预览）
- `ui-export-done-1440.png` — 导出成功（成功条 + 最近导出 + toast）
- `ui-models-1440.png` — 模型中心
- `ui-models-downloading-1440.png` — 模型下载中（下载管理 + 进度）
- `ui-models-ready-1440.png` — 下载完成（3/3）
- `ui-settings-1440.png` — 设置
- `ui-offline-1440.png` — 离线/后端不可用屏
- `ui-fallback-1440.png` — health 失败自动回退演示模式 + 提示条

**移动 390×844**
- `ui-home-390.png`、`ui-studio-390.png`、`ui-studio-cues-390.png`、`ui-ai-review-390.png`、`ui-style-390.png`、`ui-models-390.png`、`ui-models-cards-390.png`、`ui-export-390.png`、`ui-burn-390.png`、`ui-settings-390.png`、`ui-drawer-390.png`

> 另有 Lead / 其它成员产出的 `lead-*.png`、`lead-win-real-home.png` 等保留在目录中，未改动。

---

## 11. 交接与后续建议
1. **宿主打包**：复制 `web/` 时保留 `assets/` 全部 5 个文件；Windows `dist/app/web` 与 Android `assets/web` 均按此同步。若采用压缩/内嵌资源，需保证 `assets/demo-scene.svg`、`assets/grain.png` 可访问（否则 Hero/场景退化为渐变，不影响功能）。
2. **真实链路复测**：在宿主在线时走一次「导入 → 识别（约 10s）→ AI 校对（60–90s，观察进度与取消）→ 样式 → 烧录 → 导出」，重点确认：`/media` Range 播放、`/api/media/waveform` 峰值、`/api/transcribe` 的 stage/progress 文案、`/api/llm/correct` 长时间的取消与恢复、`/api/export` 的 `outputName` 与后端返回文件名一致、`/api/burn` 大文件进度与取消。
3. **可选增强**（本次未做，避免偏离契约）：命令面板/全局搜索、多选字幕、样式预设自定义保存、波形缩放、拖拽导入（WebView 内文件拖放跨端不可靠）、字幕说话人编辑 UI（当前仅展示/导出已存在的 `speaker`）。
4. **已知取舍**：项目与导出记录持久化在 localStorage（按任务要求）；API 的 `/api/project` 未接入；模型默认偏好为本地设置；ASS 预览为前端镜像。
5. **致谢**：字体全部来自系统；场景为自绘 SVG；图标为自绘内联 symbol；无第三方前端库。

---

---

## 12. v1.1 存储与路径设置（2026-12-19）

> 对应后端 [API.md §7](API.md)，实现 `windows-app` + `web-ui`；Windows v1.1.0。Android 仅只读展示。

### 12.1 新增状态与数据流
- `S.storageSettings`：`GET /api/settings` 的 `{storage, defaults}`；进入 `#/settings` 或应用启动后（当 `capabilities.customPaths === true`）加载。
- `currentStorage()`：统一读取实时存储快照；变更成功后用 POST 返回的 `storage` 更新，并重新拉取 `/api/models`、`/api/health`，刷新首页/模型中心/侧栏。
- 低空间判定：`storage.warnings`（后端按 < 8 GiB 生成，每个目标一条）+ 行内 `freeBytes < lowSpaceThresholdBytes`；`warnings` 也驱动首页横幅、侧栏状态、模型中心横幅与推荐迁移入口。
- 手动输入兜底：`/api/system/pick-folder` 在无头/失败时返回 501/错误 → 自动打开自绘 `openManualPathPicker(key)`；客户端校验绝对路径（盘符或 UNC），后端仍做完整校验。
- 存储变更对话框（`S.storageFlow`）：`change` / `restore` / `migrateAll` 三种；显示旧→新路径、空间、迁移估算、迁移复选框（录音不可迁移）；提交 `POST /api/settings/storage`（`timeout: 1800000`，迁移可能跨盘拷贝 600MB+）；错误按 `code` 分类：`busy`、`insufficient_space`（显示 needed/free）、`not_writable`、`inside_install`、`overlap`、`locked`、`migrate_failed` 等，错误在模态内就地展示，不关闭对话框、不改动行状态。
- 成功行为：toast/成功条（含 `migrated.models/exports/videos/movedBytes`）、重映射 `localStorage` 最近导出路径（旧前缀→新前缀）、刷新模型默认值（`migrate=false` 时旧模型不可见，提示已展示）、更新首页横幅/侧栏。
- 模型中心：存储卡显示 `modelsDir` + 所在盘可用空间；`lowSpace`/`warning` 时出现警告条与「更改模型目录」；下载 409 `insufficient_space` → 专用「存储空间不足」弹窗（本次需要/当前可用/更换模型目录），不产生死任务。
- 首页横幅：`warnings` 存在时显示可关闭横幅（`C: 可用仅 X GB · 模型/录音/导出/视频仍在 C:，建议迁移到 D:\WeiweiSub`），[去迁移] → 设置存储区，[稍后] 当天不再提示（按警告签名存 localStorage，警告变化后重新出现）。
- Android / 回退：`capabilities.customPaths !== true` 或 `/api/settings` 获取失败时，渲染 `health.paths` 只读列表 + 说明，不请求 `/api/settings`、不显示更改按钮；错误时可重试。
- 演示模式：`demoStorageSnapshot()` / `demoApplyStorage()` 模拟 C: 低空间（4.8GB）、D:\WeiweiSub 推荐、自绘选择位置（推荐/独立/备用/默认 + 手动输入）、迁移/仅更改/恢复默认/迁移全部/空间不足/下载 409 等；`?demo=1` 可完整交互，截图见下。

### 12.2 截图（v1.1 新增/更新）
- `ui-settings-storage-1440.png` — 设置页存储管理（低空间警告、四项路径、空间/占用、固定项、手动输入）
- `ui-storage-picker-1440.png` — 自绘文件夹选择（推荐位置/备用/默认/手动输入）
- `ui-storage-confirm-1440.png` — 确认更改 + 迁移复选框（旧→新、空间、迁移说明）
- `ui-storage-nomigrate-1440.png` — 仅更改位置（不迁移）
- `ui-storage-migrated-1440.png`、`ui-settings-migrated-1440.png` — 迁移后自定义标记、恢复默认、空间统计与警告减少
- `ui-settings-migrate-1440.png` — 迁移到推荐位置的确认弹窗
- `ui-storage-insufficient-1440.png`、`ui-models-lowspace-1440.png` — 模型下载空间不足弹窗 / 模型中心低空间
- `ui-storage-advice-1440.png` — 存储建议
- `ui-home-1440.png` — 首页低空间横幅（更新）
- `ui-storage-390.png`、`ui-settings-storage-390.png` — 移动端（无横向溢出）
- 真实后端：`ui-storage-real-success-1440.png`、`ui-storage-real-error-1440.png`、`win-v11-storage-settings.png`、`win-v11-storage-migrate-modal.png`、`win-v11-storage-migrate-error.png`、`lead-real-storage-settings.png`
- 原有 `ui-*` 截图已按 v1.1 版本号/首页横幅/设置页更新（`ui-home-1440`、`ui-settings-1440`、`ui-models-1440`、`ui-settings-390` 等）。

### 12.3 已验证（演示 + 真实）
- 演示：存储管理渲染、低空间横幅、选择位置→确认→迁移/仅更改/恢复默认/迁移全部、迁移后警告消失、模型中心路径切换、下载 insufficient_space 弹窗、空间不足/失败分支、移动端布局；0 JS 异常、0 外链。
- 真实（Windows 1.1 后端，38772/38774）：`/api/settings` 警告与建议渲染；headless pick-folder 501 → 手动路径 → 确认 → 真实 POST（`exportsDir` 迁移）成功，warning 2→1、行变「自定义」、恢复默认、toast/成功条；`not_writable` 错误就地展示（D:\ 根在沙箱不可写；用户桌面通常可写，且可选择其他目录/手动输入）。
- 未在真实 WebView2 窗口点击原生文件夹选择器（沙箱限制）；普通桌面验收项见 `ACCEPTANCE.md` E2.3。

---

### 12.4 v1.0.3 模型中心：移动端溢出、删除模型与同款图标（2026-12-19）

- **问题**：模型卡「来源」URL 很长；移动端 .model-grid 的 1fr 隐含 min-width:auto，.model-card/.mc-meta 未设 min-width:0，长 URL 把卡片/页面撑宽；.view 的 overflow-x:hidden 又裁掉右侧 → 「当前默认/设为默认」显示不全，删除垃圾桶图标被挤出屏幕。用户截图已确认；**不是缺少删除功能，而是被溢出遮挡**。
- **UI 修复**：移动端 .model-grid { grid-template-columns: minmax(0, 1fr) }；卡片/元信息/操作区/存储卡 min-width:0；名称、副标题、描述、错误文本 overflow-wrap:anywhere；来源改为 .mc-meta > span > .mc-meta-text（block，overflow:hidden; text-overflow:ellipsis; white-space:nowrap）真正显示省略号；移动端操作区 .mc-actions { flex:1 1 100%; justify-content:flex-start } 独占一行。
- **删除模型**：ready 卡片按钮由纯图标改为「🗑 删除模型」文字按钮（.mc-del-btn，danger ghost）；点击 openConfirm 弹窗「删除已下载的模型？」→ 取消 / 删除模型；确认后 POST /api/models/remove，清默认偏好、刷新模型；默认模型删除后卡片回到「下载模型」、默认徽标消失。项目/字幕不受影响；本地模型文件被删除，下次需重下。
- **图标**：Android 启动图标改为与 Windows 相同（windows/resources/app-256.png），由 android/scripts/gen_icons.py 生成 mipmap 与 108dp 自适应前景；非 UI 层，见 docs/ANDROID.md §11.5。
- **验证**：Android 11 模拟器 #view 横向无溢出（383=383，document 393）；删除按钮 x=103..185 可见；确认删除后 POST /api/models/remove -> 200、files/models/ 仅剩 silero_vad.onnx、toast「已删除 SenseVoice Small，释放 228 MB」。截图：android-v103-models-fixed.png、android-v103-models-deleted.png、android-v103-icon-appinfo.png、_wip-models-mobile-confirm.png（demo 确认弹窗）。
- **旧版提示**：1.0.2 的 .view 横向裁切且无横向滚动，删除按钮无法点到；请升级 1.0.3。

### 12.5 v1.0.4 字幕样式 WYSIWYG、预览代理与图标/目录（2026-12-20/21）

- **字号基准**：预览统一以 1080p 设计画布换算（fontPx = fontSize × stageH / 1080），不再在手机端用 760 参考（旧版预览比烧录大 42%）；stage 用 height:0 + padding-top 并随视频宽高比，兼容 Chrome 83 / ColorOS 老 WebView，竖屏 WYSIWYG。
- **libass 补偿**：libass 实际字号≈CSS 的 0.69×，ASS 字号乘 1.45（LIBASS_FONT_SCALE），预览 46px ↔ 成片 46px 等效；字号 46 预览/成片 normalized 文字宽 0.3544/0.3542，黑底 42 为 0.3231/0.3234。
- **底框**：bgEnabled 时 ASS BorderStyle=3、OutlineColour=bgColor@(1-bgOpacity)、Outline=0.14×设计字号、Shadow=0；预览 CSS 背景/内边距/直角一致；不再出现“黑底字幕无底框/像半透明”。
- **描边**：成片由 libass 沿字外描边；预览不用 -webkit-text-stroke（会向字内描边、旧 WebView 不支持 paint-order），改为 20 向 text-shadow 环 + 与 ASS 相同的右下阴影；无字内黑边。
- **文字不透明度**：新增 textOpacity（默认 1.0=100%），字号区滑块 50–100%；预览 
gba(textColor,textOpacity)，ASS PrimaryColour alpha=(1-opacity)×255；与底框 bgOpacity 独立。默认成片文字 100% 不透明。
- **选色**：文字 16 色、描边 10 色、底框 10 色（26 色块，title 显示色值）+ 原 5 个风格预设；字号/透明度/颜色/描边实时更新预览、数值与摘要并自动保存。
- **预览代理**：工作台/样式页打开 10-bit/HDR/HEVC 原片时显示“正在生成兼容预览… N%”；完成后自动切换为 H.264 720p 代理（原片不变）；代理缓存于 files/media/<name>.preview.mp4；旧项目 videoWidth=0 自动触发；失败显示原因与重试提示。截图 android-v104-proxy-progress.png。
- **图标**：见 §12.4/v1.0.3 的教训——adaptive 不得 full-bleed；v1.0.4 改为 66dp 安全区内波形 glyph + 渐变背景；App info 截图 android-v104-icon.png。
- **打开目录**：直接目录 URI 失败/无 Activity → SAF 选择器定位输出目录；错误信息给出路径；截图 android-v104-picker-fallback.png。
- **烧录完成卡片**：新增编码模式与耗时/倍速 chip（“硬件编码（MediaCodec）”/“软件编码（OpenH264 8 线程）”、“X s · Y×”）；烧录中提示“正在烧录字幕（硬件编码/烧录）… N%”。
- **证据**：deliverables/android-1.0.4-test-log.txt、docs/screenshots/android-v104-*.png。

