/** 揮棒軌跡：棒頭掃過的弧面。外緣最亮、往握把方向淡出，起揮處也淡出 */
import {
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three'

/** 每兩個取樣之間補幾段，弧線才圓滑 */
const STEPS = 4
/** 橫切面：[沿球棒的位置（0 握把、1 棒頭）, 不透明度] */
const ROWS = [[0.62, 0], [0.95, 0.38], [1, 0.95]] as const
const FADE_IN = 0.35

export interface BatSample {
  knob: Vector3
  head: Vector3
}

export function createSwingTrail(samples: readonly BatSample[]): Mesh<BufferGeometry, MeshBasicMaterial> {
  const geometry = new BufferGeometry()
  if (samples.length > 1) {
    const knobs = new CatmullRomCurve3(samples.map(s => s.knob))
    const heads = new CatmullRomCurve3(samples.map(s => s.head))
    const count = (samples.length - 1) * STEPS
    const positions: number[] = []
    const colors: number[] = []
    const index: number[] = []
    const knob = new Vector3()
    const head = new Vector3()
    const point = new Vector3()
    for (let i = 0; i <= count; i++) {
      const t = i / count
      knobs.getPoint(t, knob)
      heads.getPoint(t, head)
      for (const [along, alpha] of ROWS) {
        point.lerpVectors(knob, head, along)
        positions.push(point.x, point.y, point.z)
        colors.push(0.72, 0.88, 1, alpha * Math.min(t / FADE_IN, 1))
      }
      if (i === 0)
        continue
      const b = i * ROWS.length
      const a = b - ROWS.length
      for (let row = 0; row < ROWS.length - 1; row++)
        index.push(a + row, a + row + 1, b + row, b + row, a + row + 1, b + row + 1)
    }
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 4))
    geometry.setIndex(index)
  }
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, transparent: true, side: DoubleSide, depthWrite: false, toneMapped: false, fog: false }))
  mesh.frustumCulled = false
  mesh.visible = false
  return mesh
}

/** 只畫到第 sample 個取樣（可以是小數） */
export function revealSwingTrail(mesh: Mesh<BufferGeometry, MeshBasicMaterial>, sample: number): void {
  const segments = Math.max(Math.floor(sample * STEPS), 0)
  mesh.geometry.setDrawRange(0, segments * (ROWS.length - 1) * 6)
}
