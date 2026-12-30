/** 畫面文字：模組不接 i18n，由呼叫端傳入；預設繁體中文，另附日文 */
import type { BpeMetricKey } from '../../bpe-data/core/types'
import type { ViewName } from './cameraViews'
import type { PitchMetricKey } from './pitchMetrics'

export interface PlayerSceneLabels {
  loading: string
  loadError: string
  disclaimer: string
  hitData: string
  pitchData: string
  /** 進壘偏左右的說法，{value} 會換成數值 */
  thirdBaseSide: string
  firstBaseSide: string
  pitchMetrics: Record<PitchMetricKey, string>
  metrics: Partial<Record<BpeMetricKey, string>>
  views: Record<ViewName, string>
}

export const ZH_TW_LABELS: PlayerSceneLabels = {
  loading: '載入 3D 場景中…',
  loadError: '3D 場景載入失敗',
  disclaimer: '示意：投手與打者資料不是同一球，球速與球進來的方向為打者那一球的實測，從投手到本壘前的弧線為推算；出手高度（手腕）與跨步距離由投手骨架算出；九宮格高度、進壘位置、前臂扭轉、手指與頭部朝向為推估；捕手動作、投打者資料以外時間的動作為模擬',
  hitData: '擊球數據',
  pitchData: '投球數據',
  thirdBaseSide: '三壘側 {value}',
  firstBaseSide: '一壘側 {value}',
  pitchMetrics: {
    ball_speed: '來球球速',
    plate_height: '進壘高度（推估）',
    plate_side: '進壘左右（推估）',
    release_height: '出手高度',
    stride_length: '跨步距離',
  },
  metrics: {
    exit_velocity: '擊球初速',
    launch_angle: '擊球仰角',
    distance: '飛行距離',
    bat_speed: '棒速',
    attack_angle: '攻擊角',
    estimated_hang_time: '滯空時間',
  },
  views: {
    catcher: '捕手後方',
    firstBase: '一壘側',
    thirdBase: '三壘側',
    top: '俯視',
    pitcher: '投手後方',
    batterClose: '打者近景',
    pitcherClose: '投手近景',
  },
}

export const JA_LABELS: PlayerSceneLabels = {
  loading: '3D シーンを読み込み中…',
  loadError: '3D シーンの読み込みに失敗しました',
  disclaimer: '参考表示：投手と打者のデータは同じ一球のものではなく、球速と球の入射方向は打者が打った球の実測値で、投手から本塁手前までの弧は推定です。リリース高さ（手首）とストライドは投手の骨格データから算出しています。ストライクゾーンの高さ、投球の通過位置、前腕のひねり、指、頭の向きは推定です。捕手の動きと、投手・打者の計測データ外の時間の動きはシミュレーションです',
  hitData: '打球データ',
  pitchData: '投球データ',
  thirdBaseSide: '三塁側 {value}',
  firstBaseSide: '一塁側 {value}',
  pitchMetrics: {
    ball_speed: '球速',
    plate_height: '通過高さ（推定）',
    plate_side: '通過左右（推定）',
    release_height: 'リリース高さ',
    stride_length: 'ストライド',
  },
  metrics: {
    exit_velocity: '打球速度',
    launch_angle: '打球角度',
    distance: '飛距離',
    bat_speed: 'スイング速度',
    attack_angle: 'アッパースイング度',
    estimated_hang_time: '滞空時間',
  },
  views: {
    catcher: '捕手後方',
    firstBase: '一塁側',
    thirdBase: '三塁側',
    top: '俯瞰',
    pitcher: '投手後方',
    batterClose: '打者アップ',
    pitcherClose: '投手アップ',
  },
}
