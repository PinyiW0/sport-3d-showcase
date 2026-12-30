/** 球場的日夜燈光、色調與材質設定 */
import type { BufferGeometry } from 'three'
import type { Surface } from './surfaceDetail'
import { Color } from 'three'

/** 陰影範圍（公尺）：正交 shadow camera 只包住本壘到投手丘這一帶，約 30 m 見方 */
export const SHADOW = { halfSize: 15, mapSize: 2048, center: [0, 0, -9] as const, sunOffset: [16, 22, 8] as const, bias: -0.0004, normalBias: 0.03 }

/** 看台座位的材質 */
export const SEAT_MATERIALS = new Set(['M_Seat'])

/** 立體椅子的顏色（與貼圖同一種深藍），以及離鏡頭多遠就改用貼圖 */
export const SEAT_COLOR = new Color().setRGB(0.10, 0.20, 0.42)

export const SEAT_NEAR_M = 85

/** 改成不受光的看台材質：座位遠看不會一排排閃爍，弧形矮牆也不會一段亮一段暗 */
export const UNLIT_STANDS = new Set([...SEAT_MATERIALS, 'M_Aisle', 'M_Concrete', 'M_Rail'])

/** 這些薄牆的頂面從場內看只有一條縫，照到主光會變成斷斷續續的白點，所以壓暗 */
export const DIM_TOP = new Set(['M_LedStrip'])

export const TOP_FACE_SCALE = 0.12

export function dimTopFaces(geometry: BufferGeometry): void {
  const normal = geometry.getAttribute('normal')
  const color = geometry.getAttribute('color')
  if (!color)
    return
  for (let i = 0; i < normal.count; i++) {
    if (Math.abs(normal.getY(i)) > 0.9)
      color.setXYZ(i, color.getX(i) * TOP_FACE_SCALE, color.getY(i) * TOP_FACE_SCALE, color.getZ(i) * TOP_FACE_SCALE)
  }
}

/** 外野燈塔的光暈往鏡頭移幾公尺，要比前方看台的深度大 */
export const GLOW_PULL_M = 34

/** 看台各材質在日間、夜間的亮度倍率：夜間把看台壓暗，只留燈條與螢幕是亮的，場內才會跳出來 */
export const STAND_TINT: Record<string, { day: number, night: number }> = {
  M_Seat: { day: 0.4, night: 0.2 },
  M_Aisle: { day: 0.36, night: 0.1 },
  M_Concrete: { day: 0.36, night: 0.07 },
  M_Roof: { day: 0.45, night: 0.18 },
  M_Rail: { day: 0.32, night: 0.07 },
  M_Building: { day: 0.5, night: 0.22 },
}

/** 夜間會自己發光的球場材質與強度：燈箱、記分板螢幕、包廂玻璃、燈條 */
export const NIGHT_EMISSIVE: Record<string, number> = { M_Lamp: 5, M_Screen: 1.6, M_Glass: 1.2, M_LedStrip: 0.8 }

/**
 * 日間與夜間各一組燈光設定。
 * 日間：午後斜陽，暖色主光從低角度照進來、影子拉長；藍天薄雲，遠處帶一點冷色霧氣，和暖光對比。
 * 夜間：燈塔的冷白光從高處打下來，天空與看台暗下去，場內對比拉高。
 */
export const LIGHTING = {
  day: {
    fog: 0xA9C8EA,
    fogDensity: 0.0016,
    exposure: 1.05,
    environment: 0.35,
    hemiSky: 0xBCD4F2,
    hemiGround: 0x8C6F48,
    hemiIntensity: 0.7,
    sun: 0xFFE2BC,
    sunIntensity: 3.7,
    sunOffset: [20, 13, 9] as const,
    fill: 0xA9C4EE,
    fillIntensity: 0.45,
    fillHeight: 24,
    poolStrength: 0.38,
    signScale: 0.3,
  },
  night: {
    fog: 0x0A1220,
    fogDensity: 0.0042,
    exposure: 1.0,
    environment: 0.16,
    hemiSky: 0x3C4F80,
    hemiGround: 0x1C1A18,
    hemiIntensity: 0.32,
    sun: 0xFFF3E0,
    sunIntensity: 3.6,
    sunOffset: [12, 24, 6] as const,
    // 補光壓低，成為球員背後的輪廓光
    fill: 0xBFD4FF,
    fillIntensity: 1.5,
    fillHeight: 9,
    poolStrength: 0.72,
    signScale: 0.45,
  },
} as const

export const LIGHT_POOL = { center: [0, -9], inner: 9, outer: 48 } as const

/** 場地顏色倍率 */
export const FIELD_GRADE: Record<string, readonly [number, number, number]> = {
  M_GrassA: [0.8, 0.62, 0.5],
  M_GrassB: [0.8, 0.62, 0.5],
  M_Apron: [0.8, 0.62, 0.5],
  M_Dirt: [0.85, 0.76, 0.69],
  M_DirtDark: [0.85, 0.76, 0.69],
}

/** 場地各材質的表面紋路 */
export const FIELD_SURFACE: Record<string, Surface> = {
  M_GrassA: 'grass',
  M_GrassB: 'grass',
  M_Apron: 'grass',
  M_Dirt: 'dirt',
  M_DirtDark: 'dirt',
  M_Line: 'chalk',
  M_Wall: 'wall',
  M_Concrete: 'wall',
}

/** 平面的漆與看板：關掉反光，低角度的補光才不會在上面打出刺眼的白斑 */
export const MATTE = new Set(['M_Board', 'M_Screen', 'M_Glass', 'M_Concrete', 'M_Roof', 'M_Wall', 'M_Dark', 'M_Line', 'M_Base', 'M_Fascia', 'M_LedStrip', 'M_Rail', 'M_WallTop', 'M_GrassA', 'M_GrassB', 'M_Apron', 'M_Plaza', 'M_Dirt', 'M_DirtDark'])
