# player-scene：投打 3D 場景

把投手（COCO-17）與打者（BPE 揮棒結果）的關節資料套到綁骨的 3D 人物上，在一座完整球場裡播放一次投打。
模組只給畫面與數據卡；播放、視角、燈光等控制由呼叫端拿 `ready` 事件給的 runtime 操作。

## 用法

```vue
<PlayerScene3d
  :key="bpeUrl"
  :bpe-url="bpeUrl"
  :pitch-url="pitchUrl"
  :assets="{ player, stadium, seats, ball, fabricNormal }"
  :labels="ZH_TW_LABELS"
  @ready="runtime = $event"
  @change="state = $event"
/>
```

- 換資料或改身高時改 `:key` 重新掛載。
- `batter-height-cm`：打者身高（cm），可用範圍是 `runtime.heightRangeCm`（估算身高的 82%～112%），九宮格上下緣與人物大小照這個值；不給就由骨架估算（整段中位數）。來球與擊球點維持實測位置；人縮放後握把跟著手移動，擊球前後球棒轉向對準原本的擊球位置，所以此時的球棒角度是示意。
- `runtime` 可用：`play`、`pause`、`seek`、`stepFrame`、`seekContact`、`setRate`、`setView`、`setNight`、`setSwingTrail`、`setAutoSlow`、`setFollowBall`（擊球後鏡頭跟著球；使用者途中自己動鏡頭就會停止）、`setSmoothing`、`subscribe`。
- `change` 不含每幀的時間；時間軸請用 `runtime.subscribe`。
- 文字預設繁體中文，另附 `JA_LABELS`；接 i18n 時自行組一份 `PlayerSceneLabels` 傳入。
- 完整的控制列範例：`app/components/modules/PlayerSceneShowcase.vue`、`PlayerSceneTimeline.vue`。

## 搬到別的專案

1. 複製本資料夾，以及 `npm run eslint` 最後列出的外部依賴：`bpe-data/`、`scene3d/core/viewport.ts`、`batter-pose/core/playback.ts`、`baseball-field/core/fieldGeometry.ts`。
2. 複製 `public/models/` 的 `player.glb.gz`、`stadium.glb.gz`、`stadium_seats.bin.gz`、`baseball_detail.glb`，以及 `public/textures/fabric_normal.jpg`。
3. 安裝 `three`；樣式用 Tailwind 4（數據卡用到 container query）。

伺服器不論有沒有替 `.gz` 加上 `Content-Encoding: gzip` 都能載入：程式看檔頭決定要不要自己解壓。

## 結構

| 檔案 | 用途 |
|------|------|
| `PlayerScene3d.vue` | 薄殼：動態載入 runtime、載入／失敗狀態、數據卡 |
| `PitchDataCard.vue`、`HitDataCard.vue`、`SceneDataCard.vue` | 投球、擊球數據卡與共用外框 |
| `core/playerSceneRuntime.ts` | 場景本體（不依賴 Vue）：建場景、時間軸、播放、每幀更新、釋放 |
| `core/cameraViews.ts`、`core/cameraFocus.ts` | 視角清單與鏡頭範圍、縮放焦點 |
| `core/playerStyle.ts`、`core/stadiumLook.ts`、`core/skyAndSprites.ts` | 人物配色材質、球場日夜燈光、天空與小貼圖 |
| `core/surfaceDetail.ts`、`core/lightPool.ts`、`core/postFx.ts`、`core/frameFade.ts` | 表面紋路、場地光區、後製、切換時的淡化 |
| `core/assetLoader.ts`、`core/seats.ts`、`core/meshBudget.ts` | 壓縮檔載入、立體座椅、合併繪製 |
| `core/labels.ts` | 畫面文字 |
| `core/pitchPose.ts`、`core/bpePose.ts`、`core/poseFilter.ts`、`core/poseSampling.ts` | 解析資料、補缺值與低通、依時間取姿勢 |
| `core/poseRetarget.ts`、`core/footPlant.ts`、`core/pitcherPlacement.ts` | 關節轉骨頭旋轉、腳掌貼地、投手站上投手丘 |
| `core/gripPose.ts`、`core/gripIk.ts`、`core/gripRoll.ts`、`core/handPose.ts`、`core/ballGrip.ts` | 握棒、握球與手指 |
| `core/batterHeight.ts` | 估算打者身高、依輸入身高縮放人物 |
| `core/followThrough.ts`、`core/crouchPose.ts`、`core/catcherMitt.ts`、`core/fielderTurn.ts` | 資料外的模擬動作、捕手、守備員 |
| `core/incomingBall.ts`、`core/pitchMetrics.ts`、`core/pitchPath.ts`、`core/ballTrail.ts`、`core/swingTrail.ts`、`core/contact.ts` | 來球、球路、揮棒軌跡、擊球點 |
| `core/slowMotion.ts` | 擊球慢動作 |
| `core/fieldFallback.ts` | 球場模型載不到時的程式生成球場 |

## 資料流

```
outcome.json（投手，250fps）→ parsePitchOutcome ─┐
BPE 結果（打者，125fps）→ parseBpeResult → toBpePose ─┤
  → 補缺值＋低通 → cm z-up 轉公尺 y-up → calibrateSkeleton → PoseRetargeter.apply → 渲染
```

座標：three 座標、公尺；本壘板尖端為原點，投手方向 -Z，一壘方向 +X。資料 (x, y, z) 轉成 (x, z, -y) × 0.01。

時間軸：兩筆資料不是同一球。投手出手時刻對齊「打者擊球時刻往前 0.45 秒」，合成一條共用時間軸；資料範圍外由 `followThrough.ts` 接上模擬的預備與收尾動作。逐格一步 = 1/125 秒。

## 模型來源與重建

原始檔在 `blender/player-scene/models/`，網頁用的是壓縮後放在 `public/models/` 的版本。需要 Blender 5.x：

```bash
# 球場（同時產生 stadium_seats.bin）
blender -b --python blender/player-scene/build_stadium.py -- blender/player-scene/models/stadium.glb
# 球員：<底模.gltf> 是下方 CC0 底模的 Superhero_Male_FullBody.gltf
blender -b --python blender/player-scene/build_player_v2.py -- "<底模.gltf>" <輸出前綴> --shots=none
blender -b --python blender/player-scene/export_player.py -- <輸出前綴>.blend blender/player-scene/models/player.glb
# 壓縮
for f in player.glb stadium.glb stadium_seats.bin; do gzip -9 -n -c blender/player-scene/models/$f > public/models/$f.gz; done
```

- 球員底模：Quaternius Universal Base Characters，CC0，https://quaternius.com/packs/universalbasecharacters.html ；球衣、球帽、護具由腳本產生。
- 球場：由腳本產生，不含任何球隊標誌。
- 樣本：`public/samples/pose3d/outcome.json`、`public/samples/bpe/`（既有公開樣本）。

## 已知限制

- 兩筆資料不是同一球，只是示意。球路到達擊球點的方向與速度照打者那一球的實測（這批樣本約時速 52～61 公里），從投手到本壘前約 3 公尺的弧線是推算；沒量到來球時才用時速 130 公里模擬。
- 九宮格上的紅色圓點是推估的進壘位置（擊球前量到的來球延伸到九宮格平面），不是量測值；擊球點本身是資料，以白色光圈標示。
- 前臂扭轉、手指、頭部朝向為推估（資料只有位置）；捕手與資料範圍外的動作為模擬。
- 球場備援尺寸未對龍潭球場實測，僅為預設，尺寸採美國職棒規格。
- 球畫得比實際大（半徑 4.5 cm）以便看清。
- 左右手與資料 x 軸正負未與實際影片核對。
