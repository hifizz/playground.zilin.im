export type Tone = "orange" | "blue" | "green";

export type TocEntry = {
  /** "01", "附录" … */
  no: string;
  /** 按可用宽度自动换行，优先断在中文标点后 */
  title: string;
  note?: string;
  href?: string;
};

export type TocSection = {
  tone: Tone;
  name: string;
  tagline: string;
  entries: TocEntry[];
};

export const SECTIONS: TocSection[] = [
  {
    tone: "orange",
    name: "基础",
    tagline: "建议必读",
    entries: [
      { no: "01", title: "一切都关于「信任」", note: "信任阶梯 · 你就是瓶颈 · 内外循环", href: "#ch-01" },
      { no: "02", title: "第一步：先只用一个 Bot", note: "起步四件事 · 何时加第二个", href: "#ch-02" },
      { no: "03", title: "怎么跟 Bot 说话", note: "语音倾倒 · 间接提问 · 随时打断", href: "#ch-03" },
      { no: "04", title: "从「盯着做」到「放手做」：信任的四步", note: "报销单 · 大事先提方案", href: "#ch-04" },
    ],
  },
  {
    tone: "blue",
    name: "进阶",
    tagline: "设计 · 团队 · 闭环",
    entries: [
      { no: "05", title: "怎么设计一个好 Bot", note: "四条规矩 · 起名 · 直接改", href: "#ch-05" },
      { no: "06", title: "组一支 Bot 团队", note: "幕僚长 · 她的真实团队", href: "#ch-06" },
      { no: "07", title: "例行任务：让 Bot 主动，又不烧钱", note: "两种任务 · 省钱四铁律", href: "#ch-07" },
      { no: "08", title: "闭环：把一件事从头交到尾", note: "5 步闭环 · 给我看证据", href: "#ch-08" },
      { no: "09", title: "每一次纠正，都是改环境的信号", note: "倒金字塔 · 抽查 · 造工具", href: "#ch-09" },
    ],
  },
  {
    tone: "green",
    name: "用起来",
    tagline: "实战 · 速查",
    entries: [
      { no: "10", title: "写代码的人：pstack 与 Cursor", note: "不写代码可跳过", href: "#ch-10" },
      { no: "11", title: "实战案例：加密内容创作者怎么搭 Bot 团队", note: "内容闭环 · 现成提示词", href: "#ch-11" },
      { no: "12", title: "一页纸速查 + 7 天上手", note: "土豆姐的 12 条 · 7 天计划", href: "#ch-12" },
      // 没有 href：展示不可点击的条目
      { no: "附录", title: "术语表与出处" },
    ],
  },
];
