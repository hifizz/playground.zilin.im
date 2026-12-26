import { DevinComposerThumb } from "./thumbs/devin-composer";
import { PromptComposerThumb } from "./thumbs/prompt-composer";
import { DynamicIslandThumb } from "./thumbs/dynamic-island";
import { NotificationStackThumb } from "./thumbs/notification-stack";
import { ShareDialogThumb } from "./thumbs/share-dialog";
import { ListAnimationThumb } from "./thumbs/list-animation";
import { TimelineMinimapThumb } from "./thumbs/timeline-minimap";
import { MinimapTocThumb } from "./thumbs/minimap-toc";
import { SyncButtonThumb } from "./thumbs/sync-button";
import { StockCalcThumb } from "./thumbs/stock-calc";
import { StockDashboardThumb } from "./thumbs/stock-dashboard";
import { MobileFullscreenThumb } from "./thumbs/mobile-fullscreen";
import { FloatingDockThumb } from "./thumbs/floating-dock";
import { ShimmerTextThumb } from "./thumbs/shimmer-text";
import { BorderBeamThumb } from "./thumbs/border-beam";
import { ScanBorderThumb } from "./thumbs/scan-border";
import { LwcCandleVolumeThumb } from "./thumbs/lwc-candle-volume";
import { LwcAreaGlowThumb } from "./thumbs/lwc-area-glow";
import { LwcBaselineThumb } from "./thumbs/lwc-baseline";
import { LwcLiveThumb } from "./thumbs/lwc-live";
import { LwcTerminalThumb } from "./thumbs/lwc-terminal";
import { LivelineThumb } from "./thumbs/liveline";
import { ClaudeChatStyleThumb } from "./thumbs/claude-chat-style";
import { RainbowBorderThumb } from "./thumbs/rainbow-border";
import { EditorWithUploadThumb } from "./thumbs/editor-with-upload";
import { ReavizStockCompareThumb } from "./thumbs/reaviz-stock-compare";
import { ReavizOptionsPayoffThumb } from "./thumbs/reaviz-options-payoff";
import { ReavizSaasMetricsThumb } from "./thumbs/reaviz-saas-metrics";
import { ReavizBlockMultiThumb } from "./thumbs/reaviz-block-multi";
import { GlyphThumb } from "./thumbs/glyph";
import { OnboardingThumb } from "./thumbs/onboarding";
import { ShadersThumb } from "./thumbs/shaders";
import { ShaderFlowingLightThumb } from "./thumbs/shader-flowing-light";
import { VoiceOrbCarouselThumb } from "./thumbs/voice-orb-carousel";
import { VoiceChatWidgetThumb } from "./thumbs/voice-chat-widget";
import { SolarSystemThumb } from "./thumbs/solar-system";
import { SolarSystemPointsThumb } from "./thumbs/solar-system-points";
import { AnimateHeightAutoThumb } from "./thumbs/animate-height-auto";
import { SmoothTooltipThumb } from "./thumbs/smooth-tooltip";
import { MobileFullscreenSvhThumb } from "./thumbs/mobile-fullscreen-svh";
import { FloatingPopupThumb } from "./thumbs/floating-popup";
import { ThreadChatThumb } from "./thumbs/thread-chat";
import { HighlightRecoveryThumb } from "./thumbs/highlight-recovery";
import { MacosConversationThumb } from "./thumbs/macos-conversation";
import { DotAnimationThumb } from "./thumbs/dot-animation";
import { FloatingMenuThumb } from "./thumbs/floating-menu";
import { SquircleCornersThumb } from "./thumbs/squircle-corners";
import { MetrixDashboardThumb } from "./thumbs/metrix-dashboard";
import { HarnessExplodedViewThumb } from "./thumbs/harness-exploded-view";
import { SeriesTocThumb } from "./thumbs/series-toc";

export type DemoCategory = "Interaction" | "Text Demo" | "Explored Demo" | "Agent UX/UI";

export type DemoEntry = {
  title: string;
  description: string;
  route: string;
  category: DemoCategory;
  tags?: string[];
  preview: React.ReactNode;
};

export const ALL_CATEGORIES = ["All", "Interaction", "Explored Demo", "Agent UX/UI"] as const;

export const demos: DemoEntry[] = [
  {
    title: "Devin Prompt Composer",
    description:
      "复刻 Devin Desktop 输入框：附件 / 权限 / 模型 / Agent 选择器 / 语音 / 发送 / 上下文条，每个槽位都是独立组件可逐件替换。",
    route: "/devin-composer",
    category: "Agent UX/UI",
    tags: ["Composer", "Slots", "Agent"],
    preview: <DevinComposerThumb />,
  },
  {
    title: "Prompt Composer",
    description: "Beautiful UI Prompt Bar：@ 数据源、/ 命令、模型选择、模拟语音与彩虹扫光。",
    route: "/prompt-composer",
    category: "Agent UX/UI",
    tags: ["Composer", "Beautiful UI", "glimm"],
    preview: <PromptComposerThumb />,
  },
  {
    title: "Agent Harness 爆炸图",
    description:
      "十三个模块的工程图纸式爆炸图：可拖拽旋转、滑杆拆解组装、悬停高亮与详情面板；附构建顺序、分包表与 Pi / AI SDK / Mastra / fx 分包对照。",
    route: "/harness-exploded-view",
    category: "Agent UX/UI",
    tags: ["Agent", "SVG", "Blueprint"],
    preview: <HarnessExplodedViewThumb />,
  },
  {
    title: "Dot Grid Loader",
    description: "可配置网格、方向、起点、速度与拖尾的螺旋点阵加载动画。",
    route: "/dot-animation",
    category: "Interaction",
    tags: ["CSS Animation", "Loader"],
    preview: <DotAnimationThumb />,
  },
  {
    title: "macOS Conversation Viewer",
    description: "毛玻璃双栏对话查看器：支持关键词筛选与切换会话内容。",
    route: "/macos-conversation",
    category: "Agent UX/UI",
    tags: ["Glass", "Search", "Agent"],
    preview: <MacosConversationThumb />,
  },
  {
    title: "Dynamic Island",
    description: "iOS Dynamic Island — 12 interaction states with Framer Motion spring physics.",
    route: "/dynamic-island",
    category: "Interaction",
    tags: ["Framer Motion", "iOS"],
    preview: <DynamicIslandThumb />,
  },
  {
    title: "Notification Stack",
    description: "macOS-style glass-morphism notification stack with configurable spring presets.",
    route: "/notification-spring-macos",
    category: "Interaction",
    tags: ["Framer Motion", "Glass"],
    preview: <NotificationStackThumb />,
  },
  {
    title: "Share Dialog",
    description: "Multi-state share modal with public / access-code modes and layout animations.",
    route: "/share-dialog",
    category: "Interaction",
    tags: ["Framer Motion"],
    preview: <ShareDialogThumb />,
  },
  {
    title: "List Animation",
    description: "Configurable spring list with top-insert enter effects and preset switching.",
    route: "/list-animation",
    category: "Interaction",
    tags: ["Framer Motion"],
    preview: <ListAnimationThumb />,
  },
  {
    title: "Chat TOC · 时间线高亮",
    description: "TOC 方案探索：左侧时间线轨道 + H2 索引 + 选文高亮标记，可点击跳转。",
    route: "/minimap",
    category: "Explored Demo",
    tags: ["TOC", "Framer Motion"],
    preview: <TimelineMinimapThumb />,
  },
  {
    title: "Chat TOC · 缩略线导航",
    description: "TOC 方案探索：右侧缩略线面板以 IntersectionObserver 同步当前阅读位置。",
    route: "/minimap-toc",
    category: "Explored Demo",
    tags: ["TOC", "IntersectionObserver"],
    preview: <MinimapTocThumb />,
  },
  {
    title: "Sync Button",
    description: "Three variants of an animated sync / loading button — Framer Motion & pure CSS.",
    route: "/sync-button",
    category: "Interaction",
    tags: ["CSS Animation"],
    preview: <SyncButtonThumb />,
  },
  {
    title: "Stock Calculator",
    description: "USD / CNY P&L calculator with buy, sell, and target-price inputs.",
    route: "/calc",
    category: "Interaction",
    tags: ["Utility"],
    preview: <StockCalcThumb />,
  },
  {
    title: "Stock Dashboard",
    description: "纯 SVG 实现的股价 dashboard：区域线图 / 蜡烛图切换，OHLC tooltip。",
    route: "/stock-dashboard",
    category: "Explored Demo",
    tags: ["SVG", "Chart"],
    preview: <StockDashboardThumb />,
  },
  {
    title: "Mobile Fullscreen",
    description: "Feature-detection based viewport-height adaptation for mobile browsers.",
    route: "/mobile-fullscreen",
    category: "Explored Demo",
    tags: ["Mobile"],
    preview: <MobileFullscreenThumb />,
  },
  {
    title: "Floating Dock",
    description: "iOS-style glassmorphism bottom navigation bar with animated active indicator.",
    route: "/floating-dock",
    category: "Interaction",
    tags: ["Framer Motion", "iOS"],
    preview: <FloatingDockThumb />,
  },
  {
    title: "Shimmer Text",
    description: "Cursor-style 文本闪光：基色 + 一道窄高光循环穿过，暗示 agent 正在执行。",
    route: "/shimmer-text",
    category: "Agent UX/UI",
    tags: ["CSS Animation", "Agent"],
    preview: <ShimmerTextThumb />,
  },
  {
    title: "Border Beam",
    description: "光束沿圆角描边匀速绕行：CSS offset-path + mask-composite 实现，含 5 种用法。",
    route: "/border-beam",
    category: "Interaction",
    tags: ["CSS Animation", "Framer Motion"],
    preview: <BorderBeamThumb />,
  },
  {
    title: "Scan Border",
    description: "iOS 18 Siri 同款边缘光晕：旋转 conic 彩虹 + glow / ring 双层 + 4 边等宽 mask。",
    route: "/scan-border",
    category: "Agent UX/UI",
    tags: ["CSS Animation", "Agent"],
    preview: <ScanBorderThumb />,
  },
  {
    title: "LWC · Candle + Volume",
    description: "lightweight-charts 双 pane：蜡烛图 + 共享时间轴的成交量直方图，crosshair 联动 OHLC legend。",
    route: "/lwc-candle-volume",
    category: "Explored Demo",
    tags: ["lightweight-charts", "Chart"],
    preview: <LwcCandleVolumeThumb />,
  },
  {
    title: "LWC · Area Glow",
    description: "TradingView 首页 hero 风格：渐变 Area + 4 套主题色 + visibleRange 切换的时段选择器。",
    route: "/lwc-area-glow",
    category: "Explored Demo",
    tags: ["lightweight-charts", "Chart"],
    preview: <LwcAreaGlowThumb />,
  },
  {
    title: "LWC · Baseline P&L",
    description: "BaselineSeries：基准线上方绿、下方红，拖动 slider 实时改变 cost basis 重新着色。",
    route: "/lwc-baseline",
    category: "Explored Demo",
    tags: ["lightweight-charts", "Chart"],
    preview: <LwcBaselineThumb />,
  },
  {
    title: "LWC · Live Stream",
    description: "实时 tick 流：series.update() 增量渲染，可暂停 / 调速，演示 lightweight-charts 的高性能流式更新。",
    route: "/lwc-live",
    category: "Explored Demo",
    tags: ["lightweight-charts", "Chart"],
    preview: <LwcLiveThumb />,
  },
  {
    title: "LWC · Trading Terminal",
    description: "完整交易终端布局：蜡烛 + 布林带 / Volume / MACD 三 pane，右侧实时 L2 订单簿 + 成交流水。",
    route: "/lwc-terminal",
    category: "Explored Demo",
    tags: ["lightweight-charts", "Chart", "Realtime"],
    preview: <LwcTerminalThumb />,
  },
  {
    title: "Liveline",
    description:
      "复刻 benji.org/liveline 排版的单页：用 liveline 库内嵌 4 个实时折线 demo（心率 / CPU / 多 series / 压力测试）。",
    route: "/liveline",
    category: "Explored Demo",
    tags: ["liveline", "Chart", "Realtime"],
    preview: <LivelineThumb />,
  },
  {
    title: "Claude Chat Style",
    description:
      "1:1 抓取 claude.ai 计算样式还原成 ~280 行 CSS，用一篇博客示范 h1–h4 / 列表 / 代码块 / 表格 / 引用。",
    route: "/claude-chat-style",
    category: "Agent UX/UI",
    tags: ["Markdown", "Typography"],
    preview: <ClaudeChatStyleThumb />,
  },
  {
    title: "Rainbow Border",
    description: "旋转 conic-gradient + 白色模糊遮罩，纯 CSS 实现 iOS 18 风格彩虹描边效果。",
    route: "/rainbow-border",
    category: "Interaction",
    tags: ["CSS Animation", "iOS"],
    preview: <RainbowBorderThumb />,
  },
  {
    title: "Editor with Upload",
    description:
      "Tiptap 编辑器 + 顶部图片附件区：拖拽 / 粘贴图片自动归位到顶部，无图时折叠。",
    route: "/editor-with-upload",
    category: "Interaction",
    tags: ["Tiptap", "Upload"],
    preview: <EditorWithUploadThumb />,
  },
  {
    title: "Reaviz · 多股票涨跌对比",
    description:
      "reaviz LineChart 多 series：5 只科技股归一化到 0% 比相对涨跌，crosshair tooltip + 时段切换 + 滚轮缩放。",
    route: "/reaviz-stock-compare",
    category: "Explored Demo",
    tags: ["reaviz", "Chart"],
    preview: <ReavizStockCompareThumb />,
  },
  {
    title: "Reaviz · 期权收益曲线",
    description:
      "AreaChart + ValueMarker 画到期 P&L 曲线：六种常用策略、可调 strike / premium，breakeven 自动求解。",
    route: "/reaviz-options-payoff",
    category: "Explored Demo",
    tags: ["reaviz", "Chart", "Options"],
    preview: <ReavizOptionsPayoffThumb />,
  },
  {
    title: "Reaviz · Multi Series Block",
    description:
      "1:1 复刻 reaviz.dev blocks 里的 Multi Series · Medium：Incident Report 卡片，沿用官方调色板。",
    route: "/reaviz-block-multi",
    category: "Explored Demo",
    tags: ["reaviz", "Chart", "Block"],
    preview: <ReavizBlockMultiThumb />,
  },
  {
    title: "Reaviz · SaaS Metrics",
    description:
      "SaaS 增长面板：4 个 KPI + Sparkline、按订阅层堆叠的 MRR、转化漏斗。一次串起 reaviz 三类图表。",
    route: "/reaviz-saas-metrics",
    category: "Explored Demo",
    tags: ["reaviz", "Chart", "SaaS"],
    preview: <ReavizSaasMetricsThumb />,
  },
  {
    title: "Metrix Dashboard",
    description:
      "复刻 metrix-dashboard：手写 CSS 网格的像素柱图 + 弹簧跟随的竖线/圆点/popover，0.6px 发丝边与 shell/card 两层底色堆出的层次。",
    route: "/metrix-dashboard",
    category: "Explored Demo",
    tags: ["Dashboard", "Framer Motion", "Radix"],
    preview: <MetrixDashboardThumb />,
  },
  {
    title: "Glyph · 流体文本动画库",
    description:
      "自研文本动画小库：Text 字符级流体过渡 / Number 平滑计数 / Slots 老虎机数字轮，零依赖 Web Animations API、合成层满帧。灵感来自 calligraph。",
    route: "/glyph",
    category: "Interaction",
    tags: ["Text", "WAAPI", "Performance"],
    preview: <GlyphThumb />,
  },
  {
    title: "Onboarding 引导卡片",
    description:
      "复刻 HeroUI Pro 角落引导卡：四角任意弹出、可替换内部元素、可挂事件回调的复合组件。",
    route: "/onboarding",
    category: "Agent UX/UI",
    tags: ["Onboarding", "Framer Motion", "Compound"],
    preview: <OnboardingThumb />,
  },
  {
    title: "Paper Shaders 效果画廊",
    description:
      "@paper-design/shaders-react 冷色系效果展示：7 个全屏可滚动 section（GrainGradient 作 hero），用 IntersectionObserver 只在进入视口时挂载对应 WebGL shader。",
    route: "/shaders",
    category: "Explored Demo",
    tags: ["WebGL", "Shader", "IntersectionObserver"],
    preview: <ShadersThumb />,
  },
  {
    title: "Shader · 流动的光",
    description:
      "4 段手写 GLSL 片段着色器复刻「流动的光」：语音流光带 / 呼吸光环 / 边缘流光(Apple Intelligence) / 弥散渐变，纯 WebGL 实时渲染，可拖滑块、点按钮实时调参。",
    route: "/shader-flowing-light",
    category: "Explored Demo",
    tags: ["WebGL", "GLSL", "Shader"],
    preview: <ShaderFlowingLightThumb />,
  },
  {
    title: "Voice Orb Carousel",
    description:
      "用 @paper-design/shaders-react 复刻 ElevenLabs 音色球轮播：激活球 Mesh/Grain 实时流动，圆形靠 CSS 遮罩裁软边，最外侧两片用 CSS 渐变虚化以控制 WebGL context 数量。",
    route: "/voice-orb-carousel",
    category: "Explored Demo",
    tags: ["WebGL", "Shader", "Carousel"],
    preview: <VoiceOrbCarouselThumb />,
  },
  {
    title: "Voice Chat Widget",
    description:
      "复刻 ElevenLabs 右下角对话式 AI 语音挂件：玻璃拟态胶囊展开为带动效对话框，GrainGradient sphere 语音球 + 通话键，通话时球体流动加速。",
    route: "/voice-chat-widget",
    category: "Agent UX/UI",
    tags: ["Framer Motion", "Shader", "Agent"],
    preview: <VoiceChatWidgetThumb />,
  },
  {
    title: "太阳系 · 3D 交互科普",
    description:
      "Three.js 电影级太阳系：God Rays + Bloom、GLSL 动态日面、地球大气/夜面灯光、哈雷彗星双彗尾（开普勒加速）、Web Audio 音画联动，点击星球相机跟随 + 科普卡片。",
    route: "/solar-system",
    category: "Explored Demo",
    tags: ["Three.js", "WebGL", "3D"],
    preview: <SolarSystemThumb />,
  },
  {
    title: "太阳系 · 点云粒子版",
    description:
      "全点云太阳系：约 7 万粒子逐点从程序化贴图采样取色，shader 算昼夜明暗，星尘汇聚成形（可重放），一键 morph 成螺旋星系，交互与实体版一致。",
    route: "/solar-system-points",
    category: "Explored Demo",
    tags: ["Three.js", "GLSL", "Particles"],
    preview: <SolarSystemPointsThumb />,
  },
  {
    title: "Animate height: auto",
    description:
      "同一份未知高度内容做展开动画:height:auto 不可插值直接跳变 vs grid-template-rows 0fr→1fr 平滑生长,纯 CSS 并排对比。",
    route: "/animate-height-auto",
    category: "Interaction",
    tags: ["CSS Animation", "Grid"],
    preview: <AnimateHeightAutoThumb />,
  },
  {
    title: "Smooth Tooltip",
    description:
      "一条 SVG path 画出气泡轮廓：凹角外扩(C) · 直斜边(L) · 圆角顶点(A)。可调参 + 导入导出配置 + 真实悬停示例。",
    route: "/smooth-tooltip",
    category: "Interaction",
    tags: ["SVG", "Tooltip"],
    preview: <SmoothTooltipThumb />,
  },
  {
    title: "Mobile Fullscreen · 纯 CSS svh",
    description:
      "对照 /mobile-fullscreen 的实验方案：不写视口 JS，纯 CSS 视口单位（svh/lvh/dvh/vh）实时切换，含 safe-area 与软键盘 interactive-widget。未验收。",
    route: "/mobile-fullscreen-svh",
    category: "Explored Demo",
    tags: ["Mobile", "CSS"],
    preview: <MobileFullscreenSvhThumb />,
  },
  {
    title: "Floating Popup 定位模型",
    description:
      "选区气泡定位抽象成纯函数：popup 围绕 SelectedRect 在 ContainerRect 内按 右→下→左→上 择位，永不出安全区；放不下时取遮挡选区最小的兜底位。含可拖沙箱 + 真实文本选择案例。",
    route: "/floating-popup",
    category: "Explored Demo",
    tags: ["Positioning", "Popup", "Selection"],
    preview: <FloatingPopupThumb />,
  },
  {
    title: "Thread Chat · 分支对话",
    description:
      "划选 AI 回复任意文字就地开分支：自适应 2–4 列 + 列满面包屑替换（可撤销），⌘K 会话树 / 每列 ⇄ 切换器指定打开任意会话，Artifact 右侧抽屉舞台。",
    route: "/thread-chat",
    category: "Agent UX/UI",
    tags: ["Branching", "Command Palette", "Drawer"],
    preview: <ThreadChatThumb />,
  },
  {
    title: "Highlight Recovery · 高亮模糊恢复",
    description:
      "荧光笔划出重点，再编辑正文 / 刷新页面，高亮依然贴在正确的文字上。存的是文本锚点（引用文本 + 前后上下文 + 字符偏移）而非 DOM 路径，三层降级 position→exact→fuzzy 找回；改动过则近似匹配并给相似度。抽象自 chat-aside 插件。",
    route: "/highlight-recovery",
    category: "Explored Demo",
    tags: ["Selection", "Anchor", "Fuzzy Match"],
    preview: <HighlightRecoveryThumb />,
  },
  {
    title: "Floating Menu",
    description:
      "悬浮菜单：顶部胶囊以弹簧动画展开为三段式大导航面板（primary / secondary / social），汉堡图标同步变形，点击外部自动收起。",
    route: "/floating-menu",
    category: "Interaction",
    tags: ["Framer Motion", "Menu"],
    preview: <FloatingMenuThumb />,
  },
  {
    title: "Squircle Corner Shape",
    description: "CSS corner-shape: squircle 实验性属性演示 — 对比标准圆角与超椭圆曲线在不同尺寸下的视觉效果。",
    route: "/squircle-corners",
    category: "Explored Demo",
    tags: ["CSS", "Experimental"],
    preview: <SquircleCornersThumb />,
  },
  {
    title: "Series TOC · 专栏目录",
    description:
      "技术博客专栏 / 系列文章的目录组件：数据驱动的分栏卡片 + 手写 SVG 吉祥物；容器查询分三档布局，手机上是可左右滑动的分组标签页；Framer Motion 滚动入场。",
    route: "/series-toc",
    category: "Explored Demo",
    tags: ["TOC", "Container Query", "Framer Motion"],
    preview: <SeriesTocThumb />,
  },
];
