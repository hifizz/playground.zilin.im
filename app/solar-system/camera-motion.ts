/**
 * 手势相机运动：手势意图以相机帧率（~30fps）到达，这里按显示帧率平滑落地。
 *
 * - orbit：累加成「待转角度」，每帧按指数衰减消费一部分（输入越密越顺滑）；
 * - fling：松手后的角速度，指数衰减（触摸滚动的惯性）；
 * - zoom：在 log 距离空间缓动；
 * - stop：清空速度与待转量（按下抓停、鼠标介入、相机动画开始时调用）。
 * 所有量都乘 dt，帧率无关；极角与距离始终夹在 controls 的限制内。
 */

import * as THREE from "three";

const DRAIN_RATE = 16; // 1/s：待转量每秒被消费的速率常数
const FLING_DECAY = 3; // 1/s：惯性速度衰减（约 0.23s 后剩 50%）
const EPS = 1e-4;
const POLE = 0.05;

type Limits = { target: THREE.Vector3; minDistance: number; maxDistance: number };

export type CameraMotion = {
  orbit(dx: number, dy: number): void; // 弧度，正 dx = 内容向右转
  fling(vx: number, vy: number): void; // 弧度 / 秒
  zoom(factor: number): void; // < 1 拉近
  stop(): void;
  update(dt: number): void;
};

export function createCameraMotion(camera: THREE.Camera, controls: Limits): CameraMotion {
  let pendYaw = 0;
  let pendPitch = 0;
  let pendLog = 0;
  let velYaw = 0;
  let velPitch = 0;
  const offset = new THREE.Vector3();
  const sph = new THREE.Spherical();

  const idle = () =>
    Math.abs(pendYaw) + Math.abs(pendPitch) + Math.abs(pendLog) + Math.abs(velYaw) + Math.abs(velPitch) < EPS;

  return {
    orbit(dx, dy) {
      pendYaw += dx;
      pendPitch += dy;
    },
    fling(vx, vy) {
      velYaw = vx;
      velPitch = vy;
    },
    zoom(factor) {
      pendLog += Math.log(factor);
    },
    stop() {
      pendYaw = pendPitch = pendLog = velYaw = velPitch = 0;
    },
    update(dt) {
      if (idle()) return;
      const k = 1 - Math.exp(-DRAIN_RATE * dt);
      const dYaw = pendYaw * k + velYaw * dt;
      const dPitch = pendPitch * k + velPitch * dt;
      const dLog = pendLog * k;
      pendYaw -= pendYaw * k;
      pendPitch -= pendPitch * k;
      pendLog -= dLog;
      const decay = Math.exp(-FLING_DECAY * dt);
      velYaw *= decay;
      velPitch *= decay;

      offset.copy(camera.position).sub(controls.target);
      sph.setFromVector3(offset);
      sph.theta -= dYaw;
      const phi = sph.phi - dPitch;
      sph.phi = THREE.MathUtils.clamp(phi, POLE, Math.PI - POLE);
      if (sph.phi !== phi) velPitch = pendPitch = 0; // 撞极点：别再顶
      const radius = sph.radius * Math.exp(dLog);
      sph.radius = THREE.MathUtils.clamp(radius, controls.minDistance, controls.maxDistance);
      if (sph.radius !== radius) pendLog = 0;
      camera.position.copy(controls.target).add(offset.setFromSpherical(sph));

      if (Math.abs(velYaw) < 0.01) velYaw = 0;
      if (Math.abs(velPitch) < 0.01) velPitch = 0;
      if (Math.abs(pendYaw) < EPS) pendYaw = 0;
      if (Math.abs(pendPitch) < EPS) pendPitch = 0;
      if (Math.abs(pendLog) < EPS) pendLog = 0;
    },
  };
}

/** 供场景的 targets() 使用：把命中球所属天体投影成屏幕圆盘；跳过相机背后与被太阳盘面遮住的 */
export type ProjectedTarget = { id: string; x: number; y: number; r: number };

export function projectTargets(
  camera: THREE.PerspectiveCamera,
  rect: DOMRect,
  hits: THREE.Object3D[],
): ProjectedTarget[] {
  camera.updateMatrixWorld();
  const pxPerUnit = rect.height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const p = new THREE.Vector3();
  const out: (ProjectedTarget & { depth: number })[] = [];
  for (const hit of hits) {
    hit.getWorldPosition(p);
    const depth = -p.applyMatrix4(camera.matrixWorldInverse).z;
    if (depth <= camera.near) continue;
    hit.getWorldPosition(p).project(camera);
    out.push({
      id: hit.userData.bodyId as string,
      x: rect.left + ((p.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - p.y) / 2) * rect.height,
      r: ((hit.userData.bodyRadius as number) / depth) * pxPerUnit,
      depth,
    });
  }
  const sun = out.find((t) => t.id === "sun");
  return out
    .filter((t) => !sun || t === sun || t.depth < sun.depth || Math.hypot(t.x - sun.x, t.y - sun.y) > sun.r)
    .map(({ id, x, y, r }) => ({ id, x, y, r }));
}
