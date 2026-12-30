/** 人物的配色與材質：依材質名稱上色、貼布料紋路 */
import type { Material, Mesh, MeshStandardMaterial, Object3D, Texture } from 'three'
import { Color, MeshPhysicalMaterial } from 'three'
import { applySurface } from './surfaceDetail'

export const FABRIC_REPEAT = 35

export const FABRIC_NORMAL_SCALE = 0.5

/** 球衣球褲皺褶的深度倍率 */
export const FOLD_SCALE = 1.5

/** 球員隊色：以材質名稱對應，未列出的材質（膚色、腰帶、鞋）維持模型原色 */
export interface TeamColors {
  jersey: number
  pants: number
  sleeve: number
  sock: number
  cap: number
  trim: number
  helmet: number
  number: number
}

export const PITCHER_COLORS: TeamColors = { jersey: 0xB3202A, pants: 0xE9E6DF, sleeve: 0x8F1822, sock: 0xB3202A, cap: 0x8F1822, trim: 0xF2F2F2, helmet: 0x8F1822, number: 0xF2F2F2 }

export const BATTER_COLORS: TeamColors = { jersey: 0x1D3F7A, pants: 0xC9CED6, sleeve: 0x14305F, sock: 0x1D3F7A, cap: 0x14305F, trim: 0xE6E6E6, helmet: 0x14305F, number: 0xF2F2F2 }

export const MATERIAL_COLOR_KEY: Record<string, keyof TeamColors> = {
  M_Jersey: 'jersey',
  M_Pants: 'pants',
  M_Sleeve: 'sleeve',
  M_Sock: 'sock',
  M_Cap: 'cap',
  M_Trim: 'trim',
  M_Helmet: 'helmet',
  M_Number: 'number',
  M_Stripe: 'jersey',
  M_BeltLoop: 'pants',
}

/** 模型的膚色（線性色彩空間，與建模腳本的 M_Skin 相同）與打擊手套顏色 */
export const SKIN_COLOR = new Color().setRGB(0.62, 0.42, 0.32)

export const BATTING_GLOVE_COLOR = new Color(0xE8E8EC)

/** 吃布料織紋法線貼圖的材質 */
export const FABRIC_MATERIALS = new Set(['M_Jersey', 'M_Pants', 'M_Sleeve', 'M_Sock', 'M_Cap', 'M_Trim', 'M_Stripe'])

export const FABRIC_ROUGHNESS = 0.85

/** 非布料材質的粗糙度；M_Skin 維持模型原色 */
export const OTHER_ROUGHNESS: Record<string, number> = { M_Shoe: 0.45, M_Belt: 0.45, M_Skin: 0.58, M_Guard: 0.6, M_Mitt: 0.62, M_MittWeb: 0.62 }

/** 場上其他人不是主角：全身白色，只留一點灰分出帽子與襪子 */
export const EXTRA_COLORS: TeamColors = { ...PITCHER_COLORS, jersey: 0xF1F2F4, pants: 0xF1F2F4, sleeve: 0xE4E7EB, sock: 0xE4E7EB, cap: 0xDDE1E7, trim: 0xE4E7EB }

/** 捕手護具用深一點的藍灰，和白衣分得開，又不搶主角 */
export const CATCHER_COLORS: TeamColors = { ...EXTRA_COLORS, helmet: 0x52617A }

/** 複製材質（讓兩位球員、及模型資源互不影響），依材質名稱換隊色、布料質感與粗糙度 */
export function styleMaterial(material: Material, colors: TeamColors, fabric: Texture | null, isBatter: boolean): Material {
  const key = MATERIAL_COLOR_KEY[material.name]
  // 頭盔：帶一點清漆的塑膠殼，換成 MeshPhysicalMaterial
  if (material.name === 'M_Helmet') {
    const helmet = new MeshPhysicalMaterial({ color: colors.helmet, roughness: 0.55, metalness: 0, clearcoat: 0.22, clearcoatRoughness: 0.5 })
    helmet.name = material.name
    return helmet
  }
  const copy = material.clone()
  const standard = copy as MeshStandardMaterial
  if (key)
    standard.color?.setHex(colors[key])
  if (material.name === 'M_Guard' || material.name === 'M_GloveCuff')
    standard.color?.setHex(colors.helmet)
  // 帽縫比帽子深一點才看得到
  if (material.name === 'M_CapSeam')
    standard.color?.setHex(colors.cap).multiplyScalar(0.45)
  // 手：打者戴打擊手套；投手的手維持膚色
  if (material.name === 'M_Glove')
    standard.color?.copy(isBatter ? BATTING_GLOVE_COLOR : SKIN_COLOR)
  if (FABRIC_MATERIALS.has(material.name)) {
    standard.roughness = FABRIC_ROUGHNESS
    standard.metalness = 0
    // 模型自己帶皺褶法線圖的材質（球衣、球褲）不蓋掉，其餘布料才套織紋
    if (material.name === 'M_Jersey' || material.name === 'M_Pants') {
      // glTF 貼圖的上下方向與 three 相反，y 要取負；寫成正的話，每塊布的接縫會變成一條硬線
      standard.normalScale?.set(FOLD_SCALE, -FOLD_SCALE)
      applySurface(standard, 'cloth')
    }
    if (fabric && !standard.normalMap) {
      standard.normalMap = fabric
      standard.normalScale?.set(FABRIC_NORMAL_SCALE, FABRIC_NORMAL_SCALE)
    }
  }
  else if (OTHER_ROUGHNESS[material.name] != null) {
    standard.roughness = OTHER_ROUGHNESS[material.name]!
  }
  return copy
}

export function styleMeshes(root: Object3D, colors: TeamColors, fabric: Texture | null, isBatter: boolean): void {
  root.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh)
      return
    mesh.frustumCulled = false // 蒙皮網格的包圍球是綁定姿勢的，人物被搬到別處時會被誤判在畫面外
    mesh.castShadow = true
    mesh.receiveShadow = true
    const style = (material: Material): Material => {
      const styled = styleMaterial(material, colors, fabric, isBatter)
      // 沒有貼圖座標的零件（領口滾邊）只會取到貼圖角落的暗點，貼圖全部拿掉
      if (!mesh.geometry.attributes.uv)
        Object.assign(styled, { map: null, normalMap: null, aoMap: null, roughnessMap: null, metalnessMap: null })
      return styled
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(style) : style(mesh.material)
  })
}
