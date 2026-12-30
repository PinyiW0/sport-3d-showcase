/**
 * 程式生成的簡易球場（stadium.glb 載入失敗時的備援）。
 *
 * 座標同 stadium.glb 的約定：three 座標、公尺、本壘板尖端在原點、投手方向為 -Z、
 * 一壘方向為 +X、地面 y=0。
 */
import type { Material } from 'three'
import {
  BufferGeometry,
  CircleGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
} from 'three'
import { HOME_PLATE_POINTS } from '../../baseball-field/core/fieldGeometry'

/**
 * 球場尺寸（公尺）。
 * 注意：尺寸未對龍潭球場實測，僅為預設（壘距 90 呎、投手板到本壘尖端 18.44 m 是標準棒球場規格）。
 */
export const FIELD_DIMENSIONS = {
  /** 壘距 */
  baseDistance: 27.43,
  /** 投手板到本壘板尖端 */
  moundDistance: 18.44,
  /** 投手丘半徑 */
  moundRadius: 2.74,
  /** 本壘周圍紅土圓半徑 */
  homeDirtRadius: 4.0,
  /** 壘包邊長 */
  baseSize: 0.457,
  /** 邊線白線長度與寬度 */
  lineLength: 70,
  lineWidth: 0.1,
  /** 草地大平面邊長 */
  grassSize: 220,
  /** 打擊區：內緣距本壘板中線、外緣距中線、前後範圍（以本壘板尖端為 0，往投手方向為正） */
  batterBox: { innerX: 0.368, outerX: 1.588, backZ: -0.699, frontZ: 1.13 },
} as const

const COLORS = {
  grass: 0x4E8F3A,
  dirt: 0xB5703C,
  white: 0xF4F4F0,
} as const

/** 貼地物件的高度層（公尺），避免共面閃爍：草 < 紅土 < 白線與壘包 */
const LAYER = { grass: 0, dirt: 0.004, mound: 0.008, mark: 0.012 } as const

export function createFallbackField(dims = FIELD_DIMENSIONS): Group {
  const field = new Group()
  field.name = 'fallback-field'

  const flat = (color: number): Material => new MeshLambertMaterial({ color, side: DoubleSide })

  // 草地
  const grass = new Mesh(new PlaneGeometry(dims.grassSize, dims.grassSize), flat(COLORS.grass))
  grass.rotation.x = -Math.PI / 2
  grass.position.y = LAYER.grass
  field.add(grass)

  // 內野紅土：以二壘為頂點的菱形（邊長略大於壘距，邊緣留一點紅土）
  const half = Math.SQRT1_2
  const diamondSide = dims.baseDistance + 4
  const diamond = new Mesh(new PlaneGeometry(diamondSide, diamondSide), flat(COLORS.dirt))
  diamond.rotation.set(-Math.PI / 2, 0, Math.PI / 4)
  diamond.position.set(0, LAYER.dirt, -dims.baseDistance * Math.SQRT2 / 2)
  field.add(diamond)

  // 本壘紅土圓
  const homeDirt = new Mesh(new CircleGeometry(dims.homeDirtRadius, 48), flat(COLORS.dirt))
  homeDirt.rotation.x = -Math.PI / 2
  homeDirt.position.y = LAYER.dirt + 0.001
  field.add(homeDirt)

  // 投手丘：貼地圓盤（資料以平地為基準，丘不做出高度，免得蓋住投手腳）
  const mound = new Mesh(new CircleGeometry(dims.moundRadius, 40), flat(COLORS.dirt))
  mound.rotation.x = -Math.PI / 2
  mound.position.set(0, LAYER.mound, -dims.moundDistance)
  field.add(mound)

  // 投手板
  const rubber = new Mesh(new PlaneGeometry(0.61, 0.152), flat(COLORS.white))
  rubber.rotation.x = -Math.PI / 2
  rubber.position.set(0, LAYER.mark, -dims.moundDistance)
  field.add(rubber)

  // 壘包（一、二、三壘；本壘用板）
  const legLength = dims.baseDistance * half
  const basePositions: Array<[number, number]> = [
    [legLength, -legLength],
    [0, -legLength * 2],
    [-legLength, -legLength],
  ]
  const baseGeometry = new PlaneGeometry(dims.baseSize, dims.baseSize)
  const baseMaterial = flat(COLORS.white)
  for (const [x, z] of basePositions) {
    const base = new Mesh(baseGeometry, baseMaterial)
    base.rotation.set(-Math.PI / 2, 0, Math.PI / 4)
    base.position.set(x, LAYER.mark, z)
    field.add(base)
  }

  // 本壘板：BPE 座標 (x, y) 的 cm，y 往投手方向 → three 的 (x, -y)
  const plateShape = new Shape()
  HOME_PLATE_POINTS.forEach(([x, y], i) => {
    if (i === 0)
      plateShape.moveTo(x / 100, y / 100)
    else
      plateShape.lineTo(x / 100, y / 100)
  })
  // ShapeGeometry 在 XY 平面，繞 x 軸轉 -90° 後 shape 的 +y 會變成 -Z（投手方向），與資料座標一致
  const plate = new Mesh(new ShapeGeometry(plateShape), flat(COLORS.white))
  plate.rotation.x = -Math.PI / 2
  plate.position.y = LAYER.mark
  field.add(plate)

  // 邊線白線（本壘 → 一壘／三壘延伸線）：細長平面比 Line 在遠處更穩定
  const lineGeometry = new PlaneGeometry(dims.lineWidth, dims.lineLength)
  const lineMaterial = flat(COLORS.white)
  for (const side of [1, -1]) {
    const line = new Mesh(lineGeometry, lineMaterial)
    // 平面長軸預設沿 y；平放後長軸沿 -Z，再繞垂直軸轉 ±45° 指向壘線
    line.rotation.set(-Math.PI / 2, 0, 0)
    line.position.set(side * dims.lineLength * half / 2, LAYER.mark, -dims.lineLength * half / 2)
    line.rotation.order = 'YXZ'
    line.rotation.y = -side * Math.PI / 4
    field.add(line)
  }

  // 打擊區（左右各一個矩形框）
  const box = dims.batterBox
  const lineMat = new LineBasicMaterial({ color: COLORS.white })
  for (const side of [1, -1]) {
    const x1 = side * box.innerX
    const x2 = side * box.outerX
    const z1 = -box.frontZ
    const z2 = -box.backZ
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(
      [x1, LAYER.mark, z1, x2, LAYER.mark, z1, x2, LAYER.mark, z2, x1, LAYER.mark, z2, x1, LAYER.mark, z1],
      3,
    ))
    field.add(new Line(geometry, lineMat))
  }

  return field
}
