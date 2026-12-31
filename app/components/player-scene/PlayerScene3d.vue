<script setup lang="ts">
/**
 * 投手＋打者＋球場 3D 場景（薄殼）。場景邏輯全在 core/playerSceneRuntime.ts，
 * 這裡只管掛載、載入／失敗狀態與數據卡；播放、視角等控制由呼叫端拿 ready 給的 runtime 操作。
 * three 於 onMounted 內動態 import，不進主 bundle；await 期間若元件已卸載，
 * 建好的場景要立刻釋放（避免 WebGL context 洩漏）。換資料時用 :key 重新掛載。
 */
import type { BpeMetricValue } from '../bpe-data/core/types'
import type { PlayerSceneLabels } from './core/labels'
import type { PitchMetricValue } from './core/pitchMetrics'
import type { PlayerSceneAssets, PlayerSceneRuntime, PlayerSceneState } from './core/playerSceneRuntime'
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { ZH_TW_LABELS } from './core/labels'
import HitDataCard from './HitDataCard.vue'
import PitchDataCard from './PitchDataCard.vue'

const props = withDefaults(defineProps<{
  /** BPE 結果檔網址 */
  bpeUrl: string
  /** 投手 outcome.json 網址 */
  pitchUrl: string
  assets: PlayerSceneAssets
  /** 打者身高（cm）；不給就由骨架估算。改變時要一起換 :key */
  batterHeightCm?: number
  labels?: PlayerSceneLabels
  /** 畫布高度（px）；手機上不超過畫面寬度的 1.1 倍 */
  height?: number
  /** 是否疊上投球、擊球數據卡 */
  showData?: boolean
}>(), {
  labels: () => ZH_TW_LABELS,
  height: 560,
  showData: true,
})

const emit = defineEmits<{
  /** 場景建好；卸載前會再送一次 null */
  ready: [runtime: PlayerSceneRuntime | null]
  /** 時間以外的狀態改變（播放、視角、燈光…）；每幀的時間請自己訂閱 runtime */
  change: [state: PlayerSceneState]
}>()

/** 俯視時卡片放下方；手機太窄，放下方會蓋住本壘，改放上方的外野 */
const MAP_CARD = 'top-2 @md:top-auto @md:bottom-4'

const hostRef = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const loadError = ref<string | null>(null)
const state = shallowRef<PlayerSceneState | null>(null)
/** 出手後顯示投球數據卡，擊球後顯示擊球數據卡 */
const afterRelease = ref(false)
const afterContact = ref(false)
const pitchMetrics = shallowRef<readonly PitchMetricValue[]>([])
const metrics = shallowRef<readonly BpeMetricValue[]>([])

const runtime = shallowRef<PlayerSceneRuntime | null>(null)
let unsubscribe: (() => void) | null = null
let unmounted = false

function handleState(next: PlayerSceneState) {
  afterRelease.value = next.timeSec >= next.releaseSec
  afterContact.value = next.timeSec >= next.contactSec
  const current = state.value
  const keys = Object.keys(next) as Array<keyof PlayerSceneState>
  if (!current || keys.some(key => key !== 'timeSec' && next[key] !== current[key])) {
    state.value = next
    emit('change', next)
  }
}

onMounted(async () => {
  try {
    const { PlayerSceneRuntime } = await import('./core/playerSceneRuntime')
    // 下載程式的期間可能已經離開頁面
    if (unmounted)
      return
    const created = await PlayerSceneRuntime.create(hostRef.value!, { bpeUrl: props.bpeUrl, pitchUrl: props.pitchUrl, assets: props.assets, batterHeightCm: props.batterHeightCm })
    if (unmounted) {
      created.dispose()
      return
    }
    runtime.value = created
    metrics.value = created.metrics
    pitchMetrics.value = created.pitchMetrics
    emit('ready', created)
    unsubscribe = created.subscribe(handleState)
  }
  catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error)
  }
  finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  unmounted = true
  unsubscribe?.()
  emit('ready', null)
  runtime.value?.dispose()
  runtime.value = null
})
</script>

<template>
  <div class="@container relative w-full overflow-hidden bg-slate-950" :style="{ height: `min(${height}px, 110vw)` }" data-testid="player-scene">
    <div
      ref="hostRef"
      class="absolute inset-0 transition-opacity duration-400 motion-reduce:transition-none"
      :class="runtime ? 'opacity-100' : 'opacity-0'"
      data-testid="player-scene-canvas"
    />
    <Transition
      enter-active-class="transition-opacity duration-250 motion-reduce:transition-none"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-250 motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <!-- 投手近景的球往左上角飛、俯視的左上角是三壘，卡片放左下角才不會擋住；窄畫布放不下兩張，擊球後只留擊球數據 -->
      <PitchDataCard
        v-if="showData && afterRelease"
        :metrics="pitchMetrics"
        :labels="labels"
        :narrow="state?.view === 'top'"
        class="pointer-events-none absolute left-2 @md:left-4"
        :class="[state?.view === 'pitcherClose' ? 'bottom-2 @md:bottom-4' : state?.view === 'top' ? MAP_CARD : 'top-2 @md:top-4', afterContact && 'hidden @2xl:block']"
      />
    </Transition>
    <Transition
      enter-active-class="transition-opacity duration-250 motion-reduce:transition-none"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-250 motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <HitDataCard
        v-if="showData && afterContact"
        :metrics="metrics"
        :labels="labels"
        :narrow="state?.view === 'top'"
        class="pointer-events-none absolute right-2 @md:right-4"
        :class="state?.view === 'top' ? MAP_CARD : 'top-2 @md:top-4'"
      />
    </Transition>
    <div
      v-if="loading"
      class="absolute inset-0 flex items-center justify-center text-sm text-neutral-200"
      role="status"
      data-testid="player-scene-loading"
    >
      {{ labels.loading }}
    </div>
    <div
      v-else-if="loadError"
      class="absolute inset-0 flex flex-col items-center justify-center gap-1 text-sm text-red-300"
      role="alert"
      data-testid="player-scene-error"
    >
      <span>{{ labels.loadError }}</span>
      <span class="text-xs text-neutral-300">{{ loadError }}</span>
    </div>
  </div>
</template>
