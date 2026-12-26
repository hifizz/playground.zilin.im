"use client";

import { useId, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { MotionConfig, motion, type PanInfo, type Variants } from "framer-motion";
import type { Tone, TocEntry, TocSection } from "./data";
import { Mascot, type ShapeName } from "./mascot";
import "./series-toc.css";

const TONES: Record<Tone, { ink: string; tint: string; fill: string; shape: ShapeName }> = {
  orange: { ink: "#9d5a27", tint: "#f7e7d8", fill: "#ff6a0d", shape: "pill" },
  blue: { ink: "#315d7a", tint: "#e3eef4", fill: "#1e87ff", shape: "circle" },
  green: { ink: "#2e6648", tint: "#e3f0e7", fill: "#13c170", shape: "drop" },
};

/** 右上角纯装饰的三个小家伙 */
const CREW: { shape: ShapeName; color: string }[] = [
  { shape: "cloud", color: "#959595" },
  { shape: "hexagon", color: "#fd3398" },
  { shape: "dot", color: "#a26a37" },
];

const EASE = [0.22, 1, 0.36, 1] as const;
/** 相邻两列的入场间隔(秒) */
const COLUMN_STEP = 0.14;

const columnVariants: Variants = {
  hidden: { opacity: 0, y: 18 },
  shown: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.5,
      ease: EASE,
      delay: index * COLUMN_STEP,
      delayChildren: index * COLUMN_STEP + 0.12,
      staggerChildren: 0.06,
    },
  }),
};

const rowVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.35, ease: EASE } },
};

// 箭头在它左边那一列落位之后才画出来
const arrowVariants: Variants = {
  hidden: { pathLength: 0, opacity: 0 },
  shown: ({ index, after }: { index: number; after: number }) => {
    const delay = index * COLUMN_STEP + 0.45 + after;
    return {
      pathLength: 1,
      opacity: 1,
      transition: {
        pathLength: { delay, duration: after ? 0.18 : 0.3, ease: "easeOut" },
        opacity: { delay, duration: 0.01 },
      },
    };
  },
};

/** 一个短语 = 一段文字 + 紧随的标点 */
const PHRASE = /[^：，；。！？]*[：，；。！？]+|[^：，；。！？]+/g;

function Entry({ entry }: { entry: TocEntry }) {
  const content = (
    <>
      <span className="stoc__no">{entry.no}</span>
      <span className="stoc__text">
        <span className="stoc__entry-title">
          {entry.title.match(PHRASE)?.map((phrase, index) => <span key={index}>{phrase}</span>)}
        </span>
        {entry.note && <span className="stoc__note">{entry.note}</span>}
      </span>
    </>
  );

  return entry.href ? (
    <Link href={entry.href} className="stoc__entry">
      {content}
    </Link>
  ) : (
    <div className="stoc__entry">{content}</div>
  );
}

function Arrow({ index }: { index: number }) {
  return (
    <svg className="stoc__arrow" viewBox="0 0 24 12" aria-hidden="true">
      {["M1 6H22.5", "M17.5 1.5L22.5 6L17.5 10.5"].map((d, part) => (
        <motion.path key={d} d={d} variants={arrowVariants} custom={{ index, after: part * 0.25 }} />
      ))}
    </svg>
  );
}

// 标题和列表用 div + role：组件要嵌进博客正文，宿主的 h2 / ol / li 样式会盖掉自己的样式
export function SeriesToc({ title, sections }: { title: string; sections: TocSection[] }) {
  // 只在窄容器(标签页布局)里起作用；dir 决定切换时从哪一侧滑入
  const [{ active, dir }, setView] = useState({ active: 0, dir: 0 });
  const tabsRef = useRef<HTMLDivElement>(null);
  const pillId = useId();

  const select = (next: number) => {
    if (next === active || next < 0 || next >= sections.length) return;
    setView({ active: next, dir: Math.sign(next - active) });
  };

  const swipe = (event: PointerEvent, { offset }: PanInfo) => {
    // 标签栏被 CSS 隐藏时 offsetParent 为 null，此时各组全部展开，不响应滑动
    if (event.pointerType === "mouse" || !tabsRef.current?.offsetParent) return;
    if (Math.abs(offset.x) < 50 || Math.abs(offset.x) < Math.abs(offset.y) * 1.5) return;
    select(active + (offset.x < 0 ? 1 : -1));
  };

  return (
    <MotionConfig reducedMotion="user">
      <nav className="stoc" aria-label={title} style={{ "--n": sections.length } as CSSProperties}>
        <div className="stoc__canvas">
          <header className="stoc__header">
            <div className="stoc__title" role="heading" aria-level={2}>
              {title}
            </div>
            <div className="stoc__crew">
              {CREW.map((mascot, i) => (
                <Mascot key={mascot.shape} {...mascot} blinkDelay={i * 1.3} />
              ))}
            </div>
          </header>

          <div ref={tabsRef} className="stoc__tabs" role="group" aria-label="切换分组">
            {sections.map((section, index) => {
              const tone = TONES[section.tone];
              return (
                <button
                  key={section.name}
                  type="button"
                  className="stoc__tab"
                  aria-pressed={index === active}
                  style={{ "--ink": tone.ink, "--tint": tone.tint } as CSSProperties}
                  onClick={() => select(index)}
                >
                  {index === active && <motion.span layoutId={pillId} className="stoc__pill" />}
                  <Mascot shape={tone.shape} color={tone.fill} blinkDelay={0.6 + index * 1.7} />
                  <span>{section.name}</span>
                </button>
              );
            })}
          </div>

          <motion.div
            className="stoc__columns"
            role="list"
            style={{ "--dir": dir } as CSSProperties}
            onPanEnd={swipe}
          >
            {sections.map((section, index) => {
              const tone = TONES[section.tone];
              return (
                <motion.div
                  key={section.name}
                  role="listitem"
                  className="stoc__column"
                  data-active={index === active || undefined}
                  style={{ "--ink": tone.ink, "--tint": tone.tint } as CSSProperties}
                  data-reveal
                  variants={columnVariants}
                  custom={index}
                  initial="hidden"
                  whileInView="shown"
                  // "some"：堆叠布局下列很高，露出一点就要显示
                  viewport={{ once: true, amount: "some" }}
                >
                  <div className="stoc__section">
                    <span className="stoc__avatar">
                      <Mascot shape={tone.shape} color={tone.fill} blinkDelay={0.6 + index * 1.7} />
                    </span>
                    <div className="stoc__name" role="heading" aria-level={3}>
                      {section.name}
                    </div>
                    <div className="stoc__tagline">{section.tagline}</div>
                  </div>

                  <div className="stoc__list" role="list">
                    {section.entries.map((entry) => (
                      <motion.div key={entry.no} role="listitem" className="stoc__row" data-reveal variants={rowVariants}>
                        <Entry entry={entry} />
                      </motion.div>
                    ))}
                  </div>

                  {index < sections.length - 1 && <Arrow index={index} />}
                </motion.div>
              );
            })}
          </motion.div>
        </div>
      </nav>
    </MotionConfig>
  );
}
