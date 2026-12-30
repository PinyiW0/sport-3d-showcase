/** 看台的立體椅子：位置由 scripts/blender/build_stadium.py 算好存成檔案，這裡讀出來並做出椅子的形狀 */
import { BufferGeometry, Float32BufferAttribute, Matrix4 } from 'three'

/** 一張椅子在檔案裡的欄位數：x、y、高度（公分）、面向角度 × 10000、分組 */
const FIELDS = 5

/** @returns 每一組（一小段看台）的椅子位置；分組是為了讓看不到的那些不用畫 */
export function parseSeats(buffer: ArrayBuffer): Matrix4[][] {
  const data = new Int16Array(buffer)
  const groups = new Map<number, Matrix4[]>()
  for (let i = 0; i + FIELDS <= data.length; i += FIELDS) {
    const [x, y, z, angle, group] = data.subarray(i, i + FIELDS) as unknown as [number, number, number, number, number]
    // 球場座標 (x, y, z) → three (x, z, -y)；椅子正面朝 +Z
    const seat = new Matrix4().makeRotationY(angle / 10000 + Math.PI / 2).setPosition(x / 100, z / 100, -y / 100)
    const list = groups.get(group)
    if (list)
      list.push(seat)
    else
      groups.set(group, [seat])
  }
  return [...groups.values()]
}

/** 椅背外形的一半（公尺）：上緣圓角、下緣略窄 */
const BACK_OUTLINE: ReadonlyArray<readonly [number, number]> = [[0.19, 0.42], [0.225, 0.52], [0.225, 0.74], [0.2, 0.8], [0.14, 0.83]]
/** 椅背往後仰：每高 1 公尺退多少 */
const RECLINE = 0.18
/** 各部位的明暗（不受光，明暗直接寫在頂點顏色） */
const SHADE = { backLow: 0.62, backHigh: 1, rim: 1.35, pan: 1.18, lip: 0.72, leg: 0.3 } as const

/** 一張椅子：椅背、椅背上緣、椅面、椅面前緣、椅腳。原點在踏面上，正面朝 +Z */
export function createSeatGeometry(): BufferGeometry {
  const position: number[] = []
  const color: number[] = []
  type Corner = readonly [x: number, y: number, z: number, shade: number]
  const quad = (a: Corner, b: Corner, c: Corner, d: Corner) => {
    for (const [x, y, z, shade] of [a, b, c, a, c, d]) {
      position.push(x, y, z)
      color.push(shade, shade, shade)
    }
  }
  const backZ = (y: number) => -(y - 0.42) * RECLINE
  const shadeAt = (y: number) => SHADE.backLow + (SHADE.backHigh - SHADE.backLow) * (y - 0.42) / 0.41
  BACK_OUTLINE.slice(1).forEach(([w1, y1], i) => {
    const [w0, y0] = BACK_OUTLINE[i]!
    quad([-w0, y0, backZ(y0), shadeAt(y0)], [w0, y0, backZ(y0), shadeAt(y0)], [w1, y1, backZ(y1), shadeAt(y1)], [-w1, y1, backZ(y1), shadeAt(y1)])
  })
  const [topW, topY] = BACK_OUTLINE.at(-1)!
  quad([-topW, topY, backZ(topY), SHADE.rim], [topW, topY, backZ(topY), SHADE.rim], [topW, topY, backZ(topY) - 0.05, SHADE.rim], [-topW, topY, backZ(topY) - 0.05, SHADE.rim])
  quad([-0.215, 0.43, 0.36, SHADE.pan], [0.215, 0.43, 0.36, SHADE.pan], [0.2, 0.41, 0, SHADE.pan * 0.7], [-0.2, 0.41, 0, SHADE.pan * 0.7])
  quad([-0.215, 0.37, 0.36, SHADE.lip], [0.215, 0.37, 0.36, SHADE.lip], [0.215, 0.43, 0.36, SHADE.lip], [-0.215, 0.43, 0.36, SHADE.lip])
  quad([-0.03, 0, 0.12, SHADE.leg], [0.03, 0, 0.12, SHADE.leg], [0.03, 0.4, 0.12, SHADE.leg], [-0.03, 0.4, 0.12, SHADE.leg])
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  geometry.computeVertexNormals()
  return geometry
}
