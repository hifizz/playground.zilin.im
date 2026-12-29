/**
 * 太阳系 3D 场景（原生 Three.js，不依赖 R3F）。
 *
 * 架构：createSolarSystem() 在 useEffect 中调用，返回一组命令式句柄
 * （聚焦星球 / 调速 / 开关轨道标签 / 销毁），React 侧只管 UI 状态。
 *
 * 动画要点：
 * - 公转角速度 ∝ 1/真实公转周期，自转角速度 ∝ 1/真实自转周期（等比压缩，
 *   金星/天王星按真实数据逆行），轴倾角按真实角度摆放。
 * - 开场相机从远处推入 + 无操作时缓慢自动环绕（拖动即接管，闲置后恢复）。
 * - 点击星球：星球弹性放大 1.28 倍，相机沿当前视线方向飞近并持续跟随
 *   该星球公转；再次点击空白处或关闭面板，相机飞回全景。
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createCameraMotion, projectTargets, type ProjectedTarget } from "./camera-motion";
import { addRingShadows } from "./ring-shadow";
import {
  CSS2DObject,
  CSS2DRenderer,
} from "three/addons/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { BODIES, MOON, type Body } from "./planets";
import {
  createBodyCanvas,
  createCityLightsCanvas,
  createCloudCanvas,
  createGlowCanvas,
  createRingCanvas,
  createStarCanvas,
} from "./textures";

export type SolarSystemHandles = {
  focus(id: string | null): void;
  setTimeScale(v: number): void;
  setPaused(v: boolean): void;
  setShowOrbits(v: boolean): void;
  setShowLabels(v: boolean): void;
  /** 音画联动：传入取能量函数（0..1），太阳亮度/辉光/bloom 随之呼吸；null 解绑 */
  bindAudioLevel(fn: (() => number) | null): void;
  resetView(): void;
  // —— 手势控制 API ——
  targets(): ProjectedTarget[]; // 可选中天体的屏幕投影（client 坐标）
  orbitBy(dx: number, dy: number): void; // 绕目标点旋转相机（弧度，平滑落地）
  flingBy(vx: number, vy: number): void; // 惯性：角速度 rad/s，自行衰减
  stopMotion(): void; // 抓停惯性与待转量
  dollyBy(factor: number): void; // 距离乘因子（<1 拉近，log 空间缓动）
  hoverBody(id: string | null): void; // 外部驱动悬停高亮
  /** 比例真相：true = 尺寸与距离 morph 到真实比例（1 AU = 55 单位） */
  setTrueScale(v: boolean): void;
  dispose(): void;
};

type PlanetNode = {
  body: Body;
  anchor: THREE.Group; // 位于轨道上的锚点（含标签、命中球）
  tiltGroup: THREE.Group; // 轴倾角容器（含球体与环，选中时整体缩放）
  mesh: THREE.Mesh; // 球体本体（绕自身 Y 轴自转）
  hit: THREE.Mesh; // 放大的隐形命中球，方便点击小星球
  label: CSS2DObject;
  angle: number; // 当前公转角
  orbitSpeed: number; // rad / 模拟天
  spinSpeed: number; // rad / 模拟天（视觉压缩）
};

const ORBIT_DAYS_PER_SEC = 4; // 1x 速度下每秒推进 4 个模拟天（地球年 ≈ 91s）
const SPIN_VISUAL = 0.09; // 自转视觉压缩：地球 1x 下约 0.36 转/秒
const DEFAULT_CAM = new THREE.Vector3(0, 24, 46);
const IDLE_RESUME_MS = 18000;

// 「比例真相」：真实比例下 1 AU 的场景单位。太阳半径 ≈ 0.26 单位，
// 地球半径 ≈ 0.0023 单位（一粒尘埃），海王星轨道 ≈ 1654 单位。
const AU_UNIT = 55;
const KM_PER_AU = 149.6e6;
const TRUE_CAM = new THREE.Vector3(0, 1500, 2500);

// 哈雷彗星椭圆轨道（压缩比例）：近日点 5.6 / 远日点 34.4，逆行，轨道面倾斜
const COMET = {
  a: 20, // 半长轴
  e: 0.72, // 离心率
  incline: 0.34, // 轨道面倾角（弧度）
  periodDays: 250, // 压缩后的公转周期（模拟天）
};

// ---------- 太阳：GLSL 3D 噪声动态日面（输出 >1 的 HDR 颜色喂给 bloom） ----------

const SUN_VERT = /* glsl */ `
  varying vec3 vObjPos;
  varying vec3 vVNormal;
  varying vec3 vVPos;
  void main() {
    vObjPos = position;
    vVNormal = normalMatrix * normal;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vVPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const SUN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAudio; // 音频能量 0..1，驱动整体亮度
  varying vec3 vObjPos;
  varying vec3 vVNormal;
  varying vec3 vVPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
    return s;
  }

  void main() {
    // 用球面方向做 3D 噪声采样，天然无缝；双层流动 = 翻滚的日面
    vec3 dir = normalize(vObjPos);
    float n = fbm(dir * 3.5 + vec3(uTime * 0.05, uTime * 0.03, -uTime * 0.02));
    float cell = fbm(dir * 11.0 - vec3(0.0, uTime * 0.06, uTime * 0.04));
    float t = clamp(n * 1.1 + cell * 0.55 - 0.3, 0.0, 1.0);

    vec3 col = mix(vec3(1.0, 0.96, 0.78), vec3(0.98, 0.52, 0.1), t);
    col = mix(col, vec3(0.72, 0.16, 0.02), smoothstep(0.55, 1.0, t));

    // 边缘菲涅尔增亮：轮廓烧起来，交给 bloom 晕开（盘面压亮度，保住米粒组织细节）
    float rim = pow(1.0 - clamp(dot(normalize(-vVPos), normalize(vVNormal)), 0.0, 1.0), 2.2);
    gl_FragColor = vec4(col * (0.8 + rim * 1.1) * (1.0 + uAudio * 0.45), 1.0);
  }
`;

// ---------- 地球大气：BackSide 菲涅尔辉光壳（向阳面亮、背阳面暗） ----------

const ATMO_VERT = /* glsl */ `
  varying vec3 vVNormal;
  void main() {
    vVNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform vec3 uSunDirView; // 视线空间太阳方向
  varying vec3 vVNormal;
  void main() {
    float rim = pow(0.66 - dot(vVNormal, vec3(0.0, 0.0, 1.0)), 3.8);
    // 大气散射沿太阳方向渐亮，夜侧只留微光，避免均匀「蓝色甜甜圈」
    float day = 0.18 + 0.82 * clamp(dot(normalize(vVNormal), normalize(uSunDirView)) * 1.3 + 0.4, 0.0, 1.0);
    gl_FragColor = vec4(vec3(0.28, 0.56, 1.0) * 1.55, 1.0) * max(rim, 0.0) * day;
  }
`;

// 真实行星贴图（Solar System Scope · CC BY 4.0，2K）：异步渐进加载，
// 程序化贴图做首帧占位与离线兜底
const REAL_TEX: Record<string, string> = {
  mercury: "2k_mercury.jpg",
  venus: "2k_venus_atmosphere.jpg",
  earth: "2k_earth_daymap.jpg",
  mars: "2k_mars.jpg",
  jupiter: "2k_jupiter.jpg",
  saturn: "2k_saturn.jpg",
  uranus: "2k_uranus.jpg",
  neptune: "2k_neptune.jpg",
};

// ---------- God Rays：屏幕空间径向散射（crepuscular rays） ----------
// 原理：沿「像素 → 太阳屏幕位置」的射线累加采样。采样只认太阳投影圆盘内的
// 亮部（否则明亮的行星会被沿径向抹成一串珠子状的重影）；行星挡住太阳时，
// 圆盘内的剪影缺口仍会拉出光束阴影。每像素抖动采样起点，掩盖 48 步的色带。

const GODRAYS_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uLightPos: { value: new THREE.Vector2(0.5, 0.5) }, // 太阳的屏幕坐标 0..1
    uIntensity: { value: 0 }, // 太阳出画面 / 在身后时淡出
    uSunRadius: { value: 0 }, // 太阳投影半径（以屏幕高度为 1 的 UV 单位）
    uAspect: { value: 1 }, // 宽高比，把 x 方向距离校正成圆
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #define SAMPLES 48
    uniform sampler2D tDiffuse;
    uniform vec2 uLightPos;
    uniform float uIntensity;
    uniform float uSunRadius;
    uniform float uAspect;
    varying vec2 vUv;

    void main() {
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      vec2 delta = (uLightPos - vUv) * 0.62 / float(SAMPLES);
      // interleaved gradient noise：每像素起点错开 0..1 步
      float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec2 p = vUv + delta * jitter;
      float decay = 1.0;
      vec3 rays = vec3(0.0);
      for (int i = 0; i < SAMPLES; i++) {
        p += delta;
        vec2 d = (p - uLightPos) * vec2(uAspect, 1.0);
        float inDisc = 1.0 - smoothstep(uSunRadius * 0.9, uSunRadius, length(d));
        vec3 s = texture2D(tDiffuse, p).rgb;
        float luma = dot(s, vec3(0.299, 0.587, 0.114));
        rays += s * smoothstep(0.5, 0.95, luma) * inDisc * decay;
        decay *= 0.955;
      }
      gl_FragColor = vec4(base + rays * 0.028 * uIntensity, 1.0);
    }
  `,
};

// ---------- 彗尾粒子（生命周期驱动大小与透明度，加色混合） ----------

const TAIL_VERT = /* glsl */ `
  attribute float aLife;
  uniform float uSize;
  uniform float uPixelRatio;
  varying float vA;
  void main() {
    // pow(负数, y) 在 GLSL 里未定义（实测得 NaN），NaN 写入半精度缓冲后会被 Bloom 扩散成整屏黑
    float life = clamp(aLife, 0.0, 1.0);
    vA = smoothstep(0.0, 0.12, life) * pow(max(life, 1e-4), 1.4);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * uPixelRatio * (0.45 + aLife) * (26.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const TAIL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d) * vA;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function seededRand(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSolarSystem(
  container: HTMLElement,
  onSelect: (id: string | null) => void,
): SolarSystemHandles {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  // ---------- renderer / scene / camera ----------
  // DPR 按窗口面积设上限：bloom/godrays 有多张全尺寸 HalfFloat 渲染目标，
  // 高分大屏上不设限会把显存打爆（分配失败时画布只剩部分内容/黑块）。
  // dprScale 由性能自适应控制（帧率过低时逐级下调）
  let dprScale = 1;
  const capDpr = (w: number, h: number) =>
    Math.max(
      0.55,
      Math.min(window.devicePixelRatio, 2, Math.sqrt(4.2e6 / Math.max(1, w * h))) * dprScale,
    );

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance", // 双显卡设备优先独显
    // 拷贝呈现而非交换呈现：规避 Chrome Skia Graphite 后端偶发的
    // WebGL 画布残缺帧/黑块合成 bug（无报错、GL 状态正常但显示不完整）
    preserveDrawingBuffer: true,
  });
  const pixelRatio = capDpr(container.clientWidth, container.clientHeight);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // 电影级色调映射
  renderer.domElement.style.display = "block";
  // 独立合成层，避免与页面内容共享合成 tile
  renderer.domElement.style.transform = "translateZ(0)";
  renderer.domElement.style.willChange = "transform";
  container.appendChild(renderer.domElement);

  // 上下文丢失时阻止默认（允许浏览器恢复），恢复后强制重设尺寸
  const onCtxLost = (e: Event) => {
    e.preventDefault();
    console.warn("WebGL context lost — 等待恢复");
  };
  const onCtxRestored = () => resize();
  renderer.domElement.addEventListener("webglcontextlost", onCtxLost);
  renderer.domElement.addEventListener("webglcontextrestored", onCtxRestored);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(container.clientWidth, container.clientHeight);
  Object.assign(labelRenderer.domElement.style, {
    position: "absolute",
    inset: "0",
    pointerEvents: "none",
  });
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020208);

  const camera = new THREE.PerspectiveCamera(
    45,
    container.clientWidth / container.clientHeight,
    0.1,
    30000, // 覆盖真实比例模式的海王星轨道
  );
  camera.position.set(0, 60, 130); // 开场从远处推入

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 4;
  controls.maxDistance = 160;
  controls.autoRotate = false; // 开场动画结束后开启
  controls.autoRotateSpeed = 0.4;
  const motion = createCameraMotion(camera, controls);

  // 兼容模式（?compat=1）：完全绕过后处理管线直接渲染。
  // 既是弱环境保底，也用于隔离诊断合成呈现类问题
  const compatMode = new URLSearchParams(window.location.search).has("compat");

  // ---------- 后处理：God Rays → Bloom ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const godRaysPass = new ShaderPass(GODRAYS_SHADER);
  composer.addPass(godRaysPass);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(container.clientWidth, container.clientHeight),
    0.6, // strength
    0.55, // radius
    0.72, // threshold：太阳 HDR、彗尾、城市灯光会溢出发光
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  // ---------- 性能自适应：持续低帧率时逐级降画质（弱 GPU / 集显保底） ----------
  let perfLevel = 0;
  const PERF_DPR = [1, 0.85, 0.7, 0.55];
  const applyPerfLevel = () => {
    dprScale = PERF_DPR[perfLevel];
    godRaysPass.enabled = perfLevel < 2; // L2 起关掉最贵的 God Rays
    applySize();
    console.info(
      `[solar-system] 帧率偏低，画质自适应 → L${perfLevel}` +
        `（渲染分辨率 ×${dprScale}${perfLevel >= 2 ? "，关闭 God Rays" : ""}）`,
    );
  };

  // ---------- 真实贴图加载器 ----------
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const texLoader = new THREE.TextureLoader();
  const loadReal = (
    file: string,
    apply: (t: THREE.Texture) => void,
    opts?: { linear?: boolean },
  ) => {
    texLoader.load(
      `/textures/${file}`,
      (t) => {
        if (disposed) {
          t.dispose();
          return;
        }
        t.colorSpace = opts?.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        t.anisotropy = maxAniso; // 斜视角下贴图依然清晰
        track(t);
        apply(t);
      },
      undefined,
      () => {
        // 加载失败（离线等）时保留程序化贴图
      },
    );
  };

  // ---------- 灯光 ----------
  scene.add(new THREE.AmbientLight(0x445566, 0.65));
  const sunLight = new THREE.PointLight(0xfff2d8, 4.2, 0, 0); // 补偿 ACES 压暗
  scene.add(sunLight);

  // ---------- 星空 ----------
  const starTex = track(new THREE.CanvasTexture(createStarCanvas()));
  {
    const rand = seededRand(2024);
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      // 半径放到真实比例轨道之外（点大小不随距离衰减，观感不变）
      const r = 2600 + rand() * 3000;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(rand() * 2 - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      c.setHSL(0.55 + rand() * 0.12, rand() * 0.5, 0.65 + rand() * 0.35);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = track(
      new THREE.PointsMaterial({
        size: 2.2,
        map: starTex,
        transparent: true,
        vertexColors: true,
        depthWrite: false,
        sizeAttenuation: false,
      }),
    );
    scene.add(new THREE.Points(geo, mat));
  }

  // ---------- 天体 ----------
  const planets: PlanetNode[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const orbitLines: THREE.Line[] = [];
  const rand = seededRand(7);

  const makeLabel = (body: Body) => {
    const el = document.createElement("div");
    el.textContent = body.name;
    Object.assign(el.style, {
      color: "rgba(255,255,255,0.72)",
      fontSize: "11px",
      letterSpacing: "0.16em",
      textShadow: "0 0 6px rgba(0,0,0,0.9)",
      whiteSpace: "nowrap",
      userSelect: "none",
    });
    const label = new CSS2DObject(el);
    label.position.set(0, body.radius * 1.55 + 0.5, 0);
    return label;
  };

  let sunTilt!: THREE.Group;
  let sunAnchor!: THREE.Group;
  let sunMesh!: THREE.Mesh;
  let sunGlow!: THREE.Sprite;
  let sunUniforms!: { uTime: { value: number }; uAudio: { value: number } };
  let earthClouds: THREE.Mesh | null = null;
  const earthSunDirView = { value: new THREE.Vector3(1, 0, 0) };

  for (const body of BODIES) {
    if (body.kind === "comet") continue; // 彗星走专属椭圆轨道流程

    const isSun = body.id === "sun";
    const geo = track(new THREE.SphereGeometry(body.radius, 64, 32));

    let mat: THREE.Material;
    if (isSun) {
      // 动态日面：3D 噪声实时翻滚，无需贴图
      sunUniforms = { uTime: { value: 0 }, uAudio: { value: 0 } };
      mat = track(
        new THREE.ShaderMaterial({
          uniforms: sunUniforms,
          vertexShader: SUN_VERT,
          fragmentShader: SUN_FRAG,
        }),
      );
    } else {
      const srcCanvas = createBodyCanvas(body.id);
      const tex = track(new THREE.CanvasTexture(srcCanvas));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      const std = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.92,
        metalness: 0,
        emissive: new THREE.Color(body.accent),
        emissiveIntensity: 0.06, // 暗面留一点可读性，方便科普观察
      });
      // 真实卫星/探测器贴图就位后替换程序化占位
      if (REAL_TEX[body.id]) {
        loadReal(REAL_TEX[body.id], (t) => {
          std.map = t;
          std.needsUpdate = true;
        });
      }
      // 土星贴图很浅，按原亮度受光会大片过曝，盖掉条纹和环影
      if (body.id === "saturn") std.color.setScalar(0.6);
      if (body.id === "mars") {
        // MOLA 高程生成的法线贴图（scripts/make-normal-maps.mjs），起伏有艺术夸张
        loadReal(
          "2k_mars_normal_map.png",
          (t) => {
            std.normalMap = t;
            std.needsUpdate = true;
          },
          { linear: true },
        );
      }
      if (body.id === "earth") {
        // 夜面城市灯光：暖黄 emissiveMap，只在背阳面亮起（注入视线空间太阳方向做遮罩）
        const cityTex = track(new THREE.CanvasTexture(createCityLightsCanvas(srcCanvas)));
        cityTex.colorSpace = THREE.SRGBColorSpace;
        std.emissiveMap = cityTex;
        std.emissive = new THREE.Color(0xffd9a0);
        std.emissiveIntensity = 1.3;
        std.onBeforeCompile = (sh) => {
          sh.uniforms.uSunDirView = earthSunDirView;
          sh.fragmentShader = sh.fragmentShader
            .replace(
              "uniform vec3 emissive;",
              "uniform vec3 emissive;\nuniform vec3 uSunDirView;",
            )
            .replace(
              "#include <emissivemap_fragment>",
              "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= smoothstep(0.18, -0.22, dot(normal, uSunDirView));",
            );
        };
        // NASA 夜景灯光图（真实城市分布）
        loadReal("2k_earth_nightmap.jpg", (t) => {
          std.emissiveMap = t;
          std.emissive = new THREE.Color(0xffffff);
          std.emissiveIntensity = 1.7;
          std.needsUpdate = true;
        });
        // 地形法线：晨昏线附近山脉出现立体阴影
        loadReal(
          "2k_earth_normal_map.png",
          (t) => {
            std.normalMap = t;
            std.normalScale.set(0.85, 0.85);
            std.needsUpdate = true;
          },
          { linear: true },
        );
        // 高光图（白=海洋）反相重映射成 roughnessMap：海面出现太阳反光
        loadReal(
          "2k_earth_specular_map.png",
          (t) => {
            const img = t.image as HTMLImageElement;
            const c = document.createElement("canvas");
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext("2d")!;
            ctx.drawImage(img, 0, 0);
            const d = ctx.getImageData(0, 0, c.width, c.height);
            for (let i = 0; i < d.data.length; i += 4) {
              // 海洋(255) → roughness ≈ 0.3，陆地(0) → ≈ 0.95
              const v = 77 + (255 - d.data[i]) * 0.647;
              d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
            }
            ctx.putImageData(d, 0, 0);
            const rough = track(new THREE.CanvasTexture(c));
            rough.anisotropy = maxAniso;
            std.roughnessMap = rough;
            std.roughness = 1;
            std.needsUpdate = true;
            t.dispose();
          },
          { linear: true },
        );
      }
      mat = track(std);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.bodyId = body.id;

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = THREE.MathUtils.degToRad(body.tiltDeg);
    tiltGroup.add(mesh);

    if (body.id === "earth") {
      // 云层：略大的独立球壳，与地表异速旋转
      const cloudTex = track(new THREE.CanvasTexture(createCloudCanvas()));
      cloudTex.colorSpace = THREE.SRGBColorSpace;
      const cloudMat = track(
        new THREE.MeshStandardMaterial({
          map: cloudTex,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          roughness: 1,
        }),
      );
      // NASA 真实云图：黑色区域经 alphaMap 变透明
      loadReal("2k_earth_clouds.jpg", (t) => {
        cloudMat.map = t;
        cloudMat.alphaMap = t;
        cloudMat.opacity = 0.95;
        cloudMat.needsUpdate = true;
      });
      earthClouds = new THREE.Mesh(
        track(new THREE.SphereGeometry(body.radius * 1.03, 48, 24)),
        cloudMat,
      );
      tiltGroup.add(earthClouds);

      // 大气辉光壳：BackSide 菲涅尔
      const atmoMat = track(
        new THREE.ShaderMaterial({
          uniforms: { uSunDirView: earthSunDirView },
          vertexShader: ATMO_VERT,
          fragmentShader: ATMO_FRAG,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
        }),
      );
      const atmo = new THREE.Mesh(
        track(new THREE.SphereGeometry(body.radius * 1.15, 48, 24)),
        atmoMat,
      );
      tiltGroup.add(atmo);
    }

    const anchor = new THREE.Group();
    anchor.add(tiltGroup);

    // 放大的隐形命中球（小星球太难点）
    const hitGeo = track(new THREE.SphereGeometry(Math.max(body.radius * 1.7, 0.9), 12, 8));
    const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.userData.bodyId = body.id;
    hit.userData.bodyRadius = body.radius;
    anchor.add(hit);
    hitMeshes.push(hit);

    const label = makeLabel(body);
    anchor.add(label);
    scene.add(anchor);

    if (body.ring) {
      const ringTex = track(new THREE.CanvasTexture(createRingCanvas()));
      ringTex.colorSpace = THREE.SRGBColorSpace;
      const ringGeo = track(
        new THREE.RingGeometry(body.ring.inner, body.ring.outer, 128, 1),
      );
      // 重写 UV：u = 半径方向，让贴图沿半径展开成同心条带
      const p = ringGeo.attributes.position;
      const uv = ringGeo.attributes.uv as THREE.BufferAttribute;
      const v3 = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v3.fromBufferAttribute(p as THREE.BufferAttribute, i);
        uv.setXY(i, (v3.length() - body.ring.inner) / (body.ring.outer - body.ring.inner), 0.5);
      }
      const ringMat = track(
        new THREE.MeshBasicMaterial({
          map: ringTex,
          transparent: true,
          opacity: body.ring.opacity,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      if (body.id === "saturn") {
        // 卡西尼号实拍环贴图（2048×125 径向条带，含真实透明度）
        loadReal("2k_saturn_ring_alpha.png", (t) => {
          ringMat.map = t;
          ringMat.needsUpdate = true;
        });
      }
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      tiltGroup.add(ring);
      addRingShadows({
        planet: mesh,
        planetMaterial: mat,
        ring,
        planetRadius: body.radius,
        inner: body.ring.inner,
        outer: body.ring.outer,
      });
    }

    if (isSun) {
      sunTilt = tiltGroup;
      sunAnchor = anchor;
      sunMesh = mesh;
      const glowTex = track(new THREE.CanvasTexture(createGlowCanvas()));
      const glowMat = track(
        new THREE.SpriteMaterial({
          map: glowTex,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          opacity: 0.55, // bloom 已负责主辉光，sprite 只做底色
        }),
      );
      sunGlow = new THREE.Sprite(glowMat);
      sunGlow.scale.setScalar(body.radius * 4.4);
      anchor.add(sunGlow);
      label.position.y = body.radius * 1.3 + 0.6;
      continue;
    }

    // 轨道线
    {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        pts.push(
          new THREE.Vector3(Math.cos(a) * body.orbitRadius, 0, Math.sin(a) * body.orbitRadius),
        );
      }
      const geoL = track(new THREE.BufferGeometry().setFromPoints(pts));
      const matL = track(
        new THREE.LineBasicMaterial({ color: 0x8899bb, transparent: true, opacity: 0.22 }),
      );
      const line = new THREE.Line(geoL, matL);
      orbitLines.push(line);
      scene.add(line);
    }

    planets.push({
      body,
      anchor,
      tiltGroup,
      mesh,
      hit,
      label,
      angle: rand() * Math.PI * 2,
      orbitSpeed: (Math.PI * 2) / body.orbitDays,
      spinSpeed: ((Math.PI * 2 * 24) / body.dayHours) * SPIN_VISUAL,
    });
  }

  // 太阳自转参数
  const sunSpin = ((Math.PI * 2 * 24) / 609.6) * SPIN_VISUAL;

  // ---------- 月球（绕地球，可点选） ----------
  const earthNode = planets.find((p) => p.body.id === "earth")!;
  const moonPivot = new THREE.Group();
  let moonNode: PlanetNode;
  {
    const moonTex = track(new THREE.CanvasTexture(createBodyCanvas("moon")));
    moonTex.colorSpace = THREE.SRGBColorSpace;
    const moonGeo = track(new THREE.SphereGeometry(MOON.radius, 64, 48));
    const moonMat = track(
      new THREE.MeshStandardMaterial({
        map: moonTex,
        roughness: 0.95,
        emissive: new THREE.Color(MOON.accent),
        emissiveIntensity: 0.02, // 暗面留一点可读性
      }),
    );
    loadReal("2k_moon.jpg", (t) => {
      moonMat.map = t;
      moonMat.needsUpdate = true;
    });
    loadReal(
      "2k_moon_normal_map.png",
      (t) => {
        moonMat.normalMap = t;
        moonMat.needsUpdate = true;
      },
      { linear: true },
    );
    const moon = new THREE.Mesh(moonGeo, moonMat);
    moon.userData.bodyId = MOON.id;
    moon.rotation.y = Math.PI; // 贴图经度 0°（正面）朝向地球
    const anchor = new THREE.Group();
    anchor.position.x = 1.35;
    const tiltGroup = new THREE.Group();
    tiltGroup.add(moon);
    anchor.add(tiltGroup);
    const hit = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.4, 12, 8)),
      track(new THREE.MeshBasicMaterial({ visible: false })),
    );
    hit.userData.bodyId = MOON.id;
    hit.userData.bodyRadius = MOON.radius;
    anchor.add(hit);
    hitMeshes.push(hit);
    const label = makeLabel(MOON);
    label.position.y = MOON.radius + 0.18;
    anchor.add(label);
    moonPivot.add(anchor);
    earthNode.anchor.add(moonPivot);
    // 不进 planets：公转由 moonPivot 驱动，没有日心轨道与拖尾
    moonNode = { body: MOON, anchor, tiltGroup, mesh: moon, hit, label, angle: 0, orbitSpeed: 0, spinSpeed: 0 };
  }

  // ---------- 小行星带 ----------
  let belt: THREE.Points;
  {
    const n = 1600;
    const pos = new Float32Array(n * 3);
    const r0 = 16.2;
    const r1 = 18.6;
    const beltRand = seededRand(99);
    for (let i = 0; i < n; i++) {
      const a = beltRand() * Math.PI * 2;
      const r = r0 + beltRand() * (r1 - r0);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (beltRand() - 0.5) * 0.7;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = track(
      new THREE.PointsMaterial({
        size: 1.6,
        color: 0x9a8f80,
        map: starTex,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        sizeAttenuation: false,
      }),
    );
    belt = new THREE.Points(geo, mat);
    scene.add(belt);
  }

  // ---------- 哈雷彗星：椭圆轨道（开普勒第二定律）+ 双彗尾 ----------
  const cometBody = BODIES.find((b) => b.id === "halley")!;
  const cometPlane = new THREE.Matrix4().makeRotationX(COMET.incline);
  const cometPosAt = (theta: number, out: THREE.Vector3) => {
    const r = (COMET.a * (1 - COMET.e ** 2)) / (1 + COMET.e * Math.cos(theta));
    out.set(Math.cos(theta) * r, 0, -Math.sin(theta) * r).applyMatrix4(cometPlane);
    return out;
  };
  // 等面积扫掠常数：角速度 = C / r²（近日点快、远日点慢）
  const cometC =
    (2 * Math.PI * COMET.a * COMET.a * Math.sqrt(1 - COMET.e ** 2)) / COMET.periodDays;
  let cometTheta = 1.0;

  let cometNode!: PlanetNode;
  let cometGlow!: THREE.Sprite;
  {
    const anchor = new THREE.Group();
    const tiltGroup = new THREE.Group();
    anchor.add(tiltGroup);

    // 冰质彗核：微微自发光，被 bloom 晕成蓝白光点
    const geo = track(new THREE.SphereGeometry(cometBody.radius, 24, 16));
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: 0xdff4ff,
        roughness: 0.6,
        emissive: new THREE.Color(0x9fe8ff),
        emissiveIntensity: 0.9,
      }),
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.bodyId = cometBody.id;
    tiltGroup.add(mesh);

    const glowTex = track(new THREE.CanvasTexture(createGlowCanvas()));
    const glowMat = track(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0x9fe8ff,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    cometGlow = new THREE.Sprite(glowMat);
    cometGlow.scale.setScalar(1.8);
    anchor.add(cometGlow);

    const hitGeo = track(new THREE.SphereGeometry(1.1, 12, 8));
    const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.userData.bodyId = cometBody.id;
    hit.userData.bodyRadius = cometBody.radius;
    anchor.add(hit);
    hitMeshes.push(hit);

    const label = makeLabel(cometBody);
    anchor.add(label);
    cometPosAt(cometTheta, anchor.position);
    scene.add(anchor);

    cometNode = {
      body: cometBody,
      anchor,
      tiltGroup,
      mesh,
      hit,
      label,
      angle: 0,
      orbitSpeed: 0,
      spinSpeed: ((Math.PI * 2 * 24) / cometBody.dayHours) * SPIN_VISUAL,
    };
    planets.push(cometNode);

    // 彗星椭圆轨道虚线
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 240; i++) {
      pts.push(cometPosAt((i / 240) * Math.PI * 2, new THREE.Vector3()));
    }
    const geoL = track(new THREE.BufferGeometry().setFromPoints(pts));
    const matL = track(
      new THREE.LineBasicMaterial({ color: 0x7ee8fa, transparent: true, opacity: 0.16 }),
    );
    const line = new THREE.Line(geoL, matL);
    orbitLines.push(line);
    scene.add(line);
  }

  // 彗尾粒子系统：世界坐标 Points，CPU 积分 + 生命周期 shader
  type Tail = {
    points: THREE.Points;
    geo: THREE.BufferGeometry;
    pos: Float32Array;
    vel: Float32Array;
    life: Float32Array;
    n: number;
    cursor: number;
    acc: number;
    maxLife: number;
    rate: number; // 粒子/秒（近日点附近按 1/r² 增强）
    speed: [number, number]; // 背阳初速 [基础, 随机]
    spread: number; // 横向散布
    inherit: number; // 继承彗核轨道速度比例（尘埃尾弯曲的来源）
  };
  const makeTail = (opts: {
    n: number;
    color: number;
    size: number;
    maxLife: number;
    rate: number;
    speed: [number, number];
    spread: number;
    inherit: number;
  }): Tail => {
    const pos = new Float32Array(opts.n * 3);
    const life = new Float32Array(opts.n); // 初始全 0 = 不可见
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aLife", new THREE.BufferAttribute(life, 1));
    const mat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(opts.color) },
          uSize: { value: opts.size },
          uPixelRatio: { value: pixelRatio },
        },
        vertexShader: TAIL_VERT,
        fragmentShader: TAIL_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);
    return {
      points,
      geo,
      pos,
      vel: new Float32Array(opts.n * 3),
      life,
      n: opts.n,
      cursor: 0,
      acc: 0,
      maxLife: opts.maxLife,
      rate: opts.rate,
      speed: opts.speed,
      spread: opts.spread,
      inherit: opts.inherit,
    };
  };
  // 离子尾：笔直背阳、蓝色、快
  const ionTail = makeTail({
    n: 1100, color: 0x86e8ff, size: 1.7, maxLife: 1.6,
    rate: 320, speed: [7, 3], spread: 0.22, inherit: 0.05,
  });
  // 尘埃尾：暖白、慢、继承轨道速度而弯曲
  const dustTail = makeTail({
    n: 1500, color: 0xffe3b8, size: 2.0, maxLife: 3.0,
    rate: 400, speed: [1.6, 1.2], spread: 0.4, inherit: 0.55,
  });
  const tailRand = seededRand(4242);
  const updateTail = (
    tail: Tail,
    head: THREE.Vector3,
    headVel: THREE.Vector3,
    antiSun: THREE.Vector3,
    strength: number,
    simSec: number,
  ) => {
    // 衰老 + 积分
    for (let i = 0; i < tail.n; i++) {
      if (tail.life[i] <= 0) continue;
      tail.life[i] = Math.max(0, tail.life[i] - simSec / tail.maxLife);
      tail.pos[i * 3] += tail.vel[i * 3] * simSec;
      tail.pos[i * 3 + 1] += tail.vel[i * 3 + 1] * simSec;
      tail.pos[i * 3 + 2] += tail.vel[i * 3 + 2] * simSec;
    }
    // 发射：出生点沿本帧彗核轨迹插值，高速/低帧率下彗尾依然连续不结块
    tail.acc += tail.rate * strength * simSec;
    const emitTotal = Math.floor(tail.acc);
    tail.acc -= emitTotal;
    for (let e = 0; e < emitTotal; e++) {
      const i = tail.cursor;
      tail.cursor = (tail.cursor + 1) % tail.n;
      const back = (e / Math.max(1, emitTotal)) * simSec;
      tail.pos[i * 3] = head.x - headVel.x * back + (tailRand() - 0.5) * 0.2;
      tail.pos[i * 3 + 1] = head.y - headVel.y * back + (tailRand() - 0.5) * 0.2;
      tail.pos[i * 3 + 2] = head.z - headVel.z * back + (tailRand() - 0.5) * 0.2;
      const sp = tail.speed[0] + tailRand() * tail.speed[1];
      tail.vel[i * 3] =
        antiSun.x * sp + headVel.x * tail.inherit + (tailRand() - 0.5) * tail.spread;
      tail.vel[i * 3 + 1] =
        antiSun.y * sp + headVel.y * tail.inherit + (tailRand() - 0.5) * tail.spread;
      tail.vel[i * 3 + 2] =
        antiSun.z * sp + headVel.z * tail.inherit + (tailRand() - 0.5) * tail.spread;
      tail.life[i] = 1;
    }
    tail.geo.attributes.position.needsUpdate = true;
    tail.geo.attributes.aLife.needsUpdate = true;
  };

  // ---------- 比例真相：可见性与拖尾重置 ----------
  // 真实比例下彗星椭圆/小行星带/拖尾都属于「压缩比例的艺术加工」，隐藏之
  const applyTrueScaleVisibility = () => {
    belt.visible = !trueScaleOn;
    cometNode.anchor.visible = !trueScaleOn;
    ionTail.points.visible = !trueScaleOn;
    dustTail.points.visible = !trueScaleOn;
    for (let i = 0; i < orbitLines.length; i++) {
      const isCometLine = i === orbitLines.length - 1;
      orbitLines[i].visible = orbitsVisible && !(trueScaleOn && isCometLine);
    }
    for (const t of trails) t.line.visible = orbitsVisible && !trueScaleOn;
  };

  const resetTrails = () => {
    let j = 0;
    for (const p of planets) {
      if (p.body.kind === "comet") continue;
      const trail = trails[j++];
      for (let i = 0; i < TRAIL_LEN; i++) {
        trail.positions[i * 3] = p.anchor.position.x;
        trail.positions[i * 3 + 1] = p.anchor.position.y;
        trail.positions[i * 3 + 2] = p.anchor.position.z;
      }
      trail.last.copy(p.anchor.position);
      (trail.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  };

  // ---------- 行星轨迹拖尾（加色渐隐折线，随速度拉长） ----------
  const TRAIL_LEN = 120;
  type Trail = { line: THREE.Line; positions: Float32Array; last: THREE.Vector3 };
  const trails: Trail[] = [];
  for (const p of planets) {
    if (p.body.kind === "comet") continue;
    const start = new THREE.Vector3(
      Math.cos(p.angle) * p.body.orbitRadius,
      0,
      -Math.sin(p.angle) * p.body.orbitRadius,
    );
    const positions = new Float32Array(TRAIL_LEN * 3);
    const colors = new Float32Array(TRAIL_LEN * 3);
    const c = new THREE.Color(p.body.accent);
    for (let i = 0; i < TRAIL_LEN; i++) {
      positions[i * 3] = start.x;
      positions[i * 3 + 1] = start.y;
      positions[i * 3 + 2] = start.z;
      const k = (i / (TRAIL_LEN - 1)) ** 2 * 0.5; // 旧端透明 → 新端渐亮
      colors[i * 3] = c.r * k;
      colors[i * 3 + 1] = c.g * k;
      colors[i * 3 + 2] = c.b * k;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mat = track(
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    scene.add(line);
    trails.push({ line, positions, last: start.clone() });
  }

  // ---------- 交互状态 ----------
  let timeScale = 1;
  let paused = false;
  let audioLevelFn: (() => number) | null = null;
  let trueScaleOn = false;
  let scaleT = 0; // 0 = 压缩比例, 1 = 真实比例
  let orbitsVisible = true;
  let selected: PlanetNode | "sun" | null = null;
  let hovered: PlanetNode | null = null;
  let disposed = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let introDone = false;

  const prevSelectedPos = new THREE.Vector3();
  let prevMoonAngle = 0;
  let labelsOn = true;
  const MIN_DIST = 4;
  const MOON_MIN_DIST = 0.6; // 月球很小，要能贴近看

  type CamAnim = {
    t: number;
    dur: number;
    fromPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toPos: () => THREE.Vector3;
    toTarget: () => THREE.Vector3;
    onDone?: () => void;
  };
  let camAnim: CamAnim | null = null;

  const startCamAnim = (
    toPos: () => THREE.Vector3,
    toTarget: () => THREE.Vector3,
    dur = 1.5,
    onDone?: () => void,
  ) => {
    motion.stop(); // 相机动画接管，清掉手势惯性
    controls.minDistance = MOON_MIN_DIST; // 动画途中不夹距离，结束时再按目标收紧
    camAnim = {
      t: 0,
      dur,
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPos,
      toTarget,
      onDone,
    };
  };

  // 开场：远景推入
  startCamAnim(
    () => DEFAULT_CAM.clone(),
    () => new THREE.Vector3(0, 0, 0),
    2.6,
    () => {
      introDone = true;
      controls.autoRotate = true;
    },
  );

  const kickIdleTimer = () => {
    controls.autoRotate = false;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!selected && introDone) controls.autoRotate = true;
    }, IDLE_RESUME_MS);
  };
  controls.addEventListener("start", () => {
    motion.stop(); // 鼠标 / 触摸介入，清掉手势惯性
    kickIdleTimer();
  });

  const nodeById = (id: string) =>
    id === MOON.id ? moonNode : planets.find((p) => p.body.id === id);

  const focusDistance = (node: PlanetNode | "sun") => {
    if (node === "sun") return BODIES[0].radius * 4.2;
    if (node.body.kind === "comet") return 7; // 留出看彗尾的距离
    if (node.body.kind === "moon") return 1.1;
    const r = node.body.ring ? node.body.radius * node.body.ring.outer : node.body.radius;
    return Math.max(r * 5, MIN_DIST);
  };

  const worldPosOf = (node: PlanetNode | "sun", out: THREE.Vector3) => {
    if (node === "sun") return out.set(0, 0, 0);
    return node.anchor.getWorldPosition(out);
  };

  const focus = (id: string | null) => {
    if (disposed) return;
    const next = id === "sun" ? ("sun" as const) : id ? nodeById(id) ?? null : null;
    if (next === selected) return;
    selected = next;
    controls.autoRotate = false;
    if (idleTimer) clearTimeout(idleTimer);

    if (!selected) {
      startCamAnim(
        () => DEFAULT_CAM.clone(),
        () => new THREE.Vector3(0, 0, 0),
        1.4,
        () => {
          idleTimer = setTimeout(() => {
            if (!selected) controls.autoRotate = true;
          }, IDLE_RESUME_MS);
        },
      );
      return;
    }

    const sel = selected;
    const target = new THREE.Vector3();
    worldPosOf(sel, target);
    prevSelectedPos.copy(target);
    const dist = focusDistance(sel);
    startCamAnim(
      () => {
        const p = worldPosOf(sel, new THREE.Vector3());
        if (sel === moonNode) return p.clone().addScaledVector(moonViewDir(p), dist);
        const dir = camera.position.clone().sub(p).normalize();
        dir.y = Math.max(dir.y, 0.28);
        dir.normalize();
        return p.clone().add(dir.multiplyScalar(dist));
      },
      () => worldPosOf(sel, new THREE.Vector3()),
      1.5,
    );
  };

  /**
   * 看月球的机位：偏向地球一侧好看到正面，偏向受光一侧避免全黑。
   * 朝地球的分量限制在 0.6 以内，距离 1.1 时相机不会进到地球大气层里。
   */
  const moonViewDir = (moonPos: THREE.Vector3) => {
    const outward = moonPos.clone().sub(earthNode.anchor.position).normalize();
    const toSun = moonPos.clone().negate().normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(outward).normalize();
    if (side.dot(toSun) < 0) side.negate();
    const dir = side
      .clone()
      .multiplyScalar(0.75)
      .addScaledVector(outward, -0.65)
      .addScaledVector(toSun, 0.5)
      .add(new THREE.Vector3(0, 0.25, 0))
      .normalize();
    const inward = -dir.dot(outward);
    if (inward > 0.6) {
      dir.addScaledVector(outward, inward).normalize().multiplyScalar(0.8).addScaledVector(outward, -0.6);
    }
    return dir;
  };

  // ---------- 点击 / 悬停 ----------
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downX = 0;
  let downY = 0;

  const pickAt = (clientX: number, clientY: number): string | null => {
    if (trueScaleOn) return null; // 真实比例下行星只是尘埃，不可选中
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    raycaster.setFromCamera(pointer, camera);
    const hitList = raycaster.intersectObjects(hitMeshes, false);
    // 点击球是放大过的（小星球好点）。射线真正穿过某颗星球时它优先，
    // 否则地球放大的点击球会把旁边的月球整个盖住
    const center = new THREE.Vector3();
    const solid = hitList.find(
      (h) =>
        raycaster.ray.distanceToPoint(h.object.getWorldPosition(center)) <=
        (h.object.userData.bodyRadius as number),
    );
    const picked = solid ?? hitList[0];
    return picked ? (picked.object.userData.bodyId as string) : null;
  };
  const pick = (ev: PointerEvent) => pickAt(ev.clientX, ev.clientY);

  const targets = (): ProjectedTarget[] =>
    trueScaleOn ? [] : projectTargets(camera, renderer.domElement.getBoundingClientRect(), hitMeshes);

  const onPointerDown = (ev: PointerEvent) => {
    downX = ev.clientX;
    downY = ev.clientY;
  };
  const onPointerUp = (ev: PointerEvent) => {
    if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return; // 拖动不算点击
    const id = pick(ev);
    if (id) {
      focus(id);
      onSelect(id);
    } else if (selected) {
      focus(null);
      onSelect(null);
    }
  };
  const onPointerMove = (ev: PointerEvent) => {
    const id = pick(ev);
    hovered = id && id !== "sun" ? nodeById(id) ?? null : null;
    renderer.domElement.style.cursor = id ? "pointer" : "grab";
  };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointermove", onPointerMove);

  // ---------- resize ----------
  const applySize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    const pr = capDpr(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    labelRenderer.setSize(w, h);
    (ionTail.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value = pr;
    (dustTail.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value = pr;
  };
  const resize = () => {
    applySize();
    // 布局过渡（全屏切换等）期间尺寸可能还没稳定，下一帧再校一次
    requestAnimationFrame(applySize);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  // ResizeObserver 覆盖不到 DPR 变化（换显示器 / 浏览器缩放），补 window resize
  window.addEventListener("resize", resize);
  // 标签页切回时强制重建一次，清掉合成器可能残留的陈旧帧
  const onVisible = () => {
    if (document.visibilityState === "visible") resize();
  };
  document.addEventListener("visibilitychange", onVisible);

  // ---------- 主循环 ----------
  const clock = new THREE.Clock();
  const tmp = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  let elapsed = 0;
  let rafId = 0;
  let nextSizeCheck = 0;
  let fpsWindow = performance.now();
  let fpsCount = 0;

  const frame = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.1);
    elapsed += dt;

    // 自愈：CSS 尺寸或绘制缓冲与预期失步（上下文恢复 / 分配失败 / 漏掉的
    // resize 事件）时重设——重建缓冲同时会清掉合成器里的陈旧纹理。
    // 按墙钟时间而非帧数检查，低帧率下也能及时恢复
    if (performance.now() >= nextSizeCheck) {
      nextSizeCheck = performance.now() + 1500;
      const el = renderer.domElement;
      const pr = renderer.getPixelRatio();
      if (
        Math.abs(el.clientWidth - container.clientWidth) > 2 ||
        Math.abs(el.clientHeight - container.clientHeight) > 2 ||
        Math.abs(el.width - Math.floor(container.clientWidth * pr)) > 4 ||
        Math.abs(el.height - Math.floor(container.clientHeight * pr)) > 4
      ) {
        applySize();
      }
    }

    // 性能采样：3s 窗口平均帧率持续 < 24 时降级（跳过后台窗口期）
    fpsCount++;
    {
      const nowMs = performance.now();
      const span = nowMs - fpsWindow;
      if (span >= 3000) {
        const fps = (fpsCount * 1000) / span;
        fpsWindow = nowMs;
        fpsCount = 0;
        if (
          span < 6000 && // 跨越了后台停摆的窗口不作数
          document.visibilityState === "visible" &&
          fps < 24 &&
          perfLevel < PERF_DPR.length - 1
        ) {
          perfLevel++;
          applyPerfLevel();
        }
      }
    }
    const simDays = paused ? 0 : dt * ORBIT_DAYS_PER_SEC * timeScale;

    // 比例真相 morph 进度（约 4s 完成）
    scaleT += THREE.MathUtils.clamp((trueScaleOn ? 1 : 0) - scaleT, -dt / 4, dt / 4);
    const se = scaleT * scaleT * (3 - 2 * scaleT);

    // 公转 + 自转
    for (let pi = 0; pi < planets.length; pi++) {
      const p = planets[pi];
      if (!p.body.kind) {
        p.angle += p.orbitSpeed * simDays;
        const orbitR = THREE.MathUtils.lerp(
          p.body.orbitRadius,
          p.body.realDistAU * AU_UNIT,
          se,
        );
        p.anchor.position.set(
          Math.cos(p.angle) * orbitR,
          0,
          -Math.sin(p.angle) * orbitR,
        );
        // 尺寸与轨道线随比例插值（真实半径按 AU 换算成场景单位）
        if (se > 0.0001) {
          const trueR = (p.body.realRadiusKm / KM_PER_AU) * AU_UNIT;
          p.anchor.scale.setScalar(THREE.MathUtils.lerp(1, trueR / p.body.radius, se));
          orbitLines[pi].scale.setScalar(orbitR / p.body.orbitRadius);
        } else if (p.anchor.scale.x !== 1) {
          p.anchor.scale.setScalar(1);
          orbitLines[pi].scale.setScalar(1);
        }
      }
      p.mesh.rotation.y += p.spinSpeed * simDays;

      // 悬停 / 选中的缩放（弹性趋近）
      const targetScale = selected === p ? 1.28 : hovered === p ? 1.1 : 1;
      const s = p.tiltGroup.scale.x + (targetScale - p.tiltGroup.scale.x) * Math.min(1, dt * 8);
      p.tiltGroup.scale.setScalar(s);
    }
    {
      const sunTrueR = (BODIES[0].realRadiusKm / KM_PER_AU) * AU_UNIT;
      sunAnchor.scale.setScalar(
        THREE.MathUtils.lerp(1, sunTrueR / BODIES[0].radius, se),
      );
    }
    sunMesh.rotation.y += sunSpin * simDays;
    sunUniforms.uTime.value = elapsed;
    if (earthClouds) earthClouds.rotation.y += earthNode.spinSpeed * 1.35 * simDays;
    // 观察月球时放慢它的公转，否则跟随镜头几秒就转一圈
    moonPivot.rotation.y +=
      ((Math.PI * 2) / MOON.orbitDays) * simDays * (selected === moonNode ? 0.1 : 1);
    {
      const target = selected === moonNode ? 1.15 : hovered === moonNode ? 1.1 : 1;
      const s = moonNode.tiltGroup.scale.x;
      moonNode.tiltGroup.scale.setScalar(s + (target - s) * Math.min(1, dt * 8));
      // 总览时月球标签会和地球挤在一起：靠近了才显示
      moonNode.label.visible =
        labelsOn && camera.position.distanceTo(moonNode.anchor.getWorldPosition(tmp)) < 20;
    }
    belt.rotation.y += ((Math.PI * 2) / 1800) * simDays;

    // 彗星：开普勒扫掠（逆行），近日点明显加速；彗尾按 1/r² 增强
    {
      const head = cometNode.anchor.position;
      const simSec = paused ? 0 : dt * timeScale;
      if (simSec > 0 && scaleT < 0.01) {
        const r0 = head.length();
        cometTheta -= (cometC / (r0 * r0)) * simDays;
        tmp.copy(head);
        cometPosAt(cometTheta, head);
        const headVel = tmp.subVectors(head, tmp).divideScalar(simSec).clone();
        const r = head.length();
        const antiSun = head.clone().normalize();
        const strength = THREE.MathUtils.clamp((14 / r) ** 2, 0.06, 5);
        cometGlow.scale.setScalar(1.2 + strength * 0.7);
        updateTail(ionTail, head, headVel, antiSun, strength, simSec);
        updateTail(dustTail, head, headVel, antiSun, strength, simSec);
      }
    }

    // 行星拖尾：移动超过步长才追加，轨迹弧长与速度无关（真实比例下隐藏且不更新）
    if (scaleT < 0.01)
    for (let i = 0, j = 0; i < planets.length; i++) {
      const p = planets[i];
      if (p.body.kind === "comet") continue;
      const trail = trails[j++];
      if (p.anchor.position.distanceTo(trail.last) > 0.12) {
        trail.positions.copyWithin(0, 3);
        trail.positions[(TRAIL_LEN - 1) * 3] = p.anchor.position.x;
        trail.positions[(TRAIL_LEN - 1) * 3 + 1] = p.anchor.position.y;
        trail.positions[(TRAIL_LEN - 1) * 3 + 2] = p.anchor.position.z;
        trail.last.copy(p.anchor.position);
        (trail.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    // 太阳辉光呼吸 + 音画联动（声音能量推大辉光、提亮日面、加深 bloom）
    const audio = audioLevelFn ? audioLevelFn() : 0;
    sunUniforms.uAudio.value = audio;
    bloomPass.strength = (0.6 + audio * 0.5) * (perfLevel >= 2 ? 0.65 : 1);
    sunGlow.scale.setScalar(
      BODIES[0].radius * (4.4 + Math.sin(elapsed * 1.4) * 0.3 + audio * 2.4),
    );

    // God Rays：把太阳投影到屏幕坐标；太阳在身后或出画时淡出
    camera.getWorldDirection(camDir);
    const sunDepth = camDir.dot(tmp.copy(camera.position).negate());
    const sunInFront = sunDepth > 0;
    tmp.set(0, 0, 0).project(camera);
    const offAxis = Math.max(Math.abs(tmp.x), Math.abs(tmp.y));
    const rayFade = sunInFront ? 1 - THREE.MathUtils.smoothstep(offAxis, 1.0, 1.6) : 0;
    godRaysPass.uniforms.uLightPos.value.set((tmp.x + 1) / 2, (tmp.y + 1) / 2);
    godRaysPass.uniforms.uIntensity.value = rayFade * (1 + audio * 0.5);
    // 太阳投影半径：世界半径 / (深度·tan(fov/2)) 是 NDC 半高比，/2 即 UV（屏幕高 = 1）
    godRaysPass.uniforms.uSunRadius.value =
      sunInFront && sunDepth > camera.near
        ? (BODIES[0].radius * sunAnchor.scale.x * sunTilt.scale.x) /
          (sunDepth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2)
        : 0;
    godRaysPass.uniforms.uAspect.value = camera.aspect;

    // 地球夜面灯光遮罩：视线空间的太阳方向
    tmp.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse);
    earthSunDirView.value
      .copy(earthNode.anchor.position)
      .applyMatrix4(camera.matrixWorldInverse)
      .multiplyScalar(-1)
      .add(tmp)
      .normalize();
    const sunScale = selected === "sun" ? 1.12 : 1;
    sunTilt.scale.setScalar(
      sunTilt.scale.x + (sunScale - sunTilt.scale.x) * Math.min(1, dt * 8),
    );

    // 相机动画
    if (camAnim) {
      camAnim.t += dt;
      const k = Math.min(1, camAnim.t / camAnim.dur);
      const e = k * k * (3 - 2 * k); // smoothstep
      camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos(), e);
      controls.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget(), e);
      if (selected && selected !== "sun") worldPosOf(selected, prevSelectedPos);
      if (k >= 1) {
        const done = camAnim.onDone;
        camAnim = null;
        controls.minDistance = selected === moonNode ? MOON_MIN_DIST : MIN_DIST;
        done?.();
      }
    } else if (selected && selected !== "sun") {
      // 跟随选中行星公转：目标与相机一起平移
      worldPosOf(selected, tmp);
      const delta = tmp.clone().sub(prevSelectedPos);
      camera.position.add(delta);
      // 月球：镜头随公转一起转，地球相对镜头的位置保持不变
      if (selected === moonNode) {
        camera.position
          .sub(tmp)
          .applyAxisAngle(camera.up, moonPivot.rotation.y - prevMoonAngle)
          .add(tmp);
      }
      controls.target.copy(tmp);
      prevSelectedPos.copy(tmp);
    }
    prevMoonAngle = moonPivot.rotation.y;

    if (!camAnim) motion.update(dt);
    controls.update();
    if (compatMode) renderer.render(scene, camera);
    else composer.render();
    labelRenderer.render(scene, camera);
  };
  frame();

  // ---------- 句柄 ----------
  return {
    focus,
    setTimeScale(v) {
      timeScale = v;
    },
    setPaused(v) {
      paused = v;
    },
    setShowOrbits(v) {
      orbitsVisible = v;
      applyTrueScaleVisibility();
    },
    setShowLabels(v) {
      labelsOn = v;
      for (const p of planets) p.label.visible = v;
    },
    bindAudioLevel(fn) {
      audioLevelFn = fn;
    },
    targets,
    orbitBy(dx, dy) {
      if (camAnim) return; // 相机动画期间不抢镜头
      kickIdleTimer();
      motion.orbit(dx, dy);
    },
    flingBy(vx, vy) {
      if (camAnim) return;
      kickIdleTimer();
      motion.fling(vx, vy);
    },
    stopMotion() {
      motion.stop();
    },
    dollyBy(factor) {
      if (camAnim) return;
      kickIdleTimer();
      motion.zoom(factor);
    },
    hoverBody(id) {
      hovered = id && id !== "sun" ? nodeById(id) ?? null : null;
    },
    setTrueScale(v) {
      if (trueScaleOn === v) return;
      trueScaleOn = v;
      selected = null;
      hovered = null;
      controls.autoRotate = false;
      if (idleTimer) clearTimeout(idleTimer);
      applyTrueScaleVisibility();
      if (v) {
        // 先放开距离限制再飞出去，否则 OrbitControls 每帧会把相机拽回来
        controls.maxDistance = 6000;
        startCamAnim(
          () => TRUE_CAM.clone(),
          () => new THREE.Vector3(0, 0, 0),
          4.5,
        );
      } else {
        startCamAnim(
          () => DEFAULT_CAM.clone(),
          () => new THREE.Vector3(0, 0, 0),
          3,
          () => {
            controls.maxDistance = 160;
            resetTrails();
          },
        );
      }
    },
    resetView() {
      selected = null;
      startCamAnim(
        () => DEFAULT_CAM.clone(),
        () => new THREE.Vector3(0, 0, 0),
        1.2,
      );
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (idleTimer) clearTimeout(idleTimer);
      ro.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisible);
      renderer.domElement.removeEventListener("webglcontextlost", onCtxLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onCtxRestored);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      controls.dispose();
      for (const d of disposables) d.dispose();
      godRaysPass.dispose();
      bloomPass.dispose();
      composer.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
      container.removeChild(labelRenderer.domElement);
    },
  };
}
