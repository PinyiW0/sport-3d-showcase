/**
 * 球的軌跡：像彗星一樣頭亮尾淡，後面留一條淡線。
 * 樣子只由「現在幾秒」決定，所以暫停、逐格、拖曳時間軸都會停在正確的畫面。
 */
import type { BallPath } from './pitchPath'
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, GreaterDepth, Mesh, ShaderMaterial, Vector3 } from 'three'

/** 帶子永遠面向鏡頭；寬度至少佔畫面高度的一定比例，遠看也看得到，近看不會變成粗棍子 */
const RIBBON_VERTEX = /* glsl */`
vec4 ribbon(vec3 center, vec3 along, float side, float worldHalf, float minHalf, float maxHalf) {
  vec4 view = modelViewMatrix * vec4(center, 1.0);
  vec3 dir = (modelViewMatrix * vec4(along, 0.0)).xyz;
  vec3 across = cross(dir, view.xyz);
  float len = length(across);
  across = len > 1e-6 ? across / len : vec3(1.0, 0.0, 0.0);
  float screen = -view.z / projectionMatrix[1][1];
  view.xyz += across * side * clamp(worldHalf, minHalf * screen, maxHalf * screen);
  return projectionMatrix * view;
}`

const OUTPUT = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`

export interface TrailStyle {
  color: number
  /** 頭部最亮處的顏色 */
  hot: number
  /** 彗尾長度（秒） */
  tailSec: number
  /** 彗尾過後留下的細線有多明顯 */
  lineOpacity: number
}

type Trail = Mesh<BufferGeometry, ShaderMaterial>

const SEGMENTS = 120
/** 被擋住的那段剩幾成明顯 */
const BEHIND_OPACITY = 0.2

export function createBallTrail(path: BallPath, style: TrailStyle): Trail {
  const position: number[] = []
  const tangent: number[] = []
  const side: number[] = []
  const time: number[] = []
  const index: number[] = []
  const step = path.durationSec / SEGMENTS
  const a = new Vector3()
  const b = new Vector3()
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i * step
    path.at(t - step, a)
    path.at(t + step, b).sub(a).normalize()
    path.at(t, a)
    for (const s of [-1, 1]) {
      position.push(a.x, a.y, a.z)
      tangent.push(b.x, b.y, b.z)
      side.push(s)
      time.push(t)
    }
    if (i > 0) {
      const k = i * 2
      index.push(k - 2, k - 1, k, k, k - 1, k + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('along', new Float32BufferAttribute(tangent, 3))
  geometry.setAttribute('side', new Float32BufferAttribute(side, 1))
  geometry.setAttribute('time', new Float32BufferAttribute(time, 1))
  geometry.setIndex(index)
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uHead: { value: 0 },
      uFade: { value: 1 },
      uDim: { value: 1 },
      uTail: { value: style.tailSec },
      uLine: { value: style.lineOpacity },
      uColor: { value: new Color(style.color) },
      uHot: { value: new Color(style.hot) },
    },
    vertexShader: /* glsl */`
      attribute vec3 along;
      attribute float side;
      attribute float time;
      uniform float uHead;
      uniform float uTail;
      varying float vSide;
      varying float vAge;
      ${RIBBON_VERTEX}
      void main() {
        vSide = side;
        vAge = uHead - time;
        float comet = vAge < 0.0 ? 1.0 : exp(-2.2 * vAge / uTail);
        gl_Position = ribbon(position, along, side, mix(0.02, 0.085, comet), mix(0.0035, 0.017, comet), mix(0.008, 0.05, comet));
      }`,
    fragmentShader: /* glsl */`
      uniform float uFade;
      uniform float uDim;
      uniform float uTail;
      uniform float uLine;
      uniform vec3 uColor;
      uniform vec3 uHot;
      varying float vSide;
      varying float vAge;
      void main() {
        if (vAge < 0.0)
          discard;
        float comet = exp(-2.2 * vAge / uTail);
        float core = exp(-14.0 * vSide * vSide);
        float halo = exp(-3.5 * vSide * vSide) - 0.03;
        /* 尾巴裡幾條順著飛行方向的細絲，看得出速度 */
        float strand = 0.72 + 0.28 * sin(vSide * 15.0 + vAge * 24.0);
        float alpha = max(comet * (0.55 * halo * strand + 0.6 * core), uLine * exp(-5.0 * vSide * vSide));
        vec3 color = mix(uColor, uHot * 2.4, comet * comet * core);
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0) * uFade * uDim);
        ${OUTPUT}
      }`,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.visible = false
  // 被人擋住的那一段：另外畫一次很淡的，看得出線從後面經過，又不會像穿過身體
  const behind = material.clone()
  behind.depthFunc = GreaterDepth
  behind.uniforms = { ...material.uniforms, uDim: { value: BEHIND_OPACITY } }
  const hidden = new Mesh(geometry, behind)
  hidden.frustumCulled = false
  mesh.add(hidden)
  return mesh
}

/** headSec：球離開起點幾秒；超過整段時間後繼續增加，彗尾就會自己散掉。fade：整條的透明度 */
export function updateBallTrail(trail: Trail, headSec: number, fade = 1): void {
  trail.visible = headSec > 0 && fade > 0
  trail.material.uniforms.uHead!.value = headSec
  trail.material.uniforms.uFade!.value = fade
}
