"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { SECTIONS } from "./data";
import { SeriesToc } from "./series-toc";

const controlClass =
  "inline-flex items-center gap-1.5 rounded-md text-sm text-stone-500 transition-colors hover:text-stone-900";

/** null = 跟随屏幕(上限 1071，设计稿宽度) */
const WIDTHS = [null, 900, 720, 600, 390, 320];

export default function SeriesTocPage() {
  const [run, setRun] = useState(0);
  const [width, setWidth] = useState<number | null>(null);
  const [actual, setActual] = useState(0);

  const frameRef = useCallback((node: HTMLDivElement) => {
    const observer = new ResizeObserver(([entry]) => setActual(Math.round(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center bg-[#ece8e1] px-3 py-6">
      <div className="flex w-full max-w-[1071px] items-center justify-between px-1 pb-3">
        <Link href="/" className={controlClass}>
          <ArrowLeft size={15} />
          playground
        </Link>
        <button type="button" className={`${controlClass} cursor-pointer`} onClick={() => setRun((n) => n + 1)}>
          <RotateCcw size={14} />
          重播动画
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1.5 pb-2" role="group" aria-label="预览宽度">
        {WIDTHS.map((option) => (
          <button
            key={option ?? "auto"}
            type="button"
            aria-pressed={option === width}
            onClick={() => setWidth(option)}
            className="cursor-pointer rounded-full px-3 py-1.5 text-sm tabular-nums text-stone-600 transition-colors hover:bg-stone-900/5 aria-pressed:bg-stone-900 aria-pressed:text-stone-50"
          >
            {option ?? "自适应"}
          </button>
        ))}
      </div>
      <p className="pb-4 text-xs tabular-nums text-stone-500">
        当前 {actual}px{width !== null && actual < width && "（屏幕不够宽）"}
      </p>

      <div ref={frameRef} className="flex w-full justify-center" style={{ maxWidth: width ?? 1071 }}>
        <SeriesToc key={run} title="目录" sections={SECTIONS} />
      </div>
    </main>
  );
}
