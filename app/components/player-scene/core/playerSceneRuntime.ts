/**
 * 投手＋打者＋球場的 3D 場景本體（框架無關，不依賴 Vue）。
 *
 * 資料流：
 *   outcome.json（投手 COCO-17、250fps）─ parsePitchOutcome ─┐
 *   BPE 結果（打者 17 點＋球棒＋球、125fps）─ parseBpeResult ─ toBpePose ─┤
 *     → 補缺值＋零相位低通（poseFilter）→ cm z-up 轉公尺 y-up（toThreeSpace）
 *     → 校正骨長（calibrateSkeleton）→ 每幀 PoseRetargeter.apply 驅動綁骨模型
 *
 * 座標：three 座標、公尺、y-up；本壘板尖端在原點，投手方向為 -Z，一壘方向為 +X。
 * BPE／outcome 的 (x, y, z)（cm、z-up）轉成 (x, z, -y) × 0.01，剛好落在這個約定上。
 *
 * 時間：兩筆資料不是同一球。球路從投手的手接到打者那一球的實測方向與速度（pitchPath.ts），「投手出手時刻」對齊「打者擊球時刻往前一段球的飛行時間」，
 * 合成一條共用時間軸（0 起算，長度涵蓋兩段資料與擊球後的飛行）；資料範圍外的人物停在首／末幀。
 *
 * 渲染：on-demand。暫停時不跑 rAF，只有時間、視角、平滑開關變動或相機被拖曳時才排一次重繪。
 */
import type { BufferGeometry, CanvasTexture, Material, Object3D, SkinnedMesh, Texture } from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { StrikeZoneBounds } from '../../baseball-field/core/fieldGeometry'
import type { BpeMetricValue } from '../../bpe-data/core/types'
import type { BpePose } from './bpePose'
import type { ViewName } from './cameraViews'
import type { MittPlan } from './catcherMitt'
import type { BodyLengths, CrouchSpec } from './crouchPose'
import type { CameraPose } from './followCamera'
import type { FootTrack } from './footPlant'
import type { GripGuide } from './gripPose'
import type { RollSample } from './gripRoll'
import type { IncomingBall } from './incomingBall'
import type { PitchMetricValue } from './pitchMetrics'
import type { BallPath } from './pitchPath'
import type { TeamColors } from './playerStyle'
import type { PostFx } from './postFx'
import type { BatSample } from './swingTrail'
import type { PoseFrameVec } from './types'
import { ACESFilmicToneMapping, AdditiveBlending, Box3, BoxGeometry, CircleGeometry, Color, DirectionalLight, DoubleSide, FogExp2, Group, HemisphereLight, InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, MOUSE, NoColorSpace, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Quaternion, Ray, Raycaster, RepeatWrapping, RingGeometry, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader, TOUCH, Vector2, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { getStrikeZone, HOME_PLATE } from '../../baseball-field/core/fieldGeometry'
import { advanceClock } from '../../batter-pose/core/playback'
import { parseBpeResult } from '../../bpe-data/core/parseBpeResult'
import { disposeObject3D } from '../../scene3d/core/viewport'
import { fetchAsset, fetchModel } from './assetLoader'
import { createBallTrail, updateBallTrail } from './ballTrail'
import { heightPivot, heightRangeCm, medianHeightM, moveBatWithHands, scaleFrames } from './batterHeight'
import { readHitFlight, toBpePose } from './bpePose'
import { focusDepth, labelShift, mapNearReach, mapShift, pivotDepth } from './cameraFocus'
import { CAMERA_LIMITS, DEFAULT_FOV, fitFov, mapPreset, showsLandingLabel, VIEW_PRESETS } from './cameraViews'
import { mittWrist, planMitt } from './catcherMitt'
import { medianBatLength, nearestContactFrame } from './contact'
import { catcherSpec, crouchPoints, measureBody, overlapsZone, restingHand } from './crouchPose'
import { fielderAngle } from './fielderTurn'
import { createFallbackField } from './fieldFallback'
import { followPose } from './followCamera'
import { appendFinish, BAT_HEAD, batterFinish, KNOB, pitcherFinish, prependStance } from './followThrough'
import { buildFootTrack, LegPoser } from './footPlant'
import { FrameFade } from './frameFade'
import { GRIP_OFFSET_LOWER_M, GRIP_OFFSET_UPPER_M, gripWeight, pickLowerHand } from './gripIk'
import { GripPoser } from './gripPose'
import { smoothRoll } from './gripRoll'
import { FistPose } from './handPose'
import { fitIncomingBall } from './incomingBall'
import { applyLightPool } from './lightPool'
import { bakeStatic, disposeMaterials, FrameBudget, mergePlainParts } from './meshBudget'
import { MOUND, moundHeightAt, placePitcherFrames } from './pitcherPlacement'
import { incomingMetrics, pitcherMetrics } from './pitchMetrics'
import { accelerationPath, measuredPitch, simulatePitch } from './pitchPath'
import { parsePitchOutcome } from './pitchPose'
import { BATTER_COLORS, CATCHER_COLORS, EXTRA_COLORS, FABRIC_REPEAT, FABRIC_ROUGHNESS, PITCHER_COLORS, styleMeshes } from './playerStyle'
import { DEFAULT_CUTOFF_HZ, estimateSampleRateHz, smoothPoseFrames } from './poseFilter'
import { calibrateSkeleton, DEFAULT_BONE_MAP, medianLegLengthM, PoseRetargeter, toThreeSpace } from './poseRetarget'
import { ARM_JOINTS, flatGround, floorIndex, L_ANKLE, L_HIP, R_ANKLE, R_HIP, restAnkleHeight, samplePose, toVec } from './poseSampling'
import { createPostFx } from './postFx'
import { createSeatGeometry, parseSeats } from './seats'
import { addClouds, createBlobTexture, createGlowTexture, createLabelTexture, createSkyDome } from './skyAndSprites'
import { slowMotionRate } from './slowMotion'
import { DIM_TOP, dimTopFaces, FIELD_GRADE, FIELD_SURFACE, GLOW_PULL_M, LIGHT_POOL, LIGHTING, MATTE, NIGHT_EMISSIVE, SEAT_COLOR, SEAT_MATERIALS, SEAT_NEAR_M, SHADOW, STAND_TINT, UNLIT_STANDS } from './stadiumLook'
import { applySurface, applyWindows, clampVertexColors } from './surfaceDetail'
import { createSwingTrail, revealSwingTrail } from './swingTrail'

export const PLAYBACK_RATES = [0.1, 0.25, 0.5, 1] as const

/** 打者資料的取樣率（Hz），逐格一步 = 1/125 秒；資料缺 sample_period_s 時的備用值 */
const BATTER_FPS = 125

/** 球在投手手裡時，離手腕多遠（沿前臂方向，公尺） */
const BALL_IN_HAND_M = 0.11

/** 球落地後時間軸再留一點才循環 */
const AFTER_LANDING_SEC = 1.5

/** 揮棒軌跡涵蓋擊球前後幾秒，以及擊球後留在畫面上多久 */
const SWING_TRAIL = { before: 0.2, after: 0.13, hold: 1, opacity: 0.55 } as const

/** 單次 tick 的時間跳動上限（秒）：分頁切回來或卡頓後不讓動畫瞬間飛過去 */
const MAX_TICK_DELTA_SEC = 0.1

export type SceneQuality = 'high' | 'low'

/** 好球帶寬度（本壘板寬 17 吋）與本壘板尖端到前緣的距離 */
const CONTACT_RING_SEC = 0.12

const STRIKE_ZONE_WIDTH_M = (HOME_PLATE.halfWidth * 2) / 100

/** 好球帶所在的縱深：本壘板側角那條線（專案規格 Y = 21.59 cm，進壘點在這個平面取值） */
const STRIKE_ZONE_Y_M = HOME_PLATE.notchY / 100

/** 每種角色身上才有的零件；沒列到的全部隱藏（手套另外依慣用手決定） */
const ROLE_PARTS = {
  batter: ['Helmet', 'HelmetDetail', 'LegGuard', 'ElbowGuard', 'GloveCuffL', 'GloveCuffR'],
  pitcher: ['Cap', 'CapDetail'],
  catcher: ['Helmet', 'HelmetDetail', 'Mask', 'ChestGuard', 'LegGuard', 'LegGuardR', 'MittL'],
} as const

type Role = keyof typeof ROLE_PARTS

const OPTIONAL_PARTS = ['Helmet', 'HelmetDetail', 'Cap', 'CapDetail', 'Mask', 'ChestGuard', 'LegGuard', 'LegGuardR', 'ElbowGuard', 'GloveCuffL', 'GloveCuffR', 'MittL', 'MittR']

/** 捕手的髖部位置（公尺） */
const CATCHER_HIP = new Vector3(0, 0.4, 1.45)

const CATCHER_CENTER = new Vector3(0, 0.7, 1.45)

/** 打者放開球棒的那隻手，手指自然彎幾成（1 是握拳） */
const RELEASED_HAND_CURL = 0.3

/** 球在手裡是真實大小，離手後這段時間內放大到 BALL_RADIUS_M，遠看才看得到 */
const BALL_GROW_SEC = 0.2

/** 捕手右手放鬆時四指彎幾成（1 是握拳）；拇指張開，才不會插進大腿 */
const CATCHER_HAND_CURL = 0.18

/** 手套指尖的方向，與手腕到手套中心的距離 */
const MITT_FINGERS = new Vector3(0.1, 0.9, -0.42).normalize()

const MITT_POCKET_M = 0.13

/** 手套每往旁邊伸 1 公尺，上身傾幾弧度 */
const CATCHER_SWAY = 0.3

/** 視線離捕手多近算疊到好球帶（公尺）。藏起來之後要離遠一點才放回來，鏡頭停在邊界時才不會一閃一閃 */
const CATCHER_OVERLAP_M = { hide: 0.85, show: 1.1 }

/** 守備員的站位（球場座標，公尺：x 朝一壘側、y 朝中外野） */
const EXTRA_SPOTS: ReadonlyArray<{ x: number, y: number }> = [
  { x: 21, y: 25 },
  { x: 9, y: 40 },
  { x: -9, y: 40 },
  { x: -21, y: 25 },
  { x: -38, y: 78 },
  { x: 0, y: 96 },
  { x: 38, y: 78 },
]

/** 遠處看不到的小零件，守備員不畫 */
const EXTRA_SKIP = new Set(['M_ShoeLace', 'M_ShoeAccent', 'M_ShoeTongue', 'M_Outsole', 'M_MittLace', 'M_Buckle', 'M_BeltLoop', 'M_Button', 'M_CapSeam', 'M_Hole'])

const MITT_MATERIALS = new Set(['M_Mitt', 'M_MittWeb'])

const BALL_RADIUS_M = 0.045

/** 打擊區前緣到全壘打牆的邊線長度 */
const FOUL_LINE_M = 100

const BALL_SPIN_AXIS = new Vector3(1, 0, 0)

const SHADOW_RADIUS_M = 0.5

const MOUND_CENTER_Z = MOUND.centerZ

/** 自由環繞的限制（公尺） */
/** 握棒的手指與手肘方向：每隔多久取一個樣本、平滑的寬度 */
const GUIDE_STEP_MS = 4

const GUIDE_SMOOTH_MS = 40

const MAX_PIXEL_RATIO = 2

const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const

/** 模型與貼圖的網址：由呼叫端給，部署在子路徑時才接得上前綴 */
export interface PlayerSceneAssets {
  player: string
  /** 載不到時退回程式生成的簡易球場 */
  stadium: string
  /** 看台立體椅子的位置，跟球場模型一起產生；載不到就只剩貼圖座位 */
  seats: string
  /** 縫線棒球；載不到就用白色圓球 */
  ball: string
  /** 布料法線貼圖；載不到就不貼 */
  fabricNormal: string
}

export interface PlayerSceneOptions {
  /** BPE 結果檔網址（result-envelope-v2 JSON） */
  bpeUrl: string
  /** 投手 outcome.json 網址 */
  pitchUrl: string
  assets: PlayerSceneAssets
  /** 打者身高（cm）：九宮格與人物大小照這個值；不給就由骨架估算 */
  batterHeightCm?: number
  /** 載入後是否自動播放；預設依 prefers-reduced-motion（開啟減少動態時不自動播放） */
  autoplay?: boolean
}

export interface PlayerSceneState {
  timeSec: number
  durationSec: number
  /** 擊球那一格的時間 */
  contactSec: number
  /** 投手出手的時間 */
  releaseSec: number
  playing: boolean
  rate: number
  smoothing: boolean
  /** 夜間燈光：深色天空、燈塔發光 */
  night: boolean
  view: ViewName
  /** 球場來源：glb 載入失敗時為 fallback */
  stadium: 'glb' | 'fallback'
  quality: SceneQuality
  /** 是否畫出揮棒軌跡 */
  swingTrail: boolean
  /** 擊球前後是否自動放慢 */
  autoSlow: boolean
  /** 擊球後鏡頭是否跟著球；使用者途中自己動鏡頭時會變回 false */
  followBall: boolean
}

/** 兩組資料（原始／平滑）各自的三座標序列 */
interface Series {
  pitch: PoseFrameVec[]
  batter: PoseFrameVec[]
  bat: PoseFrameVec[]
}

/** 實際播放的動作：量測資料前後接上模擬的等球與收尾；打者的點後面帶球棒兩點 */
interface Motion {
  pitch: PoseFrameVec[]
  batter: PoseFrameVec[]
  /** 每隻手握棒時手指與手肘的方向，第一次用到才算 */
  gripGuides?: GripGuide[][]
}

type HandAimer = (along: Vector3, palm: Vector3) => void

/** 本壘後方的捕手：畫面上和好球帶疊在一起時（從正後方、投手後方看），整個人不畫 */
interface CatcherRig {
  rig: PlayerRig
  body: BodyLengths
  spec: CrouchSpec
  mitt: MittPlan
  feet: FootTrack
  aimMitt: HandAimer | null
  aimHand: HandAimer | null
  /** 右手搭在大腿上的朝向：腿不動，所以固定 */
  rest: ReturnType<typeof restingHand>
  /** 上次擺姿勢時手套的手腕位置；沒變就不用重算 */
  wrist: Vector3 | null
  hidden: boolean
}

interface PlayerRig {
  container: Group
  retargeter: PoseRetargeter
  shadow: Mesh
  skinned: SkinnedMesh[]
  /** 目前這一幀取樣出的 17 點（重複使用，不每幀配置） */
  points: Array<Vector3 | null>
  fist: FistPose
  legs: LegPoser
  /** 整段的腳尖方向與踩地高度 */
  feet: FootTrack
  /** 左、右手的握棒姿勢 */
  grips: Array<GripPoser | null>
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url)
  if (!response.ok)
    throw new Error(`載入失敗（${response.status}）：${url}`)
  return response.json()
}

/** 預測飛行的拋物線分段數與顏色 */
const FLIGHT_COLOR = 0xFFB020

/** 投球是藍色彗尾，擊球是金色 */
const PITCH_TRAIL = { color: 0x3D8BFF, hot: 0xCFE6FF, tailSec: 0.16, lineOpacity: 0.5 } as const

const FLIGHT_TRAIL = { color: FLIGHT_COLOR, hot: 0xFFE9B0, tailSec: 0.4, lineOpacity: 0.75 } as const

/** 真實棒球的半徑（公尺）：進壘圓點用真實大小，看得出有沒有擦到框線 */
const REAL_BALL_RADIUS_M = 0.037

/** 本壘到落點的地面虛線（公尺） */
const GROUND_LINE = { width: 0.08, dash: 0.7, gap: 0.5 }

/** 擊球閃光、落地漣漪持續幾秒；投球軌跡在九宮格消失前幾秒開始淡出 */
const FLASH_SEC = 0.09

const RIPPLE_SEC = 0.6

const TRAIL_FADE_SEC = 0.3

/** 球的旋轉（每秒幾圈）：真實直球約 36 圈，畫面上會看成亂閃，這裡放慢示意 */
const BALL_SPIN_RPS = 7

/** 球棒：旋轉體輪廓，+Y 軸從握把端（0）到棒頭端（1），長度由每幀 scale.y 決定；半徑為公尺 */
const BAT_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, 0.012],
  [0.012, 0.0155],
  [0.03, 0.0115],
  [0.06, 0.0098],
  [0.3, 0.0105],
  [0.5, 0.0185],
  [0.65, 0.027],
  [0.78, 0.031],
  [0.93, 0.032],
  [0.975, 0.029],
  [0.995, 0.019],
  [1, 0],
]

export class PlayerSceneRuntime {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera: PerspectiveCamera
  private controls: OrbitControls
  private container: HTMLElement
  private resizeObserver: ResizeObserver
  private sun: DirectionalLight
  private envTexture: Texture
  /** 打者哪隻手是下手（靠握把尾端），整段固定 */
  private lowerHand: 'left' | 'right'
  private fabricNormal: Texture | null
  private quality: SceneQuality = 'high'
  private pitcher: PlayerRig
  private batter: PlayerRig
  private playerSource: Object3D
  private batMesh: Mesh
  private readonly frameFade: FrameFade
  private readonly ballMesh = new Group()
  /** 守備員的身體與手套，各一個同款批次繪製的網格 */
  private fielders: InstancedMesh[] = []
  /** 近處看台的立體椅子，一段看台一個 */
  private seats: InstancedMesh[] = []
  /** 俯視拉高時加粗的邊線：真的邊線只有 12 公分寬，高處看會斷斷續續 */
  private mapLines: Mesh[] = []
  /** 球模型縮放到 BALL_RADIUS_M 的倍率 */
  private ballScale = 1
  /** 握球的手目前的方向，與離手那一刻的方向 */
  private ballTurn = new Quaternion()
  private releaseTurn = new Quaternion()
  private pitchPath!: BallPath
  private flightPath: BallPath | null = null
  private releaseSec = 0
  private ballTrail!: ReturnType<typeof createBallTrail>
  private ballGlow!: Sprite
  private contactFlash!: Sprite
  private landingRipple: Mesh<RingGeometry, MeshBasicMaterial> | null = null
  private zoneMark!: Group
  /** 由骨架估出的打者身高（cm） */
  readonly estimatedHeightCm: number
  /** 可輸入的打者身高範圍（cm） */
  readonly heightRangeCm: [number, number]
  /** 實際採用的打者身高（cm） */
  readonly batterHeightCm: number
  /** 九宮格的上下左右緣（cm） */
  readonly strikeZoneCm: StrikeZoneBounds
  private contactRing!: Mesh<RingGeometry, MeshBasicMaterial>
  private swingTrail!: ReturnType<typeof createSwingTrail>
  private swingTrailOn = true
  private autoSlow = true
  private followBall = false
  /** 開始跟球之前的鏡頭；沒在跟球時為 null */
  private followHome: CameraPose | null = null
  /** 目前視角在標準寬高比下的視野，窄畫布會再放寬 */
  private lens = DEFAULT_FOV
  private contactFrame = 0
  /** 資料給的擊球點 */
  private measuredContact: Vector3 | null = null
  private batLength = 0.84
  private raw: Series
  private smooth: Series
  private motions!: { raw: Motion, smooth: Motion }
  private series: Series
  private ball: Array<Vector3 | null>
  private gripAxis = new Vector3()
  private gripTarget = new Vector3()
  /** 下手這一幀的握棒權重（0 = 沒握），球棒跟手用 */
  private pitcherThrowsLeft = false
  /** 共用時間軸（秒）到各資料本地時間（毫秒）的偏移：local = shared*1000 - offset */
  private batterOffsetMs: number
  private pitchOffsetMs: number
  private batterFrameSec: number
  private durationSec: number
  private timeSec = 0
  private playing = false
  private rate: number = PLAYBACK_RATES[2]
  private smoothing = true
  private night = true
  private flightGroup: Group | null = null
  private flightArc: ReturnType<typeof createBallTrail> | null = null
  private flightLabel: Sprite | null = null
  /** 落點的圓圈與圓點，大小隨鏡頭遠近調整 */
  private landingMarks: Mesh[] = []
  private landing: Vector3 | null = null
  /** 落點記號與方向線的材質：俯視時蓋過看台屋頂 */
  private mapOverlay: Material[] = []
  /** 俯視往本壘後方能移多遠，見 mapNearReach */
  private mapReach: number | undefined
  private flightLabelTexture: CanvasTexture | null = null
  /** 守備員腳下的假陰影，換燈光時依光的方向重新擺 */
  private extraShadows: InstancedMesh<CircleGeometry, MeshBasicMaterial> | null = null
  private standTints: Array<{ material: MeshBasicMaterial | MeshStandardMaterial, base: Color, day: number, night: number }> = []
  private catcher: CatcherRig | null = null
  private zoneCenter = new Vector3()
  /** 這次擊球的數值（BPE 資料給的） */
  readonly metrics: readonly BpeMetricValue[]
  readonly pitchMetrics: readonly PitchMetricValue[]
  /** 打者資料量到的來球；擊球前量到的格數太少時為 null */
  private readonly incoming: IncomingBall | null
  private blobTexture: CanvasTexture | null = null
  private hemi!: HemisphereLight
  private fills: DirectionalLight[] = []
  private daySky!: Mesh
  private nightSky!: Mesh
  private glows: Array<{ sprite: Sprite, anchor: Vector3, pull: number }> = []
  private glowSize = 0
  private windowNight = { value: 0 }
  private glowTexture!: CanvasTexture
  private lampMaterials: MeshStandardMaterial[] = []
  private strikeZone = new Group()
  private zoneStartSec = 0
  private zoneEndSec = 0
  private view: ViewName = 'catcher'
  private stadium: 'glb' | 'fallback'
  private frameId = 0
  /** 時間或資料有變、姿勢要重算；只轉鏡頭時不重算姿勢與陰影 */
  private poseDirty = true
  private frameBudget = new FrameBudget()
  private maxPixelRatio = MAX_PIXEL_RATIO
  private raycaster = new Raycaster()
  /** 滾輪縮放前的鏡頭；縮出界時退回去 */
  private touches = new Map<number, { x: number, y: number }>()
  private beforeZoom: { position: Vector3, target: Vector3 } | null = null
  private lastNow = 0
  private disposed = false
  /** 場景全部建好才開始更新畫面；建到一半失敗時不會繼續跑 */
  private ready = false
  private postFx: PostFx
  private poolStrength = { value: 0 }
  private listeners = new Set<(state: PlayerSceneState) => void>()
  private onVisibility = (): void => {
    if (document.hidden)
      this.pause()
  }

  /** 環境反射（頭盔、球棒清漆）：RoomEnvironment 經 PMREM，強度調低 */
  private createEnvironment(): Texture {
    const pmrem = new PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    const { texture } = pmrem.fromScene(room, 0.04)
    room.dispose()
    pmrem.dispose()
    return texture
  }

  /** 平板切到別的 App 時，系統可能收回顯示資源；還回來後，環境反射要重算、畫面要重畫一次 */
  private onContextRestored = (): void => {
    if (this.disposed)
      return
    this.envTexture.dispose()
    this.envTexture = this.createEnvironment()
    this.scene.environment = this.envTexture
    this.poseDirty = true
    this.requestRender()
  }

  /** 跟球途中自己動鏡頭：停止跟球，鏡頭留在原地 */
  private onControlsStart = (): void => {
    if (!this.followHome)
      return
    this.followHome = null
    this.followBall = false
    this.requestRender()
  }

  private onControlsChange = (): void => {
    this.clampCamera()
    this.updateDepthRange()
    this.updateMapLines()
    this.updateFog()
    this.requestRender()
  }

  /**
   * 縮放與旋轉前，先把注視點移到「游標指到的東西」那個深度（沿視線移動，畫面不會跳）。
   * OrbitControls 的 zoomToCursor 會朝游標方向前進，步伐依注視點距離決定，所以深度對了，指哪裡就放大哪裡。
   */
  private refocus(clientX: number, clientY: number, zooming: boolean): void {
    const bounds = this.renderer.domElement.getBoundingClientRect()
    const pointer = new Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((clientY - bounds.top) / bounds.height) * 2,
    )
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(pointer, this.camera)
    const boxes = [this.batter, this.pitcher].map(rig => new Box3().setFromPoints(rig.points.filter(p => p != null)).expandByScalar(0.15))
    const forward = this.camera.getWorldDirection(new Vector3())
    const ray = this.raycaster.ray
    const found = this.view === 'top'
      // 俯視：注視點放在地面，拖曳時地面才會剛好跟著游標走
      ? focusDepth(zooming ? ray : new Ray(ray.origin, forward), forward, [], CAMERA_LIMITS.mapMaxHeight * 2)
      : zooming ? focusDepth(ray, forward, boxes) : pivotDepth(ray, forward, boxes, CAMERA_LIMITS.maxDistance)
    if (found != null)
      this.controls.target.copy(this.camera.position).addScaledVector(forward, Math.max(found, CAMERA_LIMITS.minDistance))
    if (zooming)
      this.beforeZoom = { position: this.camera.position.clone(), target: this.controls.target.clone() }
  }

  private onWheel = (event: WheelEvent): void => this.refocus(event.clientX, event.clientY, true)

  /** 一指（或滑鼠）按下是旋轉；兩指是縮放，以兩指中點為準，手指移動時跟著重算 */
  private onPointer = (event: PointerEvent): void => {
    if (event.type === 'pointerup' || event.type === 'pointercancel') {
      this.touches.delete(event.pointerId)
      return
    }
    if (event.type === 'pointermove' && !this.touches.has(event.pointerId))
      return
    if (event.pointerType === 'touch')
      this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const [a, b] = [...this.touches.values()]
    if (a && b)
      this.refocus((a.x + b.x) / 2, (a.y + b.y) / 2, true)
    else if (event.type === 'pointerdown')
      this.refocus(event.clientX, event.clientY, false)
  }

  private tick = (now: number): void => {
    this.frameId = 0
    if (this.disposed)
      return
    if (this.playing) {
      const deltaS = this.lastNow ? Math.min((now - this.lastNow) / 1000, MAX_TICK_DELTA_SEC) : 0
      const result = advanceClock({ clockS: this.timeSec, deltaS, rate: this.autoSlow ? slowMotionRate(this.rate, this.timeSec, this.contactSec) : this.rate, durationS: this.durationSec, loop: true })
      // 播完回到開頭：淡化接過去
      if (result.clockS < this.timeSec)
        this.fadeFrame()
      this.timeSec = result.clockS
      this.poseDirty = true
      const advice = this.lastNow ? this.frameBudget.push(now - this.lastNow, this.quality === 'low') : 'keep'
      if (advice === 'lower') {
        this.lowerQuality()
      }
      else if (advice === 'restore') {
        this.maxPixelRatio = MAX_PIXEL_RATIO
        this.setQuality('high')
      }
    }
    this.lastNow = now
    if (this.poseDirty) {
      this.poseDirty = false
      this.applyPose()
      this.updateFollow()
      this.renderer.shadowMap.needsUpdate = true
    }
    // 擊球光圈永遠面向鏡頭
    this.contactRing.quaternion.copy(this.camera.quaternion)
    // 球的光暈：遠看至少有固定大小，才找得到球
    // 飛近鏡頭時也有上限，才不會變成一大團白霧
    const viewSize = this.camera.position.distanceTo(this.ballGlow.position) * Math.tan(this.camera.fov * Math.PI / 360)
    this.ballGlow.scale.setScalar(MathUtils.clamp(0.24, viewSize * 0.06, viewSize * 0.16))
    this.placeGlows()
    this.updateSeats()
    this.updateCatcher()
    this.placeLabel()
    this.postFx.render()
    this.emit()
    if (this.playing)
      this.requestRender()
  }

  /** 載入資料與模型並建立場景。失敗（資料格式錯、模型載不到）會丟錯，呼叫端顯示失敗狀態 */
  static async create(container: HTMLElement, options: PlayerSceneOptions): Promise<PlayerSceneRuntime> {
    const loader = new GLTFLoader()
    const [bpeRaw, pitchRaw, playerGltf, stadiumGltf, fabricNormal] = await Promise.all([
      fetchJson(options.bpeUrl),
      fetchJson(options.pitchUrl),
      fetchModel(loader, options.assets.player),
      // 球場模型可能還沒做好：失敗不算錯，退回程式生成的簡易球場
      fetchModel(loader, options.assets.stadium).catch(() => null),
      // 布料法線貼圖同理：沒有就不貼，不影響其餘畫面
      new TextureLoader().loadAsync(options.assets.fabricNormal).catch(() => null),
    ])

    const parsed = parseBpeResult(bpeRaw)
    if (!parsed.ok)
      throw new Error(parsed.errorText ?? '打者資料無法解析')
    const bpe = toBpePose(parsed.result)
    if (!bpe)
      throw new Error('打者資料沒有 3D 揮棒動畫')
    bpe.flight = readHitFlight(bpeRaw)
    const pitch = parsePitchOutcome(pitchRaw as Parameters<typeof parsePitchOutcome>[0])
    if (pitch.frames.length === 0)
      throw new Error('投手資料沒有 3D 關節')

    const autoplay = options.autoplay ?? !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    try {
      const runtime = new PlayerSceneRuntime(container, playerGltf, stadiumGltf, fabricNormal, bpe, pitch, parsed.result.metrics, autoplay, options.batterHeightCm)
      // 主體先出畫面，細節在背景接著載
      void runtime.loadDetails(loader, options.assets)
      return runtime
    }
    catch (error) {
      // 建到一半失敗：瀏覽器同時能開的 3D 畫面有限，留著畫布會擠掉別的
      const canvas = container.querySelector('canvas')
      canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas?.remove()
      throw error
    }
  }

  private constructor(
    container: HTMLElement,
    playerGltf: GLTF,
    stadiumGltf: GLTF | null,
    fabricNormal: Texture | null,
    bpe: BpePose,
    pitch: ReturnType<typeof parsePitchOutcome>,
    metrics: readonly BpeMetricValue[],
    autoplay: boolean,
    batterHeightCm?: number,
  ) {
    this.metrics = metrics
    // 資料：原始（只補缺值）與平滑兩組，切換開關時直接換
    const batterRate = bpe.sampleRateHz ?? BATTER_FPS
    const pitchRate = estimateSampleRateHz(pitch.frames) ?? 250
    this.pitcherThrowsLeft = (pitch.throwingHand ?? '').toUpperCase().includes('LEFT')
    const pivotAnkle = this.pitcherThrowsLeft ? L_ANKLE : R_ANKLE
    const ankleHeight = restAnkleHeight(playerGltf.scene)
    const build = (enabled: boolean): Series => ({
      pitch: placePitcherFrames(
        toThreeSpace(smoothPoseFrames(pitch.frames, { sampleRateHz: pitchRate, cutoffHz: DEFAULT_CUTOFF_HZ, enabled })),
        pivotAnkle,
        pitch.releaseMs,
        ankleHeight,
      ),
      batter: toThreeSpace(smoothPoseFrames(bpe.body, { sampleRateHz: batterRate, cutoffHz: DEFAULT_CUTOFF_HZ, enabled })),
      bat: toThreeSpace(smoothPoseFrames(bpe.bat, { sampleRateHz: batterRate, cutoffHz: DEFAULT_CUTOFF_HZ, enabled })),
    })
    this.raw = build(false)
    this.smooth = build(true)
    const estimatedM = medianHeightM(this.smooth.batter)
    this.estimatedHeightCm = estimatedM * 100
    this.heightRangeCm = heightRangeCm(this.estimatedHeightCm)
    this.batterHeightCm = batterHeightCm == null ? this.estimatedHeightCm : MathUtils.clamp(batterHeightCm, ...this.heightRangeCm)
    this.strikeZoneCm = getStrikeZone(this.batterHeightCm)
    this.series = this.smooth
    this.lowerHand = pickLowerHand(
      this.raw.batter.map(f => f.points[ARM_JOINTS[0][2]] ?? null),
      this.raw.batter.map(f => f.points[ARM_JOINTS[1][2]] ?? null),
      this.raw.bat.map(f => f.points[0] ?? null),
    )
    this.ball = bpe.ball.map(p => (p ? toVec(p) : null))

    // 擊球那一格與球的位置：先算好，球路與時間軸都要用
    const batterStartMs = bpe.body[0]!.timestampMs
    const batterEndMs = bpe.body.at(-1)!.timestampMs
    const guessMs = bpe.contactMs ?? (batterStartMs + batterEndMs) / 2
    const guessFrame = floorIndex(this.series.batter, guessMs)
    this.measuredContact = bpe.contactPoint ? toVec(bpe.contactPoint) : null
    this.contactFrame = nearestContactFrame(this.raw.bat, this.measuredContact ? this.raw.bat.map(() => this.measuredContact) : this.ball, guessFrame)
    this.batLength = medianBatLength(this.raw.bat) ?? 0.84
    const contactMs = this.series.batter[this.contactFrame]!.timestampMs
    if (batterHeightCm != null) {
      const ratio = this.batterHeightCm / this.estimatedHeightCm
      const pivot = heightPivot(this.smooth.batter[this.contactFrame]!)
      const contact = this.contactPoint()
      for (const series of [this.raw, this.smooth]) {
        series.batter = scaleFrames(series.batter, ratio, pivot)
        series.bat = moveBatWithHands(series.bat, ratio, pivot, this.contactFrame, contact)
      }
    }
    const releaseMs = pitch.releaseMs ?? pitch.durationMs
    const atRelease: Array<Vector3 | null> = []
    samplePose(this.series.pitch, releaseMs, atRelease)
    const release = this.estimateBallInHand(atRelease, new Vector3()) ?? new Vector3(0, 1.8, MOUND_CENTER_Z + 1.8)
    const contact = this.contactPoint()
    this.incoming = fitIncomingBall(this.ball, Math.min(this.contactFrame, guessFrame), 1 / batterRate)
    this.pitchPath = this.incoming ? measuredPitch(release, contact, this.incoming.velocity) : simulatePitch(release, contact, this.pitcherThrowsLeft)
    this.pitchMetrics = [
      ...incomingMetrics(this.incoming, -STRIKE_ZONE_Y_M),
      ...pitcherMetrics(smoothPoseFrames(pitch.frames, { sampleRateHz: pitchRate, cutoffHz: DEFAULT_CUTOFF_HZ, enabled: true }), releaseMs, this.pitcherThrowsLeft),
    ]

    // 共用時間軸：投手出手 ↔ 打者擊球往前「球飛行的時間」；最早的資料起點移到 0
    // 未平移前：打者本地毫秒 = 共用毫秒；投手本地毫秒 = 共用毫秒 - (擊球 - 飛行 - 出手)
    const pitchShiftMs = contactMs - this.pitchPath.durationSec * 1000 - releaseMs
    const hangSec = bpe.flight ? bpe.flight.hangTimeS ?? Math.max(0.4, bpe.flight.distanceM / 25) : 0
    const startMs = Math.min(batterStartMs, pitchShiftMs)
    const endMs = Math.max(batterEndMs, pitchShiftMs + pitch.durationMs, contactMs + (hangSec + AFTER_LANDING_SEC) * 1000)
    this.batterOffsetMs = startMs
    this.pitchOffsetMs = pitchShiftMs - startMs
    this.batterFrameSec = 1 / batterRate
    this.durationSec = (endMs - startMs) / 1000
    this.releaseSec = this.contactSec - this.pitchPath.durationSec

    // 渲染器：sRGB 輸出、ACES 色調映射、PCF 軟陰影
    this.container = container
    this.renderer = new WebGLRenderer({ antialias: true })
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    // 第一張畫面就要有陰影貼圖，材質才對得上取樣方式
    this.renderer.shadowMap.needsUpdate = true
    container.appendChild(this.renderer.domElement)
    this.frameFade = new FrameFade(container, this.renderer.domElement)

    this.camera = new PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 1000)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.maxPixelRatio))
    this.postFx = createPostFx(this.renderer, this.scene, this.camera)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = false
    this.controls.zoomToCursor = true
    // 限制環繞範圍：不能鑽到地板下、不能拉到場外
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05
    this.controls.minDistance = CAMERA_LIMITS.minDistance
    this.controls.maxDistance = CAMERA_LIMITS.maxDistance
    this.controls.addEventListener('change', this.onControlsChange)
    this.controls.addEventListener('start', this.onControlsStart)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)

    this.fabricNormal = fabricNormal
    if (fabricNormal) {
      fabricNormal.wrapS = RepeatWrapping
      fabricNormal.wrapT = RepeatWrapping
      fabricNormal.repeat.set(FABRIC_REPEAT, FABRIC_REPEAT)
      fabricNormal.colorSpace = NoColorSpace // 法線資料不是顏色，不能做 sRGB 轉換
      fabricNormal.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    }

    const scene = this.scene
    // 日間：地平線淺藍、頭頂深藍，太陽那一側偏暖，飄幾片薄雲；夜間地平線留一點城市的光
    const dayOffset = new Vector3(...LIGHTING.day.sunOffset).normalize()
    this.daySky = createSkyDome(0xA8CDF2, 0x1657B8, { direction: dayOffset, hex: 0xFFE8C4, strength: 0.5 })
    addClouds(this.daySky.material as MeshBasicMaterial)
    this.nightSky = createSkyDome(0x27324F, 0x03050C, { direction: new Vector3(0, 0.15, -1).normalize(), hex: 0x4A4A6A, strength: 0.5 })
    scene.add(this.daySky, this.nightSky)
    scene.fog = new FogExp2(0xC9DDF0, 0.0045)

    this.envTexture = this.createEnvironment()
    scene.environment = this.envTexture
    scene.environmentIntensity = 0.3

    // 光：天空／地面半球光＋暖白太陽（從一壘側斜上方），太陽負責即時陰影
    this.hemi = new HemisphereLight(0xBFD9F5, 0x7A6A4A, 1.1)
    scene.add(this.hemi)
    const sun = new DirectionalLight(0xFFF0DA, 2.8)
    const [cx, cy, cz] = SHADOW.center
    sun.position.set(cx + SHADOW.sunOffset[0], cy + SHADOW.sunOffset[1], cz + SHADOW.sunOffset[2])
    sun.target.position.set(cx, cy, cz)
    sun.castShadow = true
    sun.shadow.mapSize.set(SHADOW.mapSize, SHADOW.mapSize)
    const cam = sun.shadow.camera
    cam.left = -SHADOW.halfSize
    cam.right = SHADOW.halfSize
    cam.top = SHADOW.halfSize
    cam.bottom = -SHADOW.halfSize
    cam.near = 1
    cam.far = 70
    sun.shadow.bias = SHADOW.bias
    sun.shadow.normalBias = SHADOW.normalBias
    scene.add(sun, sun.target)
    this.sun = sun
    // 補光兩盞（不產生陰影）：夜間代表其他幾座燈塔，日間代表天空的反光，讓背光面不會死黑
    for (const [x, y, z] of [[-30, 9, -34], [4, 9, 40]] as const) {
      const fill = new DirectionalLight(0xFFFFFF, 0.6)
      fill.position.set(x, y, z)
      scene.add(fill)
      this.fills.push(fill)
    }

    if (stadiumGltf) {
      scene.add(stadiumGltf.scene)
      // 只有 Field 接收陰影；看台不投影也不接收
      stadiumGltf.scene.getObjectByName('Field')?.traverse((node) => {
        node.receiveShadow = true
      })
      this.stadium = 'glb'
      const maxAnisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy())
      const unlitStands = new Map<Material, MeshBasicMaterial>()
      const graded = new Set<Material>()
      const detailed = new Set<Material>()
      const clamped = new Set<Material>()
      stadiumGltf.scene.traverse((node) => {
        const mesh = node as Mesh
        const material = mesh.material
        if (!material)
          return
        const list = Array.isArray(material) ? material : [material]
        if (list.some(m => DIM_TOP.has(m.name)))
          dimTopFaces(mesh.geometry)
        list.forEach((m, index) => {
          if (NIGHT_EMISSIVE[m.name] != null && !this.lampMaterials.includes(m as MeshStandardMaterial))
            this.lampMaterials.push(m as MeshStandardMaterial)
          if (MATTE.has(m.name)) {
            const standard = m as MeshStandardMaterial
            standard.roughness = 1
            standard.metalness = 0
            standard.envMapIntensity = 0
          }
          const grade = FIELD_GRADE[m.name]
          if (grade && !graded.has(m)) {
            graded.add(m)
            const standard = m as MeshStandardMaterial
            standard.color.multiply(new Color(...grade))
            applyLightPool(standard, LIGHT_POOL, this.poolStrength)
          }
          const surface = FIELD_SURFACE[m.name]
          if (surface && !detailed.has(m)) {
            detailed.add(m)
            applySurface(m, surface)
          }
          if (UNLIT_STANDS.has(m.name)) {
            // 明暗只靠預先算好的頂點陰影，不因每一面的角度不同而一亮一暗
            let unlit = unlitStands.get(m)
            if (!unlit) {
              const { map, color } = m as MeshStandardMaterial
              const isSeat = SEAT_MATERIALS.has(m.name)
              if (map)
                map.anisotropy = maxAnisotropy
              unlit = new MeshBasicMaterial({ map, vertexColors: true, name: m.name, side: m.side })
              if (surface)
                applySurface(unlit, surface)
              clampVertexColors(unlit)
              unlitStands.set(m, unlit)
              this.standTints.push({ material: unlit, base: isSeat ? new Color(0xFFFFFF) : color.clone(), day: STAND_TINT[m.name]!.day, night: STAND_TINT[m.name]!.night })
              m.dispose()
            }
            if (Array.isArray(material))
              material[index] = unlit
            else
              mesh.material = unlit
          }
          else if (!clamped.has(m)) {
            clamped.add(m)
            if (m.name === 'M_Building')
              this.windowNight = applyWindows(m)
            clampVertexColors(m)
          }
          if (!UNLIT_STANDS.has(m.name) && STAND_TINT[m.name] && !this.standTints.some(t => t.material === m)) {
            const standard = m as MeshStandardMaterial
            this.standTints.push({ material: standard, base: standard.color.clone(), day: STAND_TINT[m.name]!.day, night: STAND_TINT[m.name]!.night })
          }
        })
      })
    }
    else {
      const field = createFallbackField()
      field.traverse((node) => {
        node.receiveShadow = true
      })
      scene.add(field)
      this.stadium = 'fallback'
    }

    // 原始模型不直接使用（兩位都從它複製），改色與骨長校正才不會互相污染
    this.playerSource = playerGltf.scene
    this.pitcher = this.createPlayer(PITCHER_COLORS, this.raw.pitch, 'pitcher')
    this.batter = this.createPlayer(BATTER_COLORS, this.raw.batter, 'batter')
    this.createExtras()
    // 球路改從模型的手出發，球離手時才不會跳一下；飛行時間不變，時間軸不受影響
    this.buildMotions(bpe.flight, startMs, endMs)
    this.applyPlayer(this.pitcher, this.series.pitch, releaseMs, true)
    const inHand = this.ballInHand(new Vector3())
    if (inHand) {
      this.releaseTurn.copy(this.ballTurn)
      const { durationSec } = this.pitchPath
      this.pitchPath = this.incoming
        ? measuredPitch(inHand, contact, this.incoming.velocity, durationSec)
        : simulatePitch(inHand, contact, this.pitcherThrowsLeft, inHand.distanceTo(contact) / durationSec)
    }
    this.createCatcher()

    // 球棒
    const wood = new MeshStandardMaterial({ color: 0xC9A16B, roughness: 0.36 })
    applySurface(wood, 'wood')
    this.batMesh = new Mesh(new LatheGeometry(BAT_PROFILE.map(([t, r]) => new Vector2(r, t)), 32), wood)
    this.batMesh.castShadow = true
    this.batMesh.frustumCulled = false
    this.batMesh.visible = false
    scene.add(this.batMesh)

    // 好球帶九宮格：立在本壘板前緣，寬 17 吋，高度取打者站姿的膝蓋到「肩與髖的中點」
    // 上下緣用專案既有的 getStrikeZone（身高 × 固定比例）
    const zone = this.strikeZoneCm
    const zoneBottom = zone.bottom / 100
    const zoneHeight = (zone.top - zone.bottom) / 100
    // 用有粗細的長條而不是線：線在多數瀏覽器只有 1 像素寬。白條後面墊一層深色，白天、紅土前都看得清楚
    const bars = (thickness: number, color: number, opacity: number) => {
      const material = new MeshBasicMaterial({ color, transparent: true, opacity, side: DoubleSide, depthWrite: false, toneMapped: false })
      const parts: BufferGeometry[] = []
      for (let i = 0; i <= 3; i++) {
        const width = i % 3 === 0 ? thickness : thickness * 0.55
        parts.push(
          new BoxGeometry(width, zoneHeight + thickness, 0.004).translate(-STRIKE_ZONE_WIDTH_M / 2 + (STRIKE_ZONE_WIDTH_M * i) / 3, zoneHeight / 2, 0),
          new BoxGeometry(STRIKE_ZONE_WIDTH_M + thickness, width, 0.004).translate(0, (zoneHeight * i) / 3, 0),
        )
      }
      this.strikeZone.add(new Mesh(mergeGeometries(parts), material))
      parts.forEach(part => part.dispose())
    }
    const fill = new Mesh(
      new PlaneGeometry(STRIKE_ZONE_WIDTH_M, zoneHeight),
      new MeshBasicMaterial({ color: 0x0B2A6B, transparent: true, opacity: 0.38, side: DoubleSide, depthWrite: false }),
    )
    fill.position.y = zoneHeight / 2
    this.strikeZone.add(fill)
    bars(0.026, 0x0A1B45, 0.55)
    bars(0.016, 0xFFFFFF, 1)
    this.strikeZone.children.forEach((part, order) => (part.renderOrder = 1 + order * 0.01))
    this.strikeZone.position.set(0, zoneBottom, -STRIKE_ZONE_Y_M)
    this.strikeZone.visible = false
    scene.add(this.strikeZone)
    this.zoneCenter.set(0, zoneBottom + zoneHeight / 2, -STRIKE_ZONE_Y_M)
    // 九宮格只在球投過來的那段時間出現：投手出手前一點，到擊球後半秒
    this.zoneStartSec = this.releaseSec - 0.15
    this.zoneEndSec = this.contactSec + 0.5

    // 球路軌跡：彗尾跟著球跑，後面留一條淡線看得出整條球路
    this.ballTrail = createBallTrail(this.pitchPath, PITCH_TRAIL)
    scene.add(this.ballTrail)
    this.createHitFlight(bpe.flight, hangSec)
    this.createZoneMark()
    // 擊球光圈：擊球那一刻在球的位置出現，往外擴散後消失
    this.contactRing = new Mesh(
      new RingGeometry(0.93, 1, 64),
      new MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, side: DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }),
    )
    this.contactRing.position.copy(contact)
    this.contactRing.renderOrder = 3
    this.contactRing.visible = false
    scene.add(this.contactRing)

    // 燈塔光暈：貼在球場六座燈塔的燈箱位置（與 build_stadium.py 的角度、半徑相同）
    this.glowTexture = createGlowTexture()
    for (const [angle, radius] of [[6, 90], [62, 153], [118, 153], [174, 90], [250, 78], [290, 78]] as const) {
      const outfield = angle > 45 && angle < 135
      const rad = (angle * Math.PI) / 180
      const glow = new Sprite(new SpriteMaterial({ map: this.glowTexture, blending: AdditiveBlending, depthWrite: false, fog: false, transparent: true }))
      const anchor = new Vector3(radius * Math.cos(rad) * 0.985, outfield ? 37 : 55, -radius * Math.sin(rad) * 0.985)
      this.glows.push({ sprite: glow, anchor, pull: outfield ? GLOW_PULL_M : 0 })
      scene.add(glow)
    }
    const lineMaterial = new MeshBasicMaterial({ color: 0xE8E8E8, transparent: true })
    for (const side of [1, -1]) {
      const line = new Mesh(new BoxGeometry(1, 0.01, FOUL_LINE_M), lineMaterial)
      const middle = FOUL_LINE_M / 2 / Math.SQRT2
      line.position.set(side * (1.13 + middle), 0.06, -1.13 - middle)
      line.rotation.y = -side * Math.PI / 4
      line.visible = false
      this.mapLines.push(line)
      scene.add(line)
    }
    // 球的光暈與擊球閃光
    const halo = () => new Sprite(new SpriteMaterial({ map: this.glowTexture, blending: AdditiveBlending, depthWrite: false, fog: false, transparent: true }))
    this.ballGlow = halo()
    this.contactFlash = halo()
    this.contactFlash.position.copy(contact)
    this.contactFlash.material.depthTest = false
    scene.add(this.ballGlow, this.contactFlash)
    this.applyLighting()

    // 球：先用白色圓球，縫線模型載好再換上
    const plainBall = new Mesh(new SphereGeometry(BALL_RADIUS_M, 20, 14), new MeshStandardMaterial({ color: 0xFAFAF5, roughness: 0.6 }))
    plainBall.castShadow = true
    plainBall.frustumCulled = false
    this.ballMesh.add(plainBall)
    this.ballMesh.visible = false
    scene.add(this.ballMesh)

    this.swingTrail = this.buildSwingTrail()
    scene.add(this.swingTrail)
    this.resize()
    this.setView('catcher')
    // capture：要排在 OrbitControls 自己的處理之前
    container.addEventListener('wheel', this.onWheel, { capture: true, passive: true })
    for (const type of POINTER_EVENTS)
      container.addEventListener(type, this.onPointer, { capture: true })
    document.addEventListener('visibilitychange', this.onVisibility)
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored)
    this.applyPose()
    this.playing = autoplay
    this.ready = true
    this.requestRender()
  }

  /**
   * 場上的守備員：沒有這些人的姿勢資料，全部借用投手第一幀的站姿當靜態擺設。
   * 姿勢都一樣而且不會動，所以把一個人烘成單一網格，再用同款批次繪製擺到各個位置並轉向本壘。
   */
  private createExtras(): void {
    const rig = this.createPlayer(EXTRA_COLORS, this.raw.pitch, 'pitcher', false)
    this.applyPlayer(rig, this.series.pitch, 0, true)
    const l = rig.points[L_HIP]
    const r = rig.points[R_HIP]
    if (l && r) {
      const origin = new Vector3((l.x + r.x) / 2, 0, (l.z + r.z) / 2)
      origin.y = moundHeightAt(origin.x, origin.z)
      const body = bakeStatic(rig.container, origin, name => !EXTRA_SKIP.has(name) && !MITT_MATERIALS.has(name))
      const mitt = bakeStatic(rig.container, origin, name => MITT_MATERIALS.has(name))
      const material = new MeshStandardMaterial({ vertexColors: true, roughness: FABRIC_ROUGHNESS, side: DoubleSide })
      const place = (geometry: BufferGeometry) => {
        const mesh = new InstancedMesh(geometry, material, EXTRA_SPOTS.length)
        mesh.frustumCulled = false
        this.fielders.push(mesh)
        this.scene.add(mesh)
      }
      place(body)
      place(mitt)
      this.turnFielders(0)
      // 這些位置在即時陰影的範圍外，腳下固定放邊緣淡出的假陰影；方向與長度在 applyLighting 依主光決定
      this.blobTexture = createBlobTexture()
      this.extraShadows = new InstancedMesh(
        new CircleGeometry(SHADOW_RADIUS_M, 32),
        new MeshBasicMaterial({ color: 0x000000, map: this.blobTexture, transparent: true, depthWrite: false }),
        EXTRA_SPOTS.length,
      )
      this.extraShadows.renderOrder = 1
      this.scene.add(this.extraShadows)
    }
    this.discardPlayer(rig)
  }

  /** 沒有也能看的細節：縫線棒球、立體椅子。載不到就維持白球與貼圖座位 */
  private async loadDetails(loader: GLTFLoader, assets: PlayerSceneAssets): Promise<void> {
    await Promise.all([
      loader.loadAsync(assets.ball).then((gltf) => {
        if (this.disposed)
          disposeObject3D(gltf.scene)
        else
          this.useBallModel(gltf.scene)
      }).catch(() => {}),
      this.stadium === 'glb' && fetchAsset(assets.seats).then((buffer) => {
        if (!this.disposed)
          this.createSeats(buffer)
      }).catch(() => {}),
    ])
  }

  private useBallModel(model: Object3D): void {
    // 模型的尺寸單位不一定是公尺：量外框後縮放到球的半徑
    const box = new Box3().setFromObject(model)
    const size = box.getSize(new Vector3())
    model.position.sub(box.getCenter(new Vector3()))
    model.traverse((node) => {
      node.castShadow = true
      node.frustumCulled = false
    })
    for (const plain of [...this.ballMesh.children]) {
      disposeObject3D(plain)
      plain.removeFromParent()
    }
    this.ballMesh.add(model)
    this.ballScale = (BALL_RADIUS_M * 2) / Math.max(size.x, size.y, size.z, 1e-6)
    this.poseDirty = true
    this.requestRender()
  }

  /** 近處看台放立體椅子，每一小段一個同款批次繪製，看不到的段落顯示卡會整段跳過 */
  private createSeats(buffer: ArrayBuffer): void {
    const geometry = createSeatGeometry()
    const material = new MeshBasicMaterial({ color: SEAT_COLOR.clone(), vertexColors: true, side: DoubleSide })
    this.standTints.push({ material, base: SEAT_COLOR.clone(), ...STAND_TINT.M_Seat! })
    for (const seats of parseSeats(buffer)) {
      const mesh = new InstancedMesh(geometry, material, seats.length)
      seats.forEach((seat, i) => mesh.setMatrixAt(i, seat))
      mesh.computeBoundingSphere()
      this.seats.push(mesh)
      this.scene.add(mesh)
    }
    this.applyLighting()
    this.requestRender()
  }

  /** 遠處的椅子比一個像素還小，立體的反而會閃，改看貼圖 */
  private updateSeats(): void {
    for (const mesh of this.seats) {
      const { center, radius } = mesh.boundingSphere!
      mesh.visible = this.camera.position.distanceTo(center) - radius < SEAT_NEAR_M
    }
  }

  /** 守備員先看本壘，球打出去後轉向落點 */
  private turnFielders(sinceContact: number): void {
    const landing = this.flightPath?.at(this.flightPath.durationSec, new Vector3()) ?? null
    const matrix = new Matrix4()
    for (const mesh of this.fielders) {
      EXTRA_SPOTS.forEach(({ x, y }, i) => mesh.setMatrixAt(i, matrix.makeRotationY(fielderAngle({ x, z: -y }, landing, sinceContact, i)).setPosition(x, 0, -y)))
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  /** 烘成靜態網格之後，原本的骨架模型就用不到了 */
  private discardPlayer(rig: PlayerRig): void {
    for (const mesh of rig.skinned)
      mesh.skeleton.dispose()
    disposeMaterials(rig.container)
    disposeObject3D(rig.shadow)
    rig.container.removeFromParent()
    rig.shadow.removeFromParent()
  }

  /** 捕手：沒有資料，蹲姿由 crouchPose.ts、手套的移動由 catcherMitt.ts 算出 */
  private createCatcher(): void {
    const body = measureBody(this.raw.pitch[0]!.points)
    if (!body)
      return
    const rig = this.createPlayer(CATCHER_COLORS, this.raw.pitch, 'catcher')
    const spec = catcherSpec(CATCHER_HIP)
    const ready = crouchPoints(body, spec)
    rig.shadow.position.set(CATCHER_HIP.x, 0.02, CATCHER_HIP.z)
    this.catcher = {
      rig,
      body,
      spec,
      hidden: false,
      mitt: planMitt(this.pitchPath, this.releaseSec, spec.mitt, MITT_FINGERS.clone().multiplyScalar(MITT_POCKET_M)),
      feet: buildFootTrack([{ timestampMs: 0, points: ready }], flatGround),
      rest: restingHand(ready),
      aimMitt: this.handAimer(rig.container, 'l'),
      aimHand: this.handAimer(rig.container, 'r'),
      wrist: null,
    }
  }

  private applyCatcher(): void {
    const catcher = this.catcher
    if (!catcher)
      return
    const wrist = mittWrist(catcher.mitt, this.timeSec)
    if (catcher.wrist?.equals(wrist))
      return
    catcher.wrist = wrist
    // 手套往旁邊伸時，上身跟著微微傾過去
    const sway = (wrist.x - catcher.mitt.ready.x) * CATCHER_SWAY
    const points = crouchPoints(catcher.body, { ...catcher.spec, mitt: wrist, sway })
    const { rig } = catcher
    rig.retargeter.apply(points, rig.container)
    rig.legs.apply(points, catcher.feet, 0, flatGround)
    rig.fist.apply(CATCHER_HAND_CURL, 0)
    // 手套：掌心朝投手、指尖朝上
    catcher.aimMitt?.(MITT_FINGERS, new Vector3(0, 0, -1))
    catcher.aimHand?.(catcher.rest.along, catcher.rest.palm)
  }

  /** 回傳「把手轉到指定的手指、掌心朝向」的函式。要在擺姿勢之前呼叫（記下原始方向） */
  private handAimer(container: Object3D, side: 'l' | 'r'): HandAimer | null {
    const hand = container.getObjectByName(side === 'l' ? DEFAULT_BONE_MAP.LeftHand : DEFAULT_BONE_MAP.RightHand)
    const finger = container.getObjectByName(`middle_01_${side}`)
    if (!hand?.parent || !finger)
      return null
    container.updateMatrixWorld(true)
    const fingers = finger.getWorldPosition(new Vector3()).sub(hand.getWorldPosition(new Vector3())).normalize()
    const basis = (x: Vector3, toward: Vector3) => {
      const flat = toward.clone().addScaledVector(x, -toward.dot(x)).normalize()
      return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, flat, x.clone().cross(flat)))
    }
    // T 字站姿掌心朝下
    const rest = basis(fingers, new Vector3(0, -1, 0)).invert().multiply(hand.getWorldQuaternion(new Quaternion()))
    return (along, palm) => {
      container.updateMatrixWorld(true)
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(basis(along, palm).multiply(rest)))
    }
  }

  /** 捕手和好球帶疊在一起時整個隱藏（影子也一起），鏡頭移開就恢復 */
  private updateCatcher(): void {
    if (!this.catcher)
      return
    const radius = this.catcher.hidden ? CATCHER_OVERLAP_M.show : CATCHER_OVERLAP_M.hide
    const hidden = overlapsZone(this.camera.position, this.zoneCenter, CATCHER_CENTER, radius)
    if (this.catcher.hidden === hidden)
      return
    this.catcher.hidden = hidden
    this.catcher.rig.container.visible = !hidden
    this.showBlobShadows()
    this.renderer.shadowMap.needsUpdate = true
  }

  /**
   * 進壘位置（推估）：球沒被打到的話會穿過九宮格的哪裡。球在本壘板前就被打到，
   * 直接標擊球點的話，會因為透視看成別格；所以順著量到的來球延伸到九宮格平面，畫在同一個平面上。
   * 沒量到來球時才用模擬球路延伸。
   */
  private createZoneMark(): void {
    const path = this.incoming ?? this.pitchPath
    const cross = path.crossZ(this.strikeZone.position.z)
    const material = (color: number, opacity = 1) => new MeshBasicMaterial({ color, opacity, transparent: true, side: DoubleSide, depthWrite: false, toneMapped: false })
    const dot = new Mesh(new CircleGeometry(REAL_BALL_RADIUS_M, 32), material(0xE5383B))
    const edge = new Mesh(new RingGeometry(REAL_BALL_RADIUS_M, REAL_BALL_RADIUS_M + 0.008, 32), material(0xFFFFFF))
    dot.position.copy(cross)
    edge.position.copy(cross)
    // 擊球點到進壘位置的延伸點線：看得出圓點是同一條球路
    const from = this.contactPoint().z
    const beads: BufferGeometry[] = []
    for (let i = 1; i <= 7; i++) {
      const at = path.crossZ(from + (cross.z - from) * i / 8)
      beads.push(new SphereGeometry(0.009, 8, 6).translate(at.x, at.y, at.z))
    }
    const extension = new Mesh(mergeGeometries(beads), material(PITCH_TRAIL.hot, 0.8))
    beads.forEach(bead => bead.dispose())
    this.zoneMark = new Group()
    this.zoneMark.add(extension, dot, edge)
    // 排在飛行方向的虛線之後畫，低球落在虛線上時才不會被蓋住
    for (const mesh of this.zoneMark.children)
      mesh.renderOrder = 4
    this.zoneMark.visible = false
    this.scene.add(this.zoneMark)
  }

  /**
   * 擊球後的預測飛行：從擊球點到預測落點的拋物線、落點圓圈、本壘到落點的地面線、距離標籤。
   * 落點、距離、滯空時間都是 BPE 資料的值；拋物線的高度是由滯空時間反推的示意，不是量到的軌跡。
   */
  private createHitFlight(flight: BpePose['flight'], hangSec: number): void {
    if (!flight)
      return
    const end = new Vector3(flight.landingM.x, 0, -flight.landingM.y)
    const landing = end.clone().setY(BALL_RADIUS_M)
    const path = accelerationPath(this.contactPoint(), landing, hangSec, new Vector3(0, -9.81, 0))
    this.flightPath = path
    const group = new Group()
    const material = new MeshBasicMaterial({ color: FLIGHT_COLOR, transparent: true, opacity: 0.95, depthWrite: false })
    this.flightArc = createBallTrail(path, FLIGHT_TRAIL)
    // 落點：外圈加實心圓，平貼地面
    const ring = new Mesh(new RingGeometry(0.34, 0.44, 40), material)
    const dot = new Mesh(new CircleGeometry(0.16, 24), material)
    // 落地漣漪：球落地時往外擴散一次
    const ripple = new Mesh(new RingGeometry(0.9, 1, 64), new MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, depthWrite: false }))
    this.landingRipple = ripple
    this.landingMarks = [ring, dot]
    this.mapOverlay = [material]
    this.landing = end
    for (const mark of [ring, dot, ripple]) {
      mark.rotation.x = -Math.PI / 2
      mark.position.set(end.x, 0.06, end.z)
    }
    // 本壘到落點的地面虛線：俯視時一眼看出方向與距離。金色、斷開，才不會被看成球場的白線
    const length = Math.hypot(end.x, end.z)
    const { width, dash, gap } = GROUND_LINE
    const dashes: PlaneGeometry[] = []
    for (let from = gap; from + dash < length - gap; from += dash + gap)
      dashes.push(new PlaneGeometry(width, dash).translate(0, from + dash / 2, 0))
    const line = new Mesh(mergeGeometries(dashes), new MeshBasicMaterial({ color: FLIGHT_COLOR, transparent: true, opacity: 0.7, depthWrite: false }))
    this.mapOverlay.push(line.material)
    line.rotation.set(-Math.PI / 2, 0, Math.atan2(-end.x, -end.z))
    line.position.y = 0.055
    // 距離標籤：永遠面向鏡頭
    this.flightLabelTexture = createLabelTexture(`${flight.distanceM.toFixed(1)} m`)
    // 不隨距離縮小：俯視時鏡頭很高，標籤照樣看得清楚
    const label = new Sprite(new SpriteMaterial({ map: this.flightLabelTexture, depthTest: false, transparent: true, sizeAttenuation: false }))
    this.flightLabel = label
    label.position.set(end.x, 0.9, end.z)
    // 標籤放在落點上方，不蓋住落點
    label.center.set(0.5, -0.45)
    label.frustumCulled = false
    for (const mesh of [this.flightArc, ring, dot, ripple, line, label])
      mesh.renderOrder = 3
    group.add(this.flightArc, ring, dot, ripple, line, label)
    group.visible = false
    this.flightGroup = group
    this.scene.add(group)
  }

  private createPlayer(colors: TeamColors, calibrationFrames: PoseFrameVec[], role: Role, merge = true): PlayerRig {
    const isBatter = role === 'batter'
    const root = cloneSkinned(this.playerSource)
    styleMeshes(root, colors, this.fabricNormal, isBatter)
    // 裝備：每種角色只留自己的零件（節點不存在就略過，相容舊版模型）
    const parts: readonly string[] = role === 'pitcher'
      ? [...ROLE_PARTS.pitcher, this.pitcherThrowsLeft ? 'MittR' : 'MittL']
      : ROLE_PARTS[role]
    for (const name of OPTIONAL_PARTS) {
      const part = root.getObjectByName(name)
      if (part)
        part.visible = parts.includes(name)
    }
    // 戴手套的手：手指縮進掌心，才不會從皮面穿出來（手套只跟著手掌骨動，不受影響）
    for (const side of ['L', 'R'] as const) {
      if (!parts.includes(`Mitt${side}`))
        continue
      for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky'])
        root.getObjectByName(`${finger}_01_${side.toLowerCase()}`)?.scale.setScalar(0.01)
    }
    if (merge)
      mergePlainParts(root, !isBatter)
    const container = new Group()
    container.add(root)
    this.scene.add(container)

    // 腳踝離鞋底的高度要在校正骨長之前量：腿骨改短後整隻腳會懸空，量到的就不是鞋底高度
    const ankleHeight = restAnkleHeight(root)
    // 先校正骨長再建 retargeter：retargeter 建構時會記下 rest 姿態與腿長
    calibrateSkeleton(root, calibrationFrames)
    const retargeter = new PoseRetargeter(root)
    // 投手戴手套那隻手的手指伸在手套裡，不握拳
    const fist = new FistPose(root, { batter: ['l', 'r'], pitcher: [this.pitcherThrowsLeft ? 'l' : 'r'], catcher: ['r'] }[role] as Array<'l' | 'r'>)
    if (role === 'pitcher')
      fist.fitBall(this.pitcherThrowsLeft ? 'l' : 'r', REAL_BALL_RADIUS_M)
    const dataLegLength = medianLegLengthM(calibrationFrames)
    if (dataLegLength != null && retargeter.legLength > 0)
      container.scale.setScalar(dataLegLength / retargeter.legLength)

    const legs = new LegPoser(root)
    legs.setAnkleHeight(ankleHeight * container.scale.y)
    const feet = buildFootTrack(calibrationFrames, isBatter ? flatGround : moundHeightAt)

    const skinned: SkinnedMesh[] = []
    root.traverse((node) => {
      if ((node as SkinnedMesh).isSkinnedMesh)
        skinned.push(node as SkinnedMesh)
    })

    // 假陰影：腳下半透明深色圓，只跟骨盆的 x、z
    const shadow = new Mesh(
      new CircleGeometry(SHADOW_RADIUS_M, 32),
      new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.02
    shadow.renderOrder = 1
    shadow.visible = this.quality === 'low'
    this.scene.add(shadow)

    const grips = (['l', 'r'] as const).map(side => fist.grips[side] ? new GripPoser(root, side, fist.grips[side]) : null)

    return { container, retargeter, shadow, skinned, points: [], fist, legs, feet, grips }
  }

  private get motion(): Motion {
    return this.smoothing ? this.motions.smooth : this.motions.raw
  }

  /** 在量測資料前後接上模擬的等球與收尾動作，並讓腳步資料涵蓋整段 */
  private buildMotions(flight: BpePose['flight'], startMs: number, endMs: number): void {
    const lookAt = flight ? new Vector3(flight.landingM.x, 0, -flight.landingM.y) : new Vector3(0, 0, MOUND_CENTER_Z)
    const pitcherHeights = this.pitcher.feet.plantedHeight
    const batterHeights = this.batter.feet.plantedHeight
    const build = (series: Series): Motion => {
      const withBat = series.batter.map((f, i) => ({ timestampMs: f.timestampMs, points: [...f.points, ...(series.bat[i]?.points ?? [null, null])] }))
      return {
        pitch: appendFinish(series.pitch, endMs - startMs - this.pitchOffsetMs, last =>
          pitcherFinish(last, this.pitcherThrowsLeft, (x, z, side) => moundHeightAt(x, z) + pitcherHeights[side], lookAt)),
        batter: appendFinish(prependStance(withBat, startMs), endMs, last =>
          batterFinish(last, this.lowerHand === 'left' ? 0 : 1, lookAt)),
      }
    }
    this.motions = { raw: build(this.raw), smooth: build(this.smooth) }
    // 踩地高度沿用量測資料的估計，只更新腳尖方向的時間範圍
    this.pitcher.feet = { ...buildFootTrack(this.motions.smooth.pitch, moundHeightAt), plantedHeight: pitcherHeights }
    this.batter.feet = { ...buildFootTrack(this.motions.smooth.batter, flatGround), plantedHeight: batterHeights }
  }

  private applyPlayer(rig: PlayerRig, frames: PoseFrameVec[], localMs: number, onMound = false): void {
    samplePose(frames, localMs, rig.points)
    rig.retargeter.apply(rig.points, rig.container)
    rig.legs.apply(rig.points, rig.feet, localMs, onMound ? moundHeightAt : flatGround)
    rig.fist.apply()
    const l = rig.points[L_HIP]
    const r = rig.points[R_HIP]
    if (l && r) {
      const x = (l.x + r.x) / 2
      const z = (l.z + r.z) / 2
      rig.shadow.position.set(x, 0.02 + (onMound ? moundHeightAt(x, z) : 0), z)
    }
  }

  /** 握棒：手掌包住球棒（見 gripPose.ts）；手臂不夠長時改移動球棒，球棒才會留在手裡 */
  private applyGrip(knob: Vector3, head: Vector3, guides?: readonly GripGuide[], onHand?: (index: number, axis: Vector3, weight: number) => void): void {
    const axis = this.gripAxis.copy(head).sub(knob)
    if (axis.length() < 1e-3)
      return
    axis.normalize()
    const lower = this.lowerHand === 'left' ? 0 : 1
    for (const i of [lower, 1 - lower]) {
      const wrist = this.batter.points[ARM_JOINTS[i]![2]]
      if (!wrist)
        continue
      const target = this.gripTarget.copy(knob).addScaledVector(axis, i === lower ? GRIP_OFFSET_LOWER_M : GRIP_OFFSET_UPPER_M)
      // 球棒量測在收棒時會偏離手腕，上手另外看「兩手腕是否還靠在一起」，分開了才放手
      const other = this.batter.points[ARM_JOINTS[lower]![2]]
      const apart = i !== lower && other ? wrist.distanceTo(other) : Infinity
      const weight = gripWeight(Math.min(wrist.distanceTo(target), apart))
      const miss = this.batter.grips[i]?.apply(target, axis, weight, guides?.[i])
      onHand?.(i, axis, weight)
      // 收棒時上手會離開球棒（資料如此）：手指跟著鬆開，不要空握著拳頭
      const curl = RELEASED_HAND_CURL + (1 - RELEASED_HAND_CURL) * weight
      this.batter.fist.apply(curl, curl, i === 0 ? 'l' : 'r')
      if (miss && i === lower) {
        knob.addScaledVector(miss, weight)
        head.addScaledVector(miss, weight)
      }
    }
  }

  /** 整段揮棒的手指與手肘方向：先照逐幀的算法走一遍，再平滑（見 gripRoll.ts） */
  private gripGuides(): GripGuide[][] {
    const motion = this.motion
    if (motion.gripGuides)
      return motion.gripGuides
    const fingers: RollSample[][] = [[], []]
    const elbows: RollSample[][] = [[], []]
    const count = Math.ceil(this.durationSec * 1000 / GUIDE_STEP_MS) + 1
    const batAxis = new Vector3(0, 1, 0)
    for (let s = 0; s < count; s++) {
      this.applyPlayer(this.batter, motion.batter, s * GUIDE_STEP_MS + this.batterOffsetMs)
      const knob = this.batter.points[KNOB]
      const head = this.batter.points[BAT_HEAD]
      const weights = [0, 0]
      if (knob && head) {
        this.applyGrip(knob, head, undefined, (i, axis, weight) => {
          batAxis.copy(axis)
          weights[i] = weight
        })
      }
      this.batter.grips.forEach((grip, i) => {
        const weight = weights[i]!
        fingers[i]!.push({ axis: batAxis.clone(), toward: grip?.foreArmDir.clone() ?? new Vector3(), weight })
        elbows[i]!.push({ axis: grip?.reachDir.clone() ?? batAxis.clone(), toward: grip?.elbowDir.clone() ?? new Vector3(), weight })
      })
    }
    const sigma = GUIDE_SMOOTH_MS / GUIDE_STEP_MS
    motion.gripGuides = [0, 1].map((i) => {
      const elbow = smoothRoll(elbows[i]!, sigma)
      return smoothRoll(fingers[i]!, sigma).map((dir, s) => ({ fingers: dir, elbow: elbow[s]! }))
    })
    return motion.gripGuides
  }

  /** 把目前時間的姿勢套到球員、球棒與球 */
  private applyPose(): void {
    this.applyPlayer(this.pitcher, this.motion.pitch, this.timeSec * 1000 - this.pitchOffsetMs, true)
    // 投球手：出手前手指扣著球，出手後放鬆
    const released = Math.min(Math.max((this.timeSec - this.releaseSec) / 0.08, 0), 1)
    this.pitcher.fist.holdBall(this.pitcherThrowsLeft ? 'l' : 'r', released, RELEASED_HAND_CURL)
    this.applyBatter()
    this.applyCatcher()

    const zoneOn = this.timeSec >= this.zoneStartSec && this.timeSec <= this.zoneEndSec
    this.strikeZone.visible = zoneOn
    // 球路軌跡畫到球目前的位置；擊球點標記在擊球之後才出現
    updateBallTrail(this.ballTrail, this.timeSec - this.releaseSec, zoneOn ? Math.min((this.zoneEndSec - this.timeSec) / TRAIL_FADE_SEC, 1) : 0)
    const sinceContact = this.timeSec - this.contactSec
    const hit = sinceContact >= -1e-3
    this.zoneMark.visible = zoneOn && hit
    const ringProgress = Math.max(sinceContact, 0) / CONTACT_RING_SEC
    this.contactRing.visible = hit && ringProgress <= 1
    this.contactRing.scale.setScalar(0.1 + 0.32 * ringProgress)
    this.contactRing.material.opacity = 1 - ringProgress
    const flash = sinceContact / FLASH_SEC
    this.contactFlash.visible = hit && flash < 1
    this.contactFlash.material.opacity = 1 - flash
    this.contactFlash.scale.setScalar(0.35 + 0.5 * Math.sqrt(Math.max(flash, 0)))
    // 揮棒軌跡：隨球棒畫出來，擊球後停留一下再消失
    const swept = sinceContact + SWING_TRAIL.before
    this.swingTrail.visible = this.swingTrailOn && swept > 0 && sinceContact < SWING_TRAIL.hold
    revealSwingTrail(this.swingTrail, swept / this.batterFrameSec)
    // 預測飛行：擊球後才出現，拋物線隨球畫出去，之後留在場上
    if (this.flightGroup && this.flightArc && this.flightPath) {
      this.flightGroup.visible = hit
      updateBallTrail(this.flightArc, sinceContact)
      const ripple = (sinceContact - this.flightPath.durationSec) / RIPPLE_SEC
      if (this.landingRipple) {
        this.landingRipple.visible = ripple > 0 && ripple < 1
        this.landingRipple.scale.setScalar(this.markScale * (0.4 + 2.2 * Math.sqrt(Math.max(ripple, 0))))
        this.landingRipple.material.opacity = 1 - ripple
      }
    }
    this.placeBall(sinceContact)
    this.turnFielders(sinceContact)
  }

  /** 打者與球棒 */
  private applyBatter(): void {
    const batterMs = this.timeSec * 1000 + this.batterOffsetMs
    const tracks = this.gripGuides()
    this.applyPlayer(this.batter, this.motion.batter, batterMs)
    const knob = this.batter.points[KNOB]
    const head = this.batter.points[BAT_HEAD]
    if (knob && head) {
      const at = this.timeSec * 1000 / GUIDE_STEP_MS
      const from = Math.floor(at)
      this.applyGrip(knob, head, tracks.map((track) => {
        const a = track[Math.min(from, track.length - 1)]!
        const b = track[Math.min(from + 1, track.length - 1)]!
        return { fingers: a.fingers.clone().lerp(b.fingers, at - from), elbow: a.elbow.clone().lerp(b.elbow, at - from) }
      }))
    }

    // 球棒：knob → head
    const length = knob && head ? knob.distanceTo(head) : 0
    if (knob && head && length > 1e-3) {
      this.batMesh.visible = true
      this.batMesh.position.copy(knob)
      this.batMesh.scale.set(1, this.batLength, 1)
      this.batMesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), head.clone().sub(knob).divideScalar(length))
    }
    else {
      this.batMesh.visible = false
    }
  }

  /** 球：出手前跟著投球手，出手後走模擬球路，擊球後走預測飛行、落地後停在落點 */
  /** 球握在投手手裡的位置（見 handPose.ts 的 fitBall） */
  private ballInHand(out: Vector3): Vector3 | null {
    const side = this.pitcherThrowsLeft ? 'l' : 'r'
    const center = this.pitcher.fist.ballCenters[side]
    const hand = this.pitcher.container.getObjectByName(`hand_${side}`)
    if (!center || !hand)
      return null
    hand.updateWorldMatrix(true, false)
    hand.getWorldQuaternion(this.ballTurn)
    return hand.localToWorld(out.copy(center))
  }

  private placeBall(sinceContact: number): void {
    const position = this.ballMesh.position
    this.ballMesh.visible = true
    if (this.timeSec < this.releaseSec)
      this.ballMesh.visible = this.ballInHand(position) != null
    else if (sinceContact < 0 || !this.flightPath)
      this.pitchPath.at(this.timeSec - this.releaseSec, position)
    else
      this.flightPath.at(sinceContact, position)
    // 投球往本壘飛時帶後旋；飛行中才發光，在手上和落地後不發光
    const flying = this.timeSec - this.releaseSec
    const landed = this.flightPath ? sinceContact >= this.flightPath.durationSec : sinceContact >= 0
    const spin = flying > 0 ? -Math.min(flying, this.contactSec - this.releaseSec + (this.flightPath?.durationSec ?? 0)) * BALL_SPIN_RPS * Math.PI * 2 : 0
    // 在手上時縫線跟著手轉，離手後從那個角度開始轉
    this.ballMesh.quaternion.setFromAxisAngle(BALL_SPIN_AXIS, spin).multiply(flying > 0 ? this.releaseTurn : this.ballTurn)
    this.ballMesh.scale.setScalar(this.ballScale * MathUtils.lerp(REAL_BALL_RADIUS_M / BALL_RADIUS_M, 1, MathUtils.smoothstep(flying, 0, BALL_GROW_SEC)))
    this.ballGlow.visible = flying > 0 && !landed
    // 剛離手時光暈還很淡，才不會把投手的手和手臂照成一片白
    this.ballGlow.material.opacity = MathUtils.smoothstep(flying, 0, BALL_GROW_SEC)
    this.ballGlow.position.copy(position)
    this.ballGlow.material.color.setHex(sinceContact < 0 ? 0x9CC8FF : 0xFFD37A)
  }

  /** 投球手握球的位置：手腕沿前臂方向再往前一點；關節缺測時回傳 null */
  /** 模型建好之前先用手腕位置估球的位置，用來算飛行時間 */
  private estimateBallInHand(points: ReadonlyArray<Vector3 | null>, out: Vector3): Vector3 | null {
    const [, elbowIndex, wristIndex] = ARM_JOINTS[this.pitcherThrowsLeft ? 0 : 1]
    const elbow = points[elbowIndex]
    const wrist = points[wristIndex]
    if (!elbow || !wrist)
      return null
    return out.copy(wrist).sub(elbow).normalize().multiplyScalar(BALL_IN_HAND_M).add(wrist)
  }

  /** 擊球點：資料量到的球；那一格沒有球時用球棒的甜蜜點 */
  private contactPoint(): Vector3 {
    const ball = this.measuredContact ?? this.ball[this.contactFrame]
    if (ball)
      return ball.clone()
    const [knob, head] = this.raw.bat[this.contactFrame]!.points
    return knob && head ? knob.clone().lerp(head, 0.85) : new Vector3(0, 0.8, -0.6)
  }

  /** 揮棒軌跡：把擊球前後每一格的球棒實際擺一次，記下畫面上的位置，軌跡才會和看到的球棒貼合 */
  private buildSwingTrail(): ReturnType<typeof createSwingTrail> {
    const timeSec = this.timeSec
    const samples: BatSample[] = []
    const axis = new Vector3()
    const count = Math.round((SWING_TRAIL.before + SWING_TRAIL.after) / this.batterFrameSec)
    for (let i = 0; i <= count; i++) {
      this.timeSec = this.contactSec - SWING_TRAIL.before + i * this.batterFrameSec
      this.applyBatter()
      const knob = this.batMesh.position.clone()
      samples.push({ knob, head: axis.set(0, this.batLength, 0).applyQuaternion(this.batMesh.quaternion).add(knob).clone() })
    }
    this.timeSec = timeSec
    this.poseDirty = true
    const trail = createSwingTrail(samples)
    trail.material.opacity = SWING_TRAIL.opacity
    return trail
  }

  /** 落點記號相對原尺寸的倍率：近看不擋畫面，俯視時也找得到 */
  private get markScale(): number {
    if (!this.landing)
      return 1
    const viewSize = this.camera.position.distanceTo(this.landing) * Math.tan(this.camera.fov * Math.PI / 360)
    return MathUtils.clamp(viewSize * 0.08, 0.3, 2.2)
  }

  /** 落點在畫面邊緣時，距離標籤往內移，字才不會被切掉 */
  private placeLabel(): void {
    const label = this.flightLabel
    if (!label)
      return
    for (const mark of this.landingMarks)
      mark.scale.setScalar(this.markScale)
    label.visible = showsLandingLabel(this.followHome ? 'catcher' : this.view, label.position)
    // 剛切換視角時鏡頭矩陣還是舊的，先更新才算得對
    this.camera.updateMatrixWorld()
    const at = label.position.clone().project(this.camera)
    const width = label.scale.x / (Math.tan(this.camera.fov * Math.PI / 360) * this.camera.aspect)
    label.center.x = 0.5 - (at.z < 1 ? labelShift(at.x, width / 2) / width : 0)
  }

  /** 接下來的畫面變化用淡化接過去；要在改動鏡頭、燈光、時間之前呼叫 */
  private fadeFrame(): void {
    if (this.ready && !this.disposed)
      this.frameFade.start(() => this.postFx.render())
  }

  private requestRender(): void {
    if (this.frameId !== 0 || this.disposed || !this.ready)
      return
    this.frameId = requestAnimationFrame(this.tick)
  }

  private snapshot(): PlayerSceneState {
    return {
      timeSec: this.timeSec,
      durationSec: this.durationSec,
      contactSec: this.contactSec,
      releaseSec: this.releaseSec,
      playing: this.playing,
      rate: this.rate,
      smoothing: this.smoothing,
      night: this.night,
      view: this.view,
      stadium: this.stadium,
      quality: this.quality,
      swingTrail: this.swingTrailOn,
      autoSlow: this.autoSlow,
      followBall: this.followBall,
    }
  }

  private emit(): void {
    if (this.listeners.size === 0)
      return
    const state = this.snapshot()
    for (const fn of this.listeners)
      fn(state)
  }

  /** 訂閱狀態變化（時間、播放、速率…）；回傳取消訂閱函式。訂閱當下會先收到一次目前狀態 */
  subscribe(fn: (state: PlayerSceneState) => void): () => void {
    this.listeners.add(fn)
    fn(this.snapshot())
    return () => this.listeners.delete(fn)
  }

  /** 目前時間（秒） */
  get time(): number {
    return this.timeSec
  }

  get duration(): number {
    return this.durationSec
  }

  /** 擊球那一格在共用時間軸上的秒數 */
  private get contactSec(): number {
    return (this.series.batter[this.contactFrame]!.timestampMs - this.batterOffsetMs) / 1000
  }

  /** 跳到擊球瞬間並停住 */
  seekContact(): void {
    this.playing = false
    this.seek(this.contactSec + 1e-4)
  }

  seek(tSec: number): void {
    this.timeSec = Math.min(Math.max(tSec, 0), this.durationSec)
    this.poseDirty = true
    this.requestRender()
  }

  play(): void {
    if (this.playing)
      return
    // 停在尾端時從頭播，不然 advanceClock 會立刻又繞回去、看起來像按了沒反應
    if (this.timeSec >= this.durationSec)
      this.timeSec = 0
    this.playing = true
    this.lastNow = 0
    this.requestRender()
  }

  pause(): void {
    if (!this.playing)
      return
    this.playing = false
    this.requestRender()
  }

  setRate(rate: number): void {
    this.rate = rate
    this.requestRender()
  }

  /** 暫停並前後移動一格（打者資料的一格 = 1/125 秒） */
  stepFrame(direction: 1 | -1): void {
    this.playing = false
    this.seek(this.timeSec + direction * this.batterFrameSec)
  }

  setView(name: ViewName): void {
    const preset = name === 'top' ? { ...VIEW_PRESETS.top, ...mapPreset(this.landing, this.camera.aspect) } : VIEW_PRESETS[name]
    if (name === 'top')
      this.mapReach = mapNearReach(preset.target[2], preset.position[1], CAMERA_LIMITS.mapMaxHeight)
    this.fadeFrame()
    this.view = name
    this.followHome = null
    this.poseDirty = true
    this.camera.position.set(...preset.position)
    this.controls.target.set(...preset.target)
    const hip = this.smooth.batter[0]?.points[L_HIP]
    if (name === 'batterClose' && hip && hip.x > 0) {
      this.camera.position.x *= -1
      this.controls.target.x *= -1
    }
    this.setLens(preset.fov ?? DEFAULT_FOV)
    // 俯視像看地圖：拖曳是平移，不旋轉；其他視角拖曳是旋轉
    const map = name === 'top'
    this.controls.enableRotate = !map
    for (const material of this.mapOverlay)
      material.depthTest = !map
    this.controls.screenSpacePanning = !map
    this.controls.maxDistance = map ? CAMERA_LIMITS.mapMaxHeight * 2 : CAMERA_LIMITS.maxDistance
    this.controls.mouseButtons.LEFT = map ? MOUSE.PAN : MOUSE.ROTATE
    this.controls.touches.ONE = map ? TOUCH.PAN : TOUCH.ROTATE
    this.renderer.domElement.style.cursor = map ? 'grab' : ''
    this.controls.update()
    this.updateDepthRange()
    this.updateMapLines()
    this.updateFog()
    this.requestRender()
  }

  /** 設定視野；窄畫布放寬到左右範圍不變 */
  private setLens(fov: number): void {
    this.lens = fov
    this.camera.fov = fitFov(fov, this.camera.aspect)
    this.camera.updateProjectionMatrix()
    // 距離標籤維持同樣的畫面大小，不隨鏡頭焦段放大
    const zoom = Math.tan(this.camera.fov * Math.PI / 360) / Math.tan(DEFAULT_FOV * Math.PI / 360)
    this.flightLabel?.scale.set(0.105 * zoom, 0.035 * zoom, 1)
  }

  /** 擊球後讓鏡頭跟著球；時間回到擊球前或關掉時回到原本的鏡頭。俯視本來就看得到落點，不跟 */
  private updateFollow(): void {
    const since = this.timeSec - this.contactSec
    if (!this.followBall || !this.landing || this.view === 'top' || since <= 1e-3) {
      if (this.followHome)
        this.placeCamera(this.followHome)
      this.followHome = null
      return
    }
    const started = this.followHome != null
    this.followHome ??= { position: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.lens }
    const pose = followPose({
      home: this.followHome,
      ball: this.ballMesh.position,
      landing: this.landing,
      inPlay: showsLandingLabel('catcher', this.landing),
      sinceContactSec: since,
      fov: DEFAULT_FOV,
    })
    if (pose.cut && !started)
      this.fadeFrame()
    this.placeCamera(pose)
  }

  private placeCamera(pose: CameraPose): void {
    this.camera.position.copy(pose.position)
    this.controls.target.copy(pose.target)
    this.camera.lookAt(pose.target)
    this.setLens(pose.fov)
  }

  /** 擊球後鏡頭要不要跟著球飛 */
  setFollowBall(enabled: boolean): void {
    if (this.followHome)
      this.fadeFrame()
    this.followBall = enabled
    this.poseDirty = true
    this.requestRender()
  }

  /**
   * 畫質：high = 即時陰影＋pixelRatio 最高 2；low = 關即時陰影、開腳下假陰影、pixelRatio 1（低階機降級用）
   */
  setQuality(quality: SceneQuality): void {
    this.quality = quality
    this.sun.castShadow = quality === 'high'
    this.postFx.setEffects(quality === 'high')
    this.showBlobShadows()
    this.poseDirty = true
    this.resize()
  }

  /** 腳下的假陰影：只在低畫質出現，人隱藏時也跟著隱藏 */
  private showBlobShadows(): void {
    for (const rig of [this.pitcher, this.batter, this.catcher?.rig]) {
      if (rig)
        rig.shadow.visible = this.quality === 'low' && rig.container.visible
    }
  }

  /** 播放跟不上時降一級：先降解析度，最後才關即時陰影。只有降到底也沒變快時才還原（見 FrameBudget），避免畫質來回跳 */
  private lowerQuality(): void {
    if (this.quality === 'low')
      return
    const current = this.renderer.getPixelRatio()
    if (current <= 1) {
      this.setQuality('low')
      return
    }
    this.maxPixelRatio = Math.max(current - 0.5, 1)
    this.resize()
  }

  private resize(): void {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (width === 0 || height === 0)
      return
    this.renderer.setPixelRatio(this.quality === 'low' ? 1 : Math.min(window.devicePixelRatio, this.maxPixelRatio))
    this.renderer.setSize(width, height)
    this.postFx.resize(width, height, this.renderer.getPixelRatio())
    this.camera.aspect = width / height
    this.setLens(this.lens)
    this.requestRender()
  }

  /** 平移、縮放、旋轉後把鏡頭夾回範圍內（不鑽進地板、不超出圍牆） */
  private clampCamera(): void {
    const limits = CAMERA_LIMITS
    const target = this.controls.target
    const position = this.camera.position
    if (this.view === 'top') {
      this.beforeZoom = null
      // 超過上限時沿視線退回上限的高度，才能一路拉到底看到全場
      const over = position.y - limits.mapMaxHeight
      const sight = position.clone().sub(target)
      if (over > 0 && sight.y > 0)
        position.addScaledVector(sight, -over / sight.y)
      const shift = mapShift(target, position.y, limits.mapMaxHeight, this.mapReach)
      position.add(shift)
      target.add(shift)
      return
    }
    const horizontal = Math.hypot(position.x, position.z)
    const outside = horizontal > limits.maxHorizontal || position.z > limits.maxBehindHome || position.y > limits.maxHeight
    const before = this.beforeZoom
    this.beforeZoom = null
    if (outside && before) {
      position.copy(before.position)
      target.copy(before.target)
      return
    }
    if (horizontal > limits.maxHorizontal) {
      position.x *= limits.maxHorizontal / horizontal
      position.z *= limits.maxHorizontal / horizontal
    }
    position.z = Math.min(position.z, limits.maxBehindHome)
    position.y = Math.min(position.y, limits.maxHeight)
    const nearMound = Math.hypot(position.x, position.z - MOUND_CENTER_Z) < limits.moundNearRadius
    // 太低時鏡頭與注視點一起抬高，視線方向不變，畫面才不會突然歪掉
    const lift = Math.max((nearMound ? limits.cameraMinYOnMound : limits.cameraMinY) - position.y, -target.y, 0)
    position.y += lift
    target.y += lift
  }

  /** 邊線至少維持約兩個像素寬 */
  private updateMapLines(): void {
    const width = this.camera.position.y * 0.0022
    for (const line of this.mapLines) {
      line.visible = this.view === 'top' && width > 0.12
      line.scale.x = width
    }
  }

  /** 俯視拉高時把最近可見距離一起拉遠：深度才夠精細，疊在一起的草皮與紅土不會互相閃爍 */
  private updateDepthRange(): void {
    const near = this.view === 'top' ? Math.max(this.camera.position.y / 20, 0.1) : 0.1
    if (Math.abs(near - this.camera.near) < 0.01)
      return
    this.camera.near = near
    this.camera.updateProjectionMatrix()
  }

  /** 霧是給平視看遠處用的；俯視拉高時照高度減淡，球場才不會灰成一片 */
  private updateFog(): void {
    const mode = this.night ? LIGHTING.night : LIGHTING.day
    const fog = this.scene.fog as FogExp2
    fog.density = mode.fogDensity * Math.min(1, CAMERA_LIMITS.maxHeight / Math.max(this.camera.position.y, 1))
  }

  /** 切換濾波前後的資料 */
  setSmoothing(enabled: boolean): void {
    this.smoothing = enabled
    this.series = enabled ? this.smooth : this.raw
    this.swingTrail.removeFromParent()
    disposeObject3D(this.swingTrail)
    this.swingTrail = this.buildSwingTrail()
    this.scene.add(this.swingTrail)
    this.requestRender()
  }

  setSwingTrail(enabled: boolean): void {
    this.swingTrailOn = enabled
    this.poseDirty = true
    this.requestRender()
  }

  setAutoSlow(enabled: boolean): void {
    this.autoSlow = enabled
    this.requestRender()
  }

  /** 切換日間／夜間燈光 */
  setNight(enabled: boolean): void {
    this.fadeFrame()
    this.night = enabled
    this.applyLighting()
    this.poseDirty = true
    this.emit()
    this.requestRender()
  }

  /** 夜間：深色天空、偏冷的球場大燈當主光、燈塔發光；日間：藍天與暖色太陽 */
  private applyLighting(): void {
    const night = this.night
    const mode = night ? LIGHTING.night : LIGHTING.day
    this.poolStrength.value = mode.poolStrength
    this.daySky.visible = !night
    this.nightSky.visible = night
    const fog = this.scene.fog as FogExp2
    fog.color.setHex(mode.fog)
    this.updateFog()
    this.renderer.toneMappingExposure = mode.exposure
    this.scene.environmentIntensity = mode.environment
    this.hemi.color.setHex(mode.hemiSky)
    this.hemi.groundColor.setHex(mode.hemiGround)
    this.hemi.intensity = mode.hemiIntensity
    this.sun.color.setHex(mode.sun)
    this.sun.intensity = mode.sunIntensity
    const [cx, cy, cz] = SHADOW.center
    this.sun.position.set(cx + mode.sunOffset[0], cy + mode.sunOffset[1], cz + mode.sunOffset[2])
    for (const fill of this.fills) {
      fill.position.y = mode.fillHeight
      fill.color.setHex(mode.fill)
      fill.intensity = mode.fillIntensity
    }
    for (const tint of this.standTints)
      tint.material.color.copy(tint.base).multiplyScalar(night ? tint.night : tint.day)
    // 守備員的假陰影：往背光方向拉長，光越斜拉得越長
    const [ox, oy, oz] = mode.sunOffset
    const flat = Math.hypot(ox, oz)
    const stretch = 1 + Math.min(flat / oy, 2.4) * 0.9
    const dx = -ox / flat
    const dz = -oz / flat
    if (this.extraShadows) {
      const reach = SHADOW_RADIUS_M * (stretch * 1.6 - 1) * 0.8
      // 圓片先躺平，再在地面上轉到背光方向
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-dz, dx)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2))
      const scale = new Vector3(stretch * 1.6, 1.3, 1)
      const matrix = new Matrix4()
      EXTRA_SPOTS.forEach((spot, i) => {
        this.extraShadows!.setMatrixAt(i, matrix.compose(new Vector3(spot.x + dx * reach, 0.03, -spot.y + dz * reach), turn, scale))
      })
      this.extraShadows.instanceMatrix.needsUpdate = true
      this.extraShadows.material.opacity = night ? 0.9 : 1
    }
    this.glowSize = night ? 64 : 14
    this.windowNight.value = night ? 1 : 0
    for (const { sprite } of this.glows)
      sprite.material.opacity = night ? 1 : 0.25
    for (const lamp of this.lampMaterials) {
      // 燈箱用暖白；螢幕、招牌、包廂玻璃用自己的顏色發光
      if (lamp.name === 'M_Lamp')
        lamp.emissive.setHex(0xFFF6DD)
      else
        lamp.emissive.copy(lamp.color)
      lamp.emissiveIntensity = (NIGHT_EMISSIVE[lamp.name] ?? 0) * (night && lamp.name === 'M_Lamp' ? 1 : mode.signScale)
    }
  }

  /** 光暈沿著視線往鏡頭移、同比例縮小：畫面上位置大小不變，但不會插進看台被切掉一半 */
  private placeGlows(): void {
    for (const { sprite, anchor, pull } of this.glows) {
      // 從正上方看不到燈面，光暈只會變成蓋住看台的白霧
      sprite.visible = this.view !== 'top'
      const ratio = Math.min(pull / this.camera.position.distanceTo(anchor), 0.4)
      sprite.position.lerpVectors(anchor, this.camera.position, ratio)
      sprite.scale.setScalar(this.glowSize * (1 - ratio))
    }
  }

  dispose(): void {
    if (this.disposed)
      return
    this.disposed = true
    this.glowTexture.dispose()
    this.blobTexture?.dispose()
    this.flightLabelTexture?.dispose()
    cancelAnimationFrame(this.frameId)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.controls.removeEventListener('change', this.onControlsChange)
    this.container.removeEventListener('wheel', this.onWheel, { capture: true })
    for (const type of POINTER_EVENTS)
      this.container.removeEventListener(type, this.onPointer, { capture: true })
    this.resizeObserver.disconnect()
    this.frameFade.dispose()
    this.listeners.clear()
    // 蒙皮骨架的 boneTexture 不在 geometry／material 裡，要另外釋放
    for (const rig of [this.pitcher, this.batter, this.catcher?.rig]) {
      for (const mesh of rig?.skinned ?? [])
        mesh.skeleton.dispose()
    }
    // 原始模型沒進場景，另外釋放；場景內的 geometry、material、texture 一併釋放
    disposeObject3D(this.playerSource)
    disposeObject3D(this.scene)
    this.envTexture.dispose()
    this.controls.dispose()
    this.postFx.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
