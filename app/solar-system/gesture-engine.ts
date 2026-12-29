/**
 * 手势交互引擎（纯函数、零依赖，node --test 可直接加载）。
 *
 * step(state, frame) → { state, intents, view }
 * - state：判别联合 mode（idle | hover | press | drag | zoom）+ 手轨迹 / 滤波 / 命令蓄力簿记；
 * - intents：交给场景与页面执行的动作（轨道旋转、惯性、缩放、选中、命令）；
 * - view：HUD 绘制所需的一切（光标、模式、吸附目标、蓄力进度）。
 *
 * 交互依据：One Euro 滤波（Casiez, CHI 2012）、气泡光标（Grossman & Balakrishnan, 2005）、
 * 捏合 = 直接操作（visionOS：按下锁定目标、位移超过 slop 才算拖动、松手带惯性）。
 */

export type Vec = { x: number; y: number };

export type HandSample = {
  gesture: string; // MediaPipe 分类名
  score: number; // 分类置信度 0..1
  pinchRatio: number; // 拇指尖—食指尖距离 / 手掌尺寸（已校正宽高比）
  reach: number; // 腕—食指尖距离 / 手掌尺寸（握拳时 < 1）
  cursor: Vec; // 掌心 0..1（x 已镜像）
  width: number; // 食指根—小指根的投影距离 / 手掌尺寸（侧掌时明显变小）
  extend: number; // 腕—中指尖距离 / 手掌尺寸（手指伸直时大）
  tip: Vec; // 中指尖 0..1（x 已镜像），手腕扇动时位移远大于掌心
};

/** 屏幕像素（client 坐标）下天体的投影圆盘 */
export type Target = { id: string; x: number; y: number; r: number };

export type CameraFrame = {
  t: number; // ms
  hands: HandSample[];
  viewport: { w: number; h: number };
  targets: () => Target[];
};

export type Intent =
  | { type: "orbit"; dx: number; dy: number } // 弧度
  | { type: "fling"; vx: number; vy: number } // 弧度 / 秒
  | { type: "stop" }
  | { type: "zoom"; factor: number } // < 1 拉近
  | { type: "select"; id: string | null }
  | { type: "dismiss" } // 侧掌左右挥：取消当前选中
  | { type: "command"; name: string };

// ---------- 离散手势表 ----------

export type CommandSpec = {
  command: string;
  label: string;
  emoji: string;
  holdMs: number;
  repeatMs?: number;
};

export const GESTURE_COMMANDS: Record<string, CommandSpec> = {
  Closed_Fist: { command: "pause", label: "暂停 / 播放", emoji: "✊", holdMs: 600 },
  Thumb_Up: { command: "speedUp", label: "加速", emoji: "👍", holdMs: 600, repeatMs: 900 },
  Thumb_Down: { command: "speedDown", label: "减速", emoji: "👎", holdMs: 600, repeatMs: 900 },
  Victory: { command: "overview", label: "回到全景", emoji: "✌️", holdMs: 600 },
  ILoveYou: { command: "love", label: "彩蛋", emoji: "🤟", holdMs: 600 },
};

// ---------- 阈值（多数是经验值，需真手调参） ----------

const REACH_MARGIN = 0.18; // 取画面中央 64% 映射到整个屏幕
const MIN_CUTOFF = 1.0; // One Euro：静止时的截止频率 Hz（越小越稳）
const BETA = 0.012; // One Euro：速度系数（越大越跟手）
const D_CUTOFF = 1.0;

const GRACE_MS = 200; // 丢手容忍
const PINCH_ON = 0.32;
const PINCH_OFF = 0.5;
const PINCH_MIN_REACH = 1.15; // 握拳 reach 小，不读作捏合
const PRE_PINCH_MS = 150; // 取捏合前这么久的光标作锚点（手指闭合会带动手掌）

const SLOP_PX = 48;
const TAP_MS = 600;
const ROT_PER_PX = Math.PI; // 乘以 1/viewport.h：拖动一屏高 ≈ 转半圈
const FLING_WINDOW_MS = 150;
const FLING_SKIP_MS = 50; // 忽略松手瞬间的抖动
const FLING_MIN_PX_S = 200;

const SNAP_ENTER_PX = 56;
const SNAP_LEAVE_PX = 90;
const SNAP_SWITCH_PX = 12; // 另一个目标要近这么多才抢走吸附

const SWIPE_WINDOW_MS = 300;
const SWIPE_MIN_DX = 0.2; // 指尖横向位移，画面宽度的比例（与窗口大小无关）
const SWIPE_MAX_SLOPE = 0.7; // |dy| / |dx| 上限（手腕扇动走弧线，留些余量）
const SWIPE_MIN_BLADE = 0.5; // 窗口内侧掌的帧占比（运动模糊时关节点会飘）
const BLADE_MAX_WIDTH = 0.45; // 官方示例图里正对镜头的手是 0.71~0.95
const BLADE_MIN_EXTEND = 1.5; // 伸直约 2.4，蜷起约 0.6~0.7
const SWIPE_COOLDOWN_MS = 800; // 防止收手的回程再触发一次

const ZOOM_CLAMP = 0.08;
const ZOOM_DEADBAND = 0.004;

const CMD_MIN_SCORE = 0.6;
const CMD_AFTER_PINCH_MS = 400;
const CMD_RELEASE_MS = 200; // 手势短暂丢失不算松开（防一次按住触发两次）

/** 侧掌：手掌侧棱朝向摄像头且手指伸直 */
const isBlade = (h: HandSample) => h.width < BLADE_MAX_WIDTH && h.extend > BLADE_MIN_EXTEND;

// ---------- 状态 ----------

export type Mode =
  | { kind: "idle" }
  | { kind: "hover" }
  | { kind: "press"; since: number; anchor: Vec; down: Vec; latched: string | null }
  | { kind: "drag"; last: Vec; trail: { t: number; x: number; y: number }[] }
  | { kind: "zoom"; dist: number };

type Euro = { x: number; dx: number; t: number };
type Track = { x: number; y: number; pinching: boolean }; // [0] = 主手
type Hold = { gesture: string; since: number; fired: boolean; lastFire: number; missSince: number | null };

export type View = {
  cursor: Vec | null;
  mode: Mode["kind"];
  target: Target | null;
  hold: { gesture: string; progress: number } | null;
  canTap: boolean; // press 中且现在松开仍算轻点
  blade: boolean; // 当前主手是侧掌（给 HUD 反馈姿势是否被认出）
};

export type State = {
  mode: Mode;
  tracks: Track[];
  fx: Euro | null;
  fy: Euro | null;
  trail: { t: number; x: number; y: number; snap: string | null }[];
  snap: string | null;
  hold: Hold | null;
  swipe: { t: number; x: number; y: number; blade: boolean }[];
  swipedAt: number;
  lastSeen: number;
  pinchEnd: number;
  view: View;
};

export const IDLE_VIEW: View = { cursor: null, mode: "idle", target: null, hold: null, canTap: false, blade: false };

export function createState(): State {
  return {
    mode: { kind: "idle" },
    tracks: [],
    fx: null,
    fy: null,
    trail: [],
    snap: null,
    hold: null,
    swipe: [],
    swipedAt: -Infinity,
    lastSeen: -Infinity,
    pinchEnd: -Infinity,
    view: IDLE_VIEW,
  };
}

// ---------- 小工具 ----------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const gain = (v: number) => clamp((v - REACH_MARGIN) / (1 - 2 * REACH_MARGIN), 0, 1);

const lpAlpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff) / dt);

function euro(prev: Euro | null, raw: number, t: number): Euro {
  if (!prev) return { x: raw, dx: 0, t };
  const dt = Math.max((t - prev.t) / 1000, 1e-3);
  const dx = prev.dx + lpAlpha(D_CUTOFF, dt) * ((raw - prev.x) / dt - prev.dx);
  const x = prev.x + lpAlpha(MIN_CUTOFF + BETA * Math.abs(dx), dt) * (raw - prev.x);
  return { x, dx, t };
}

/** 主手 = 离上一帧主手最近的那只；每只手继承对应旧轨迹的捏合状态（单手时取最近的旧轨迹） */
function matchHands(prev: Track[], hands: HandSample[]) {
  const hs = hands.slice(0, 2);
  if (prev.length && hs.length === 2 && dist(hs[1].cursor, prev[0]) < dist(hs[0].cursor, prev[0])) hs.reverse();
  return hs.map((hand, i) => {
    const src = hs.length === 1 ? prev.reduce<Track | undefined>((m, c) => (!m || dist(hand.cursor, c) < dist(hand.cursor, m) ? c : m), undefined) : prev[i];
    const was = src?.pinching ?? false;
    const pinching = was ? hand.pinchRatio < PINCH_OFF : hand.pinchRatio < PINCH_ON && hand.reach > PINCH_MIN_REACH;
    return { hand, pinching, edge: pinching && !was };
  });
}

/** 气泡光标：最近的圆盘边缘 ≤56px 吸附；已吸附目标 ≤90px 内保持，除非别的明显更近 */
function snapTo(cursor: Vec, current: string | null, targets: Target[]): string | null {
  // 光标同时在几个圆盘里时，小的那个盖在上面（如地球前面的月球）；
  // 被挡住的目标已由 targets() 过滤掉
  const edge = (t: Target) => {
    const gap = Math.hypot(t.x - cursor.x, t.y - cursor.y) - t.r;
    return gap <= 0 ? t.r - 1e6 : gap;
  };
  let best: Target | null = null;
  let cur: Target | null = null;
  for (const t of targets) {
    if (t.id === current) cur = t;
    if (edge(t) <= SNAP_ENTER_PX && (!best || edge(t) < edge(best))) best = t;
  }
  if (cur && edge(cur) <= SNAP_LEAVE_PX) {
    return best && best.id !== cur.id && edge(best) < edge(cur) - SNAP_SWITCH_PX ? best.id : cur.id;
  }
  return best ? best.id : null;
}

/** 离散手势：按住确认，一次按住只触发一次（可重复的按 repeatMs 重复）；松开后才重新上膛 */
function stepHold(prev: Hold | null, gesture: string | null, t: number, out: Intent[]): Hold | null {
  const spec = gesture ? GESTURE_COMMANDS[gesture] : undefined;
  if (!spec || !gesture) {
    if (!prev) return null;
    const missSince = prev.missSince ?? t;
    return t - missSince > CMD_RELEASE_MS ? null : { ...prev, missSince };
  }
  const hold: Hold =
    prev && prev.gesture === gesture
      ? { ...prev, missSince: null }
      : { gesture, since: t, fired: false, lastFire: 0, missSince: null };
  if (!hold.fired && t - hold.since >= spec.holdMs) {
    out.push({ type: "command", name: spec.command });
    return { ...hold, fired: true, lastFire: t };
  }
  if (hold.fired && spec.repeatMs && t - hold.lastFire >= spec.repeatMs) {
    out.push({ type: "command", name: spec.command });
    return { ...hold, lastFire: t };
  }
  return hold;
}

function flingVelocity(trail: { t: number; x: number; y: number }[], now: number, h: number) {
  const win = trail.filter((p) => p.t >= now - FLING_WINDOW_MS && p.t <= now - FLING_SKIP_MS);
  if (win.length < 2) return null;
  const a = win[0];
  const b = win[win.length - 1];
  const dt = (b.t - a.t) / 1000;
  if (dt <= 0) return null;
  const vx = (b.x - a.x) / dt;
  const vy = (b.y - a.y) / dt;
  if (Math.hypot(vx, vy) < FLING_MIN_PX_S) return null;
  const k = ROT_PER_PX / h;
  return { vx: vx * k, vy: vy * k };
}

function isSwipe(samples: State["swipe"]) {
  if (samples.length < 3) return false;
  const a = samples[0];
  const b = samples[samples.length - 1];
  const dx = Math.abs(b.x - a.x);
  const blade = samples.filter((p) => p.blade).length / samples.length;
  return dx >= SWIPE_MIN_DX && Math.abs(b.y - a.y) <= dx * SWIPE_MAX_SLOPE && blade >= SWIPE_MIN_BLADE;
}

// ---------- 主函数 ----------

export function step(prev: State, frame: CameraFrame): { state: State; intents: Intent[]; view: View } {
  const { t, hands, viewport } = frame;
  const intents: Intent[] = [];

  if (!hands.length) {
    if (t - prev.lastSeen <= GRACE_MS) return { state: prev, intents, view: prev.view };
    const state = createState();
    return { state, intents, view: state.view };
  }

  const [a, b] = matchHands(prev.tracks, hands);
  const px = (h: HandSample): Vec => ({
    x: gain(h.cursor.x) * viewport.w,
    y: gain(h.cursor.y) * viewport.h,
  });
  const raw = px(a.hand);
  const fx = euro(prev.fx, raw.x, t);
  const fy = euro(prev.fy, raw.y, t);
  const cursor: Vec = { x: fx.x, y: fy.x };
  const targets = frame.targets();
  const both = !!b && a.pinching && b.pinching;

  let mode: Mode = prev.mode.kind === "idle" ? { kind: "hover" } : prev.mode;
  let snap = prev.snap;
  let hold = prev.hold;
  let pinchEnd = prev.pinchEnd;
  let trail = prev.trail;
  let swipe: State["swipe"] = []; // 只在单手悬停时累积
  let swipedAt = prev.swipedAt;

  if (both) {
    const pa = raw;
    const pb = px(b.hand);
    const sep = dist(pa, pb);
    if (mode.kind !== "zoom") {
      if (mode.kind !== "press") intents.push({ type: "stop" });
      mode = { kind: "zoom", dist: sep };
    } else if (mode.dist > 20 && sep > 20) {
      const ratio = mode.dist / sep;
      if (Math.abs(ratio - 1) >= ZOOM_DEADBAND) {
        intents.push({ type: "zoom", factor: clamp(ratio, 1 - ZOOM_CLAMP, 1 + ZOOM_CLAMP) });
        mode = { kind: "zoom", dist: sep };
      }
    }
    hold = null;
    snap = null;
  } else {
    if (mode.kind === "zoom") {
      mode = { kind: "hover" };
      pinchEnd = t;
    }
    if (mode.kind === "hover") {
      snap = snapTo(cursor, snap, targets);
      if (a.edge) {
        const pre =
          [...prev.trail].reverse().find((p) => p.t <= t - PRE_PINCH_MS) ?? prev.trail[0] ?? { ...cursor, snap };
        mode = { kind: "press", since: t, anchor: { x: pre.x, y: pre.y }, down: cursor, latched: pre.snap };
        intents.push({ type: "stop" });
        hold = null;
      } else {
        trail = [...prev.trail.filter((p) => p.t > t - 400), { t, x: cursor.x, y: cursor.y, snap }];
        const eligible = !a.pinching && !b && a.hand.score >= CMD_MIN_SCORE && t - pinchEnd > CMD_AFTER_PINCH_MS;
        hold = stepHold(hold, eligible ? a.hand.gesture : null, t, intents);
        if (!a.pinching && !b && t - pinchEnd > CMD_AFTER_PINCH_MS && t - swipedAt > SWIPE_COOLDOWN_MS) {
          const { x, y } = a.hand.tip;
          swipe = [...prev.swipe.filter((p) => p.t >= t - SWIPE_WINDOW_MS), { t, x, y, blade: isBlade(a.hand) }];
          if (isSwipe(swipe)) {
            intents.push({ type: "dismiss" });
            swipedAt = t;
            swipe = [];
          }
        }
      }
    } else if (mode.kind === "press") {
      if (!a.pinching) {
        if (t - mode.since <= TAP_MS) intents.push({ type: "select", id: mode.latched });
        mode = { kind: "hover" };
        pinchEnd = t;
        snap = null;
      } else if (dist(cursor, mode.down) > SLOP_PX) {
        mode = { kind: "drag", last: cursor, trail: [{ t, x: cursor.x, y: cursor.y }] };
      }
    } else if (mode.kind === "drag") {
      if (!a.pinching) {
        const v = flingVelocity(mode.trail, t, viewport.h);
        if (v) intents.push({ type: "fling", ...v });
        mode = { kind: "hover" };
        pinchEnd = t;
        snap = null;
      } else {
        const k = ROT_PER_PX / viewport.h;
        intents.push({ type: "orbit", dx: (cursor.x - mode.last.x) * k, dy: (cursor.y - mode.last.y) * k });
        mode = {
          kind: "drag",
          last: cursor,
          trail: [...mode.trail.filter((p) => p.t > t - 400), { t, x: cursor.x, y: cursor.y }],
        };
      }
    }
    if (mode.kind !== "hover") {
      hold = null;
      trail = [];
    }
  }

  const spec = hold ? GESTURE_COMMANDS[hold.gesture] : undefined;
  const find = (id: string | null) => (id ? (targets.find((x) => x.id === id) ?? null) : null);
  const view: View = {
    canTap: mode.kind === "press" && t - mode.since <= TAP_MS,
    blade: mode.kind === "hover" && isBlade(a.hand),
    cursor:
      mode.kind === "press"
        ? mode.anchor
        : mode.kind === "zoom" && b
          ? { x: (raw.x + px(b.hand).x) / 2, y: (raw.y + px(b.hand).y) / 2 }
          : cursor,
    mode: mode.kind,
    target: mode.kind === "hover" ? find(snap) : mode.kind === "press" ? find(mode.latched) : null,
    hold:
      hold && spec
        ? { gesture: hold.gesture, progress: hold.fired ? 1 : clamp((t - hold.since) / spec.holdMs, 0, 1) }
        : null,
  };

  const state: State = {
    mode,
    tracks: [a, ...(b ? [b] : [])].map((h) => ({ x: h.hand.cursor.x, y: h.hand.cursor.y, pinching: h.pinching })),
    fx,
    fy,
    trail,
    snap,
    hold,
    swipe,
    swipedAt,
    lastSeen: t,
    pinchEnd,
    view,
  };
  return { state, intents, view };
}
