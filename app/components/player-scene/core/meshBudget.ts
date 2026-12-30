/** 減少繪製次數：合併球員零件、把不動的人烘成單一網格、依幀時間降解析度 */
import type { Material, Mesh, Object3D, SkinnedMesh } from 'three'
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh as ThreeSkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  Vector4,
} from 'three'
import { applySurface, partDetail } from './surfaceDetail'

/** 粗糙度低於這個值算亮面，分開合併，皮鞋、皮帶扣的反光才留得住 */
const GLOSSY_ROUGHNESS = 0.5

function visibleSkinned(root: Object3D): SkinnedMesh[] {
  const found: SkinnedMesh[] = []
  root.traverseVisible((node) => {
    if ((node as SkinnedMesh).isSkinnedMesh)
      found.push(node as SkinnedMesh)
  })
  return found
}

/** 某個頂點的顏色：材質顏色 × 模型自帶的頂點色 */
function vertexColor(mesh: SkinnedMesh, material: MeshStandardMaterial, index: number, out: Color): Color {
  out.copy(material.color)
  const own = material.vertexColors ? mesh.geometry.getAttribute('color') : null
  if (own) {
    out.r *= own.getX(index)
    out.g *= own.getY(index)
    out.b *= own.getZ(index)
  }
  return out
}

function appendIndex(mesh: SkinnedMesh, base: number, out: number[]): void {
  const index = mesh.geometry.getIndex()
  const count = index?.count ?? mesh.geometry.getAttribute('position').count
  for (let i = 0; i < count; i++)
    out.push(base + (index ? index.getX(i) : i))
}

/** 把沒有貼圖的零件（鞋、皮帶、手、手套…）依亮面／霧面併成最多兩個蒙皮網格，顏色改記在頂點上；看不到的零件一併拿掉 */
export function mergePlainParts(root: Object3D, bareHands = true): void {
  const all: SkinnedMesh[] = []
  root.traverse((node) => {
    if ((node as SkinnedMesh).isSkinnedMesh)
      all.push(node as SkinnedMesh)
  })
  const visible = new Set(visibleSkinned(root))
  for (const mesh of all) {
    if (!visible.has(mesh))
      mesh.removeFromParent()
  }
  const plain = [...visible].filter((mesh) => {
    const material = mesh.material as MeshStandardMaterial
    return material.type === 'MeshStandardMaterial' && !material.map && !material.normalMap
  })
  for (const glossy of [true, false]) {
    const group = plain.filter(mesh => ((mesh.material as MeshStandardMaterial).roughness < GLOSSY_ROUGHNESS) === glossy)
    if (group.length < 2)
      continue
    const position: number[] = []
    const normal: number[] = []
    const color: number[] = []
    const detail: number[] = []
    const skinIndex: number[] = []
    const skinWeight: number[] = []
    const index: number[] = []
    const v = new Vector4()
    const c = new Color()
    let roughness = 0
    for (const mesh of group) {
      const { position: p, normal: n, skinIndex: si, skinWeight: sw } = mesh.geometry.attributes
      const material = mesh.material as MeshStandardMaterial
      appendIndex(mesh, position.length / 3, index)
      const [skin, leather] = partDetail(material.name, bareHands)
      for (let i = 0; i < p!.count; i++) {
        detail.push(skin, leather, material.roughness)
        position.push(p!.getX(i), p!.getY(i), p!.getZ(i))
        normal.push(n!.getX(i), n!.getY(i), n!.getZ(i))
        vertexColor(mesh, material, i, c)
        color.push(c.r, c.g, c.b)
        v.set(si!.getX(i), si!.getY(i), si!.getZ(i), si!.getW(i))
        skinIndex.push(v.x, v.y, v.z, v.w)
        v.set(sw!.getX(i), sw!.getY(i), sw!.getZ(i), sw!.getW(i))
        skinWeight.push(v.x, v.y, v.z, v.w)
      }
      roughness += material.roughness / group.length
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
    geometry.setAttribute('detail', new Float32BufferAttribute(detail, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4))
    geometry.setIndex(index)
    const first = group[0]!
    const material = new MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0, side: (first.material as Material).side })
    applySurface(material, 'body')
    const merged = new ThreeSkinnedMesh(geometry, material)
    merged.name = glossy ? 'PlainGlossy' : 'PlainMatte'
    merged.frustumCulled = false
    merged.castShadow = true
    merged.receiveShadow = true
    first.parent!.add(merged)
    merged.bind(first.skeleton, first.bindMatrix)
    for (const mesh of group)
      mesh.removeFromParent()
  }
}

/** 把目前姿勢的蒙皮網格烘成一個不會動的網格（世界座標減去 origin），顏色記在頂點上 */
export function bakeStatic(root: Object3D, origin: Vector3, keep: (materialName: string) => boolean): BufferGeometry {
  // 要用 updateMatrixWorld：蒙皮網格只在這個函式裡更新 bindMatrixInverse，用 updateWorldMatrix 位移會算兩次
  root.updateMatrixWorld(true)
  const position: number[] = []
  const normal: number[] = []
  const color: number[] = []
  const index: number[] = []
  const p = new Vector3()
  const n = new Vector3()
  const c = new Color()
  for (const mesh of visibleSkinned(root)) {
    const material = mesh.material as MeshStandardMaterial
    if (!keep(material.name))
      continue
    mesh.skeleton.update()
    appendIndex(mesh, position.length / 3, index)
    const { position: restPosition, normal: restNormal } = mesh.geometry.attributes
    for (let i = 0; i < restPosition!.count; i++) {
      // 法線沿用模型自己的：重算的話，貼圖接縫處的頂點是分開的，會變成一道道硬摺痕
      n.fromBufferAttribute(restPosition!, i).add(new Vector3().fromBufferAttribute(restNormal!, i))
      mesh.applyBoneTransform(i, n)
      n.applyMatrix4(mesh.matrixWorld)
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld)
      n.sub(p).normalize()
      p.sub(origin)
      position.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      vertexColor(mesh, material, i, c)
      color.push(c.r, c.g, c.b)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  geometry.setIndex(index)
  return geometry
}

/** 釋放一位臨時球員的幾何以外資源（幾何與原始模型共用，不能丟） */
export function disposeMaterials(root: Object3D): void {
  root.traverse((node) => {
    const material = (node as Mesh).material
    if (material)
      (Array.isArray(material) ? material : [material]).forEach(m => m.dispose())
  })
}

/** 連續量幾幀才判斷一次 */
const SAMPLE_FRAMES = 45
/** 中位數超過這個毫秒數（約低於 45 fps）就降一級 */
const SLOW_FRAME_MS = 22
/** 分頁切走、載入卡頓的單次長間隔不算 */
const IGNORE_ABOVE_MS = 250

/** 降到底之後，中位數至少要縮短到原本的這個比例才算有效 */
const HELPED_RATIO = 0.92

export type BudgetAdvice = 'keep' | 'lower' | 'restore'

/**
 * 播放時收集幀間隔，太慢就建議降一級畫質。
 * 降到最低仍沒變快，代表不是畫得慢，而是裝置把更新率鎖住（平板省電模式固定 30 fps）：建議還原，之後不再判斷。
 */
export class FrameBudget {
  private samples: number[] = []
  private firstSlowMs = 0
  private settled = false

  push(deltaMs: number, atLowest: boolean): BudgetAdvice {
    if (this.settled || deltaMs <= 0 || deltaMs > IGNORE_ABOVE_MS)
      return 'keep'
    this.samples.push(deltaMs)
    if (this.samples.length < SAMPLE_FRAMES)
      return 'keep'
    const median = this.samples.sort((a, b) => a - b)[SAMPLE_FRAMES >> 1]!
    this.samples = []
    if (atLowest) {
      this.settled = true
      return this.firstSlowMs > 0 && median > this.firstSlowMs * HELPED_RATIO ? 'restore' : 'keep'
    }
    if (median <= SLOW_FRAME_MS)
      return 'keep'
    this.firstSlowMs ||= median
    return 'lower'
  }
}
