import test from "node:test";
import assert from "node:assert/strict";
import { createState, step } from "./gesture-engine.ts";

const VIEW = { w: 1000, h: 800 };
const DT = 33;
const EARTH = { id: "earth", x: 500, y: 400, r: 20 };
const TARGETS = [EARTH, { id: "mars", x: 800, y: 200, r: 12 }];

// 原始 cursor 0.5 ↔ 屏幕中心；0.18..0.82 覆盖整屏
const hand = (over = {}) => ({
  gesture: "Open_Palm",
  score: 0.9,
  pinchRatio: 0.9,
  reach: 1.6,
  cursor: { x: 0.5, y: 0.5 },
  width: 0.75,
  extend: 1.9,
  tip: { x: 0.5, y: 0.3 },
  ...over,
});
const PINCH = { pinchRatio: 0.2 };

function rig() {
  let state = createState();
  let t = 1000;
  const intents = [];
  const views = [];
  const feed = (hands, dt = DT) => {
    t += dt;
    const out = step(state, { t, hands: [hands].flat(), viewport: VIEW, targets: () => TARGETS });
    state = out.state;
    intents.push(...out.intents);
    views.push(out.view);
    return out;
  };
  const repeat = (n, make) => {
    for (let i = 0; i < n; i++) feed(make(i));
  };
  const of = (type) => intents.filter((i) => i.type === type);
  return { feed, repeat, of, intents, views, get state() { return state; }, get t() { return t; } };
}

test("tap selects the latched target even if the palm drifts while pinching", () => {
  const r = rig();
  r.repeat(12, () => hand()); // 悬停到地球上，吸附
  assert.equal(r.views.at(-1).target?.id, "earth");
  // 手指闭合（还没过阈值）的 ~150ms 里手掌飘离目标，之后才判定捏合
  r.repeat(5, (i) => hand({ pinchRatio: 0.6 - 0.02 * i, cursor: { x: 0.5 + 0.01 * (i + 1), y: 0.5 } }));
  r.repeat(4, () => hand({ ...PINCH, cursor: { x: 0.55, y: 0.5 } }));
  r.repeat(2, () => hand({ cursor: { x: 0.55, y: 0.5 } })); // 松开
  assert.deepEqual(r.of("select"), [{ type: "select", id: "earth" }]);
  assert.equal(r.of("stop").length, 1);
  assert.equal(r.of("fling").length, 0);
});

test("tap on empty space deselects", () => {
  const r = rig();
  r.repeat(12, () => hand({ cursor: { x: 0.2, y: 0.8 } }));
  r.repeat(3, () => hand({ ...PINCH, cursor: { x: 0.2, y: 0.8 } }));
  r.repeat(2, () => hand({ cursor: { x: 0.2, y: 0.8 } }));
  assert.deepEqual(r.of("select"), [{ type: "select", id: null }]);
});

test("drag orbits, release flings; no select", () => {
  const r = rig();
  r.repeat(12, () => hand());
  r.repeat(3, () => hand(PINCH));
  r.repeat(14, (i) => hand({ ...PINCH, cursor: { x: 0.5 + 0.012 * (i + 1), y: 0.5 } }));
  assert.equal(r.views.at(-1).mode, "drag");
  const orbits = r.of("orbit");
  assert.ok(orbits.length > 5);
  assert.ok(orbits.every((o) => o.dx > 0));
  r.repeat(1, () => hand({ cursor: { x: 0.68, y: 0.5 } })); // 松手
  const fling = r.of("fling");
  assert.equal(fling.length, 1);
  assert.ok(fling[0].vx > 0);
  assert.equal(r.of("select").length, 0);
});

test("drag followed by a still hand at release does not fling", () => {
  const r = rig();
  r.repeat(12, () => hand());
  r.repeat(3, () => hand(PINCH));
  r.repeat(8, (i) => hand({ ...PINCH, cursor: { x: 0.5 + 0.015 * (i + 1), y: 0.5 } }));
  r.repeat(8, () => hand({ ...PINCH, cursor: { x: 0.62, y: 0.5 } })); // 停住
  r.feed(hand({ cursor: { x: 0.62, y: 0.5 } }));
  assert.equal(r.of("fling").length, 0);
});

test("one missed frame keeps the drag", () => {
  const r = rig();
  r.repeat(12, () => hand());
  r.repeat(3, () => hand(PINCH));
  r.repeat(8, (i) => hand({ ...PINCH, cursor: { x: 0.5 + 0.012 * (i + 1), y: 0.5 } }));
  assert.equal(r.views.at(-1).mode, "drag");
  r.feed([]);
  assert.equal(r.views.at(-1).mode, "drag");
  r.repeat(3, (i) => hand({ ...PINCH, cursor: { x: 0.6 + 0.012 * (i + 1), y: 0.5 } }));
  assert.equal(r.views.at(-1).mode, "drag");
  assert.equal(r.of("select").length, 0);
  // 超过容忍期则回到 idle
  r.feed([], 300);
  assert.equal(r.views.at(-1).mode, "idle");
});

test("swapping hands[0]/hands[1] does not move the cursor or break the pinch", () => {
  const r = rig();
  const left = (over = {}) => hand({ cursor: { x: 0.3, y: 0.5 }, ...over });
  const right = (over = {}) => hand({ cursor: { x: 0.7, y: 0.5 }, ...over });
  r.repeat(12, () => [left(), right()]);
  const before = r.views.at(-1).cursor;
  r.repeat(3, () => [left(PINCH), right()]);
  r.repeat(3, () => [right(), left(PINCH)]); // 顺序交换
  const after = r.views.at(-1);
  assert.ok(Math.abs(after.cursor.x - before.x) < 40, `cursor jumped ${before.x} → ${after.cursor.x}`);
  assert.notEqual(after.mode, "zoom");
});

test("a closed fist is not a pinch", () => {
  const r = rig();
  r.repeat(10, () => hand({ gesture: "Closed_Fist", pinchRatio: 0.15, reach: 0.9 }));
  assert.equal(r.views.at(-1).mode, "hover");
  assert.equal(r.of("stop").length, 0);
});

test("held fist fires pause exactly once", () => {
  const r = rig();
  r.repeat(90, () => hand({ gesture: "Closed_Fist", pinchRatio: 0.15, reach: 0.9 })); // ≈3s
  assert.deepEqual(r.of("command"), [{ type: "command", name: "pause" }]);
  // 松开再握才会再次触发
  r.repeat(10, () => hand());
  r.repeat(30, () => hand({ gesture: "Closed_Fist", pinchRatio: 0.15, reach: 0.9 }));
  assert.equal(r.of("command").length, 2);
});

test("a one-frame classifier flicker does not double-fire", () => {
  const r = rig();
  const fist = () => hand({ gesture: "Closed_Fist", pinchRatio: 0.15, reach: 0.9 });
  r.repeat(25, fist);
  r.feed(hand({ gesture: "None" }));
  r.repeat(40, fist);
  assert.equal(r.of("command").length, 1);
});

test("thumb up repeats every ~900ms while held", () => {
  const r = rig();
  r.repeat(100, () => hand({ gesture: "Thumb_Up" })); // ≈3.3s
  const n = r.of("command").length;
  assert.ok(n >= 3 && n <= 4, `fired ${n}`);
  assert.ok(r.of("command").every((c) => c.name === "speedUp"));
});

test("commands are blocked right after a pinch ends", () => {
  const r = rig();
  r.repeat(12, () => hand());
  r.repeat(3, () => hand(PINCH));
  r.repeat(2, () => hand({ gesture: "Closed_Fist", reach: 0.9 }));
  assert.equal(r.views.at(-1).hold, null);
});

test("two-hand pinch zooms; releasing does not select", () => {
  const r = rig();
  const L = (x, over = {}) => hand({ cursor: { x, y: 0.5 }, ...PINCH, ...over });
  r.repeat(10, () => [hand({ cursor: { x: 0.4, y: 0.5 } }), hand({ cursor: { x: 0.6, y: 0.5 } })]);
  r.repeat(4, () => [L(0.4), L(0.6)]);
  assert.equal(r.views.at(-1).mode, "zoom");
  r.repeat(10, (i) => [L(0.4 - 0.01 * i), L(0.6 + 0.01 * i)]); // 拉开 → 拉近
  const zooms = r.of("zoom");
  assert.ok(zooms.length > 3);
  assert.ok(zooms.every((z) => z.factor < 1 && z.factor >= 0.92));
  // 先松一只手，再松另一只
  r.repeat(3, () => [hand({ cursor: { x: 0.3, y: 0.5 } }), L(0.7)]);
  r.repeat(3, () => [hand({ cursor: { x: 0.3, y: 0.5 } }), hand({ cursor: { x: 0.7, y: 0.5 } })]);
  assert.equal(r.of("select").length, 0);
  assert.equal(r.of("orbit").length, 0);
  assert.equal(r.views.at(-1).mode, "hover");
});

test("zoom → one hand stays pinched does not start a press", () => {
  const r = rig();
  const L = (x) => hand({ cursor: { x, y: 0.5 }, ...PINCH });
  r.repeat(10, () => [hand({ cursor: { x: 0.4, y: 0.5 } }), hand({ cursor: { x: 0.6, y: 0.5 } })]);
  r.repeat(4, () => [L(0.4), L(0.6)]);
  r.repeat(10, () => [hand({ cursor: { x: 0.4, y: 0.5 } }), L(0.6)]); // 一只松开，另一只仍捏着
  assert.equal(r.views.at(-1).mode, "hover");
  assert.equal(r.of("select").length, 0);
});

// ---------- 侧掌左右挥取消 ----------
const BLADE = { width: 0.25, extend: 1.9 };
const FACING = { width: 0.8, extend: 2.2 };
// xs 是中指尖轨迹；掌心按手腕扇动只走其中 1/4
const swipeRun = (xs, pose) => {
  let state = createState();
  const intents = [];
  xs.forEach((x, i) => {
    const out = step(state, {
      t: 1000 + i * 33,
      hands: [{ gesture: "None", score: 0.9, pinchRatio: 0.9, reach: 1.8, ...pose,
        cursor: { x: 0.5 + (x - 0.5) / 4, y: 0.6 }, tip: { x, y: 0.4 } }],
      viewport: { w: 1600, h: 1000 },
      targets: () => [],
    });
    state = out.state;
    intents.push(...out.intents);
  });
  return intents.filter((i) => i.type === "dismiss").length;
};
const line = (from, to, n) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

test("an edge-on swipe dismisses once in either direction, return stroke included", () => {
  assert.equal(swipeRun([...line(0.3, 0.65, 8), ...line(0.65, 0.3, 8)], BLADE), 1);
  assert.equal(swipeRun(line(0.65, 0.3, 8), BLADE), 1);
});

test("slow edge-on movement does not dismiss", () => {
  assert.equal(swipeRun(line(0.3, 0.65, 40), BLADE), 0);
});

test("a fast swipe with the palm facing the camera does not dismiss", () => {
  assert.equal(swipeRun(line(0.3, 0.65, 8), FACING), 0);
});

test("a fast swipe with a side-on fist does not dismiss", () => {
  assert.equal(swipeRun(line(0.3, 0.65, 8), { width: 0.3, extend: 0.7 }), 0);
});

test("a small disc in front of a big one wins the snap, even when the big one is held", () => {
  const big = { id: "earth", x: 500, y: 400, r: 200 };
  const small = { id: "moon", x: 600, y: 400, r: 30 };
  let state = createState();
  const at = (px, i) => {
    const raw = (v, size) => 0.18 + (v / size) * 0.64;
    const out = step(state, {
      t: 1000 + i * 33,
      hands: [hand({ cursor: { x: raw(px, 1000), y: raw(400, 800) } })],
      viewport: VIEW,
      targets: () => [big, small],
    });
    state = out.state;
    return out.view.target?.id;
  };
  let seen;
  for (let i = 0; i < 20; i++) seen = at(450, i);
  assert.equal(seen, "earth");
  for (let i = 20; i < 60; i++) seen = at(600, i);
  assert.equal(seen, "moon");
});
