"use client";

/**
 * 手势控制层：摄像头预览 HUD + 场景手势光标 + 手势意图 → 交互映射。
 *
 * 判定全在 gesture-engine.ts（纯函数）；这里只做三件事：
 * 1. 每个相机帧把手势采样喂给引擎，把返回的 intents 派发到场景 / 页面；
 * 2. 把引擎的 view 写到光标 DOM（高频数据只走 ref，不走 React 状态）；
 * 3. 光标 / 吸附环在显示帧率下做指数插值，30fps 的相机帧也看起来顺滑。
 *
 * 手势（光标 = 掌心，取画面中央区域映射整屏，不必伸出画面）：
 * - 🖐 移动手掌 —— 光标会被星球「吸住」，环贴合星球并显示名字
 * - 🤏 捏一下就松开 —— 选中吸住的星球（点空白处 = 取消选中）
 * - ✋ 手掌侧过来（侧棱朝镜头）左右挥 —— 取消选中
 * - 🤏 捏住拖动 —— 抓住太空转视角，松手带惯性
 * - 🤏🤏 双手捏合开合 —— 缩放
 * - 其余命令手势见 GESTURE_COMMANDS：按住约 0.6s 出进度环，确认后触发
 */

import { useEffect, useRef, useState } from "react";
import { BODIES } from "./planets";
import {
  GESTURE_COMMANDS,
  createState,
  step,
  type Intent,
  type Target,
  type View,
} from "./gesture-engine";
import {
  createGestureController,
  type GestureController,
  type GestureStatus,
  type HandFrame,
} from "./gestures";

export type GestureSceneApi = {
  targets(): Target[];
  orbitBy(dx: number, dy: number): void;
  flingBy(vx: number, vy: number): void;
  stopMotion(): void;
  dollyBy(factor: number): void;
  hoverBody(id: string | null): void;
  focus(id: string | null): void;
};

type Props = {
  active: boolean;
  apiRef: React.RefObject<GestureSceneApi | null>;
  onSelect(id: string | null): void;
  onSpeedStep(dir: 1 | -1): void;
  onPauseToggle(): void;
  onReset(): void;
  onLove(): void;
  loveHint: string; // 🤟 在当前页面的含义（图例展示）
  hasSelection: boolean; // 决定取消类提示是否出现
};

const RING_D = 36; // 自由光标环直径
const MAX_RING_D = 200; // 吸附环最多套住这么大的天体
const TOAST_MS = 1100;
const SMOOTH_POS = 22; // 1/s：光标环向目标靠拢的速率
const SMOOTH_SIZE = 14;

const BODY_BY_ID = new Map(BODIES.map((b) => [b.id, b]));
const SPEC_BY_COMMAND = new Map(Object.values(GESTURE_COMMANDS).map((c) => [c.command, c]));

const MODE_LABEL: Record<View["mode"], string> = {
  idle: "",
  hover: "🖐 移动光标",
  press: "🤏 捏住",
  drag: "🤏 拖动视角",
  zoom: "🤏🤏 缩放",
};

/** 图例：每行一个动作，key 与「当前动作」匹配时高亮 */
const LEGEND_FIXED = [
  { key: "tap", text: "🤏 捏一下就松开 · 选中" },
  { key: "drag", text: "🤏 捏住并移动 · 转视角" },
  { key: "dismiss", text: "✋ 侧掌左右挥 · 取消" },
  { key: "zoom", text: "🤏🤏 双手开合 · 缩放" },
] as const;

function actionKey(view: View): string {
  if (view.hold) return view.hold.gesture;
  switch (view.mode) {
    case "press":
      return "tap";
    case "drag":
      return "drag";
    case "zoom":
      return "zoom";
    case "hover":
      return view.blade ? "dismiss" : "hover";
    case "idle":
      return "";
  }
}

export function GestureLayer({
  active,
  apiRef,
  onSelect,
  onSpeedStep,
  onPauseToggle,
  onReset,
  onLove,
  loveHint,
  hasSelection,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);

  const [status, setStatus] = useState<GestureStatus>("loading");
  const [gestureLabel, setGestureLabel] = useState<string>("");

  // 回调用 ref 透传，避免 effect 依赖抖动
  const actionsRef = useRef({ onSelect, onSpeedStep, onPauseToggle, onReset, onLove, loveHint, hasSelection });
  actionsRef.current = { onSelect, onSpeedStep, onPauseToggle, onReset, onLove, loveHint, hasSelection };

  useEffect(() => {
    if (!active) return;
    const video = videoRef.current;
    const cursorEl = cursorRef.current;
    if (!video) return;
    let controller: GestureController | null = null;
    let cancelled = false;
    let rafId = 0;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;

    let engine = createState();
    let hoverId: string | null = null;
    let legendKey = "";
    let labelText = "";
    // goal：引擎给出的目标（相机帧率更新）；shown：显示帧率插值后的实际值
    const goal = { x: 0, y: 0, d: RING_D, visible: false };
    const shown = { x: 0, y: 0, d: RING_D, seen: false };

    const drawPreview = (hands: HandFrame[]) => {
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(125, 211, 252, 0.9)";
      for (const hand of hands) {
        for (const p of hand.landmarks) {
          // 预览已用 CSS 镜像，这里画原始坐标即可
          ctx.beginPath();
          ctx.arc(p.x * canvas.width, p.y * canvas.height, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const showToast = (text: string) => {
      const el = toastRef.current;
      if (!el) return;
      el.textContent = text;
      el.style.opacity = "1";
      el.style.transform = "translate(-50%, 0)";
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        el.style.opacity = "0";
        el.style.transform = "translate(-50%, -6px)";
      }, TOAST_MS);
    };

    const commandLabel = (command: string) => {
      const spec = SPEC_BY_COMMAND.get(command);
      if (!spec) return "";
      const label = command === "love" ? actionsRef.current.loveHint : spec.label;
      return `${spec.emoji} ${label}`;
    };

    const runCommand = (command: string) => {
      const acts = actionsRef.current;
      switch (command) {
        case "pause":
          acts.onPauseToggle();
          break;
        case "speedUp":
          acts.onSpeedStep(1);
          break;
        case "speedDown":
          acts.onSpeedStep(-1);
          break;
        case "overview":
          acts.onReset();
          acts.onSelect(null);
          break;
        case "love":
          acts.onLove();
          break;
        default:
          return;
      }
      showToast(commandLabel(command));
    };

    const dispatch = (api: GestureSceneApi, intent: Intent) => {
      switch (intent.type) {
        case "orbit":
          api.orbitBy(intent.dx, intent.dy);
          break;
        case "fling":
          api.flingBy(intent.vx, intent.vy);
          break;
        case "stop":
          api.stopMotion();
          break;
        case "zoom":
          api.dollyBy(intent.factor);
          break;
        case "select":
          api.focus(intent.id);
          actionsRef.current.onSelect(intent.id);
          break;
        case "command":
          runCommand(intent.name);
          break;
        case "dismiss":
          // 没有选中时也给反馈，否则用户分不清是没认出手势还是没东西可取消
          if (actionsRef.current.hasSelection) actionsRef.current.onReset();
          showToast(actionsRef.current.hasSelection ? "✋ 已取消选中" : "✋ 当前没有选中的星球");
          break;
        default: {
          const _exhaustive: never = intent;
          return _exhaustive;
        }
      }
    };

    /** 把引擎 view 写入光标 DOM（目标位置 / 颜色 / 文案；平滑留给 tick） */
    const render = (view: View) => {
      const el = cursorRef.current;
      if (!el) return;
      const { cursor, target, hold, mode } = view;
      goal.visible = !!cursor;
      if (!cursor) return;
      const holding = !!hold && hold.progress > 0 && hold.progress < 1;
      const visual = mode === "hover" ? (holding ? "hold" : target ? "snap" : "hover") : mode;
      // 天体大过环的上限时不吸到圆心：否则手怎么移光标都不动，像卡住了
      const snapped = target && target.r * 2 <= MAX_RING_D ? target : null;
      goal.x = snapped ? snapped.x : cursor.x;
      goal.y = snapped ? snapped.y : cursor.y;
      goal.d = snapped
        ? Math.max(RING_D, snapped.r * 2 + 18) * (mode === "press" ? 0.88 : 1)
        : mode === "zoom"
          ? 64
          : mode === "drag"
            ? 28
            : RING_D;
      el.dataset.mode = visual;
      const body = target ? BODY_BY_ID.get(target.id) : undefined;
      el.style.setProperty("--accent", body?.accent ?? "#67e8f9");
      if (progressRef.current) {
        const p = holding ? hold.progress : 0;
        progressRef.current.style.background =
          p > 0
            ? `conic-gradient(rgba(167,139,250,0.95) ${p * 360}deg, rgba(167,139,250,0.18) 0deg)`
            : "none";
      }
      const pressHint = !view.canTap
        ? "移动转视角"
        : body
          ? `松开选中${body.name} · 移动转视角`
          : actionsRef.current.hasSelection
            ? "松开取消选中 · 移动转视角"
            : "移动转视角";
      const text = holding
        ? commandLabel(GESTURE_COMMANDS[hold.gesture].command)
        : mode === "press"
          ? pressHint
          : (body?.name ?? "");
      if (labelRef.current && text !== labelText) {
        labelText = text;
        labelRef.current.textContent = text;
        labelRef.current.style.opacity = text ? "1" : "0";
      }
    };

    const highlight = (key: string) => {
      if (key === legendKey) return;
      legendKey = key;
      legendRef.current?.querySelectorAll<HTMLElement>("[data-k]").forEach((row) => {
        row.dataset.on = row.dataset.k === key ? "1" : "0";
      });
    };

    // 显示帧率：光标 / 吸附环向目标指数靠拢
    let last = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const el = cursorRef.current;
      if (!el) return;
      if (!goal.visible) {
        el.style.opacity = "0";
        shown.seen = false;
        return;
      }
      if (!shown.seen) {
        Object.assign(shown, { x: goal.x, y: goal.y, d: goal.d, seen: true });
      }
      const kp = 1 - Math.exp(-SMOOTH_POS * dt);
      const ks = 1 - Math.exp(-SMOOTH_SIZE * dt);
      shown.x += (goal.x - shown.x) * kp;
      shown.y += (goal.y - shown.y) * kp;
      shown.d += (goal.d - shown.d) * ks;
      el.style.opacity = "1";
      el.style.transform = `translate(${shown.x}px, ${shown.y}px)`;
      el.style.setProperty("--d", `${shown.d}px`);
    };
    rafId = requestAnimationFrame(tick);

    const handleFrame = (hands: HandFrame[]) => {
      drawPreview(hands);
      const api = apiRef.current;
      if (!api) return;
      const out = step(engine, {
        t: performance.now(),
        hands,
        viewport: { w: window.innerWidth, h: window.innerHeight },
        targets: () => api.targets(),
      });
      engine = out.state;
      for (const intent of out.intents) dispatch(api, intent);

      const { view } = out;
      const hovered = view.mode === "hover" || view.mode === "press" ? (view.target?.id ?? null) : null;
      if (hovered !== hoverId) {
        hoverId = hovered;
        api.hoverBody(hovered);
      }
      render(view);
      highlight(actionKey(view));
      setGestureLabel(
        view.hold
          ? commandLabel(GESTURE_COMMANDS[view.hold.gesture].command)
          : view.blade
            ? "✋ 侧掌 · 左右挥动取消"
            : view.mode === "hover" && view.target
            ? `🎯 ${BODY_BY_ID.get(view.target.id)?.name ?? ""}`
            : MODE_LABEL[view.mode],
      );
    };

    createGestureController({
      video,
      onFrame: handleFrame,
      onStatus: (st) => {
        if (!cancelled) setStatus(st);
      },
    }).then((c) => {
      if (cancelled) c.dispose();
      else controller = c;
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(toastTimer);
      controller?.dispose();
      goal.visible = false;
      if (cursorEl) cursorEl.style.opacity = "0";
      apiRef.current?.hoverBody(null);
      apiRef.current?.stopMotion();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!active) return null;

  const statusText =
    status === "loading"
      ? "加载手势模型…"
      : status === "denied"
        ? "摄像头被拒绝"
        : status === "error"
          ? "模型加载失败"
          : gestureLabel || "未检测到手";

  return (
    <>
      {/* 场景手势光标：原点 = 环心；环尺寸 --d 由 tick 插值，贴合吸附的星球 */}
      <div
        ref={cursorRef}
        data-mode="hover"
        className="pointer-events-none fixed left-0 top-0 z-40 opacity-0"
        style={{ willChange: "transform" }}
      >
        <div ref={progressRef} className="gesture-progress absolute rounded-full" />
        <div className="gesture-ring absolute rounded-full" />
        <div className="gesture-dot absolute rounded-full" />
        <div
          ref={labelRef}
          className="gesture-label absolute whitespace-nowrap rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[11px] text-white/90 backdrop-blur-md opacity-0 transition-opacity duration-150"
        />
        <style>{`
          .gesture-ring, .gesture-progress { left: 0; top: 0; transform: translate(-50%, -50%); }
          .gesture-ring { width: var(--d, 36px); height: var(--d, 36px); border: 2px solid var(--c); box-shadow: 0 0 14px var(--c), inset 0 0 10px color-mix(in srgb, var(--c) 35%, transparent); transition: border-color .15s, background-color .15s; }
          .gesture-progress { width: calc(var(--d, 36px) + 14px); height: calc(var(--d, 36px) + 14px); mask: radial-gradient(closest-side, transparent 80%, #000 83%); -webkit-mask: radial-gradient(closest-side, transparent 80%, #000 83%); }
          .gesture-dot { left: 0; top: 0; width: 6px; height: 6px; transform: translate(-50%, -50%); background: var(--c); transition: transform .15s; }
          .gesture-label { left: 0; top: calc(var(--d, 36px) / 2 + 12px); transform: translateX(-50%); }
          [data-mode="hover"] { --c: rgba(255,255,255,0.85); }
          [data-mode="snap"] { --c: var(--accent); }
          [data-mode="snap"] .gesture-ring { border-width: 3px; }
          [data-mode="hold"] { --c: rgba(167,139,250,0.95); }
          [data-mode="press"] { --c: var(--accent); }
          [data-mode="press"] .gesture-ring { background-color: color-mix(in srgb, var(--accent) 22%, transparent); }
          [data-mode="press"] .gesture-dot { transform: translate(-50%, -50%) scale(1.8); }
          [data-mode="drag"] { --c: rgba(103,232,249,0.95); }
          [data-mode="drag"] .gesture-ring { background-color: rgba(103,232,249,0.18); }
          [data-mode="drag"] .gesture-dot { transform: translate(-50%, -50%) scale(2.2); }
          [data-mode="zoom"] { --c: rgba(251,191,36,0.95); }
          [data-mode="zoom"] .gesture-ring { border-style: dashed; background-color: rgba(251,191,36,0.1); }
        `}</style>
      </div>

      {/* 命令触发后的短提示 */}
      <div
        ref={toastRef}
        className="pointer-events-none fixed left-1/2 top-16 z-30 rounded-full border border-white/15 bg-black/60 px-4 py-1.5 text-[13px] text-white/95 backdrop-blur-xl opacity-0 transition-all duration-200"
        style={{ transform: "translate(-50%, -6px)" }}
      />

      {/* 摄像头预览 HUD（左下角） */}
      <div className="fixed left-3 bottom-3 z-30 flex flex-col gap-1.5 items-start">
        <div className="rounded-xl border border-white/15 bg-black/50 backdrop-blur-xl px-3 py-2 text-[11px] leading-relaxed text-white/60 max-w-[220px]">
          <div className="text-white/90 mb-1">{statusText}</div>
          <div
            ref={legendRef}
            className="flex flex-col [&>[data-k]]:rounded-md [&>[data-k]]:px-1.5 [&>[data-k]]:transition-colors [&>[data-on='1']]:bg-white/15 [&>[data-on='1']]:text-white"
          >
            <div data-k="hover" data-on="0">
              🖐 移动 · 光标吸住星球
            </div>
            {LEGEND_FIXED.map((row) => (
              <div key={row.key} data-k={row.key} data-on="0">
                {row.text}
              </div>
            ))}
            {Object.entries(GESTURE_COMMANDS).map(([gesture, spec]) => (
              <div key={gesture} data-k={gesture} data-on="0">
                {spec.emoji} 按住 · {spec.command === "love" ? loveHint : spec.label}
              </div>
            ))}
          </div>
        </div>
        <div
          className={`relative w-[168px] h-[126px] rounded-xl overflow-hidden border transition-colors ${
            gestureLabel ? "border-cyan-300/60" : "border-white/15"
          } bg-black/60`}
        >
          {/* 自拍镜像 */}
          <video
            ref={videoRef}
            muted
            playsInline
            className="absolute inset-0 w-full h-full object-cover"
            style={{ transform: "scaleX(-1)" }}
          />
          <canvas
            ref={previewCanvasRef}
            width={168}
            height={126}
            className="absolute inset-0 w-full h-full"
            style={{ transform: "scaleX(-1)" }}
          />
        </div>
      </div>
    </>
  );
}
