/**
 * 行星 ↔ 行星环的解析投影（不用 shadow map：球和环都有闭式解，边缘干净且几乎零开销）。
 *
 * - 环投在星球上：从表面点朝太阳射线与环平面 y=0 求交，按交点半径取环的透明度，只削直射光；
 * - 星球投在环上：从环上一点朝太阳的射线若穿过星球球体，则压暗。
 * 都在各自的物体空间里算：星球自转绕环平面法线，不影响结果；整体缩放也不影响。
 * 太阳在世界原点。
 */

import * as THREE from "three";

const SHADOW_STRENGTH = 0.85; // 留一点光，暗部仍可读

export function addRingShadows(opts: {
  planet: THREE.Mesh;
  planetMaterial: THREE.Material; // 需是受光材质（MeshStandardMaterial）
  ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  planetRadius: number;
  inner: number;
  outer: number;
}) {
  const { planet, planetMaterial, ring, planetRadius, inner, outer } = opts;
  const sunOnPlanet = { value: new THREE.Vector3() };
  const sunOnRing = { value: new THREE.Vector3() };
  const ringMap = { value: ring.material.map };

  const passObjectPos = (vertex: string) =>
    "varying vec3 vObjPos;\n" +
    vertex.replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvObjPos = position;");

  planetMaterial.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uSunObj: sunOnPlanet,
      uRingMap: ringMap,
      uRingSpan: { value: new THREE.Vector2(inner, outer) },
      uRingOpacity: { value: ring.material.opacity },
    });
    sh.vertexShader = passObjectPos(sh.vertexShader);
    sh.fragmentShader =
      "uniform vec3 uSunObj;\nuniform sampler2D uRingMap;\nuniform vec2 uRingSpan;\nuniform float uRingOpacity;\nvarying vec3 vObjPos;\n" +
      sh.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        {
          vec3 d = normalize(uSunObj - vObjPos);
          float t = -vObjPos.y / (abs(d.y) < 1e-4 ? 1e-4 : d.y);
          float u = (length(vObjPos.xz + d.xz * t) - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
          // 无分支采样：分支里取贴图会让 mipmap 级别算错
          float a = texture2D(uRingMap, vec2(clamp(u, 0.0, 1.0), 0.5)).a
            * step(0.0, t) * step(0.0, u) * step(u, 1.0);
          float lit = 1.0 - a * uRingOpacity * ${SHADOW_STRENGTH};
          reflectedLight.directDiffuse *= lit;
          reflectedLight.directSpecular *= lit;
        }`,
      );
  };

  ring.material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uSunObj: sunOnRing,
      uPlanetR: { value: planetRadius },
    });
    sh.vertexShader = passObjectPos(sh.vertexShader);
    sh.fragmentShader =
      "uniform vec3 uSunObj;\nuniform float uPlanetR;\nvarying vec3 vObjPos;\n" +
      sh.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          vec3 d = normalize(uSunObj - vObjPos);
          float along = dot(vObjPos, d); // < 0：星球在这一点和太阳之间
          float miss = length(vObjPos - d * along);
          float shade = (1.0 - smoothstep(uPlanetR * 0.97, uPlanetR * 1.03, miss)) * step(along, 0.0);
          diffuseColor.rgb *= 1.0 - shade * ${SHADOW_STRENGTH};
        }`,
      );
  };

  planet.onBeforeRender = () => {
    planet.worldToLocal(sunOnPlanet.value.set(0, 0, 0));
    ringMap.value = ring.material.map; // 实拍环贴图异步到位后跟着换
  };
  ring.onBeforeRender = () => {
    ring.worldToLocal(sunOnRing.value.set(0, 0, 0));
  };
}
