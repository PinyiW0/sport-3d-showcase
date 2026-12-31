<script setup lang="ts">
import type { ViewName } from '~/components/player-scene/core/cameraViews'
import type { PlayerSceneRuntime, PlayerSceneState } from '~/components/player-scene/core/playerSceneRuntime'
import { eventLabel, formatMetricBrief } from '~/components/bpe-data/core/format'
import { ZH_TW_LABELS } from '~/components/player-scene/core/labels'
import PlayerScene3d from '~/components/player-scene/PlayerScene3d.vue'
import PlayerSceneTimeline from './PlayerSceneTimeline.vue'

// player-scene 模組的「模組呈現」互動元件：模組只給 3D 畫面與數據卡，
// 播放、視角、燈光這些控制都在這裡，透過 ready 給的 runtime 操作。

/** 預設事件：擊球高度在好球帶內、飛向左外野界內 31.1 公尺 */
const DEFAULT_EVENT_ID = 'longtan_20260512_152850_710'
const RATES = [0.1, 0.25, 0.5, 1] as const
const VIEWS = Object.keys(ZH_TW_LABELS.views) as ViewName[]

const { assets, pitchUrl, bpeUrl } = usePlayerSceneAssets()
const { entries } = useBpeEvents()
const overview = useBpeOverview(entries)

const eventId = ref(DEFAULT_EVENT_ID)
/** 選單用飛行距離與初速分辨每一球；摘要還沒載入時先用編號與時間 */
function hitLabel(index: number): string | null {
  const outcome = overview.value.find(item => item.index === index)?.outcome
  if (!outcome?.ok)
    return null
  const parts = ([['distance', '飛行'], ['exit_velocity', '初速']] as const).flatMap(([key, name]) => {
    const metric = outcome.result.metrics.find(m => m.key === key)
    return metric ? [`${name} ${formatMetricBrief(metric.value, metric.unit)}`] : []
  })
  return parts.length > 0 ? [`#${index}`, ...parts].join(' · ') : null
}
/** 沒有擊球點的事件接不上投手的時間軸，不列入選單 */
const eventOptions = computed(() => entries.value.flatMap((entry, i) =>
  entry.contact ? [{ label: hitLabel(i) ?? eventLabel(i, entry), value: entry.event_id }] : [],
))

const runtime = shallowRef<PlayerSceneRuntime | null>(null)
const state = shallowRef<PlayerSceneState | null>(null)
/** 可輸入的身高範圍；重建場景的空檔沿用上一次的 */
const heightRange = shallowRef<[number, number]>()

/** 換事件或改身高會重建場景：沿用使用者選好的視角與開關，改身高時連時間點也留著 */
let previous: PlayerSceneState | null = null
let keepTime = false
let lastTimeSec = 0

function handleReady(next: PlayerSceneRuntime | null) {
  if (!next) {
    previous = state.value ?? previous
    runtime.value = null
    state.value = null
    return
  }
  if (previous) {
    next.setNight(previous.night)
    next.setSwingTrail(previous.swingTrail)
    next.setAutoSlow(previous.autoSlow)
    next.setFollowBall(previous.followBall)
    next.setSmoothing(previous.smoothing)
    next.setRate(previous.rate)
    next.setView(previous.view)
    if (keepTime) {
      next.pause()
      next.seek(lastTimeSec)
    }
  }
  keepTime = false
  heightRange.value = next.heightRangeCm
  runtime.value = next
}

/** 打者身高：空白時由骨架估算 */
const heightCm = ref<number | null>(null)
const appliedHeight = ref<number | null>(null)
let heightTimer: ReturnType<typeof setTimeout> | undefined
// 連按加減時等停下來才重建一次
watch(heightCm, (value) => {
  clearTimeout(heightTimer)
  heightTimer = setTimeout(() => {
    keepTime = true
    lastTimeSec = runtime.value?.time ?? lastTimeSec
    appliedHeight.value = value
  }, 400)
})
onBeforeUnmount(() => clearTimeout(heightTimer))

function togglePlay() {
  if (state.value?.playing)
    runtime.value?.pause()
  else
    runtime.value?.play()
}

const FAST_STEP_FRAMES = 10
/** ← → 逐格、Shift 一次 10 格、空白鍵播放／暫停；焦點在會用到這些鍵的元件上時不攔（同打擊姿態模組） */
function handleKeydown(event: KeyboardEvent) {
  if (!runtime.value || event.altKey || event.ctrlKey || event.metaKey)
    return
  const target = event.target instanceof HTMLElement ? event.target : null
  const usesArrows = target?.closest('input, textarea, select, [role="slider"], [role="combobox"], [role="listbox"], [contenteditable="true"]')
  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !usesArrows) {
    const direction = event.key === 'ArrowLeft' ? -1 : 1
    for (let i = 0; i < (event.shiftKey ? FAST_STEP_FRAMES : 1); i++)
      runtime.value.stepFrame(direction)
  }
  else if (event.key === ' ' && !usesArrows && !target?.closest('button, a, [role="switch"]')) {
    togglePlay()
  }
  else {
    return
  }
  event.preventDefault()
}
onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
      <USelect v-model="eventId" :items="eventOptions" size="sm" class="w-72" aria-label="選擇擊球事件" />
      <div class="flex items-center gap-2">
        <span class="text-sm">打者身高</span>
        <UInputNumber
          v-model="heightCm"
          :min="heightRange?.[0]"
          :max="heightRange?.[1]"
          :placeholder="runtime ? `約 ${Math.round(runtime.estimatedHeightCm)}` : ''"
          size="sm"
          class="w-32"
          aria-label="打者身高（公分）"
          data-testid="player-scene-height"
        />
        <span class="text-sm text-neutral-500 dark:text-neutral-400">cm</span>
        <UButton v-if="heightCm !== null" size="sm" color="neutral" variant="ghost" label="改回估算" @click="heightCm = null" />
      </div>
      <span v-if="runtime" class="text-sm tabular-nums text-neutral-500 dark:text-neutral-400" data-testid="player-scene-zone">
        好球帶 {{ Math.round(runtime.strikeZoneCm.bottom) }}–{{ Math.round(runtime.strikeZoneCm.top) }} cm
      </span>
    </div>

    <PlayerScene3d
      :key="`${eventId}-${appliedHeight}`"
      :bpe-url="bpeUrl(eventId)"
      :batter-height-cm="appliedHeight ?? undefined"
      :pitch-url="pitchUrl"
      :assets="assets"
      @ready="handleReady"
      @change="state = $event"
    />

    <template v-if="state && runtime">
      <div class="flex flex-wrap items-center gap-3">
        <UButton
          size="sm"
          square
          :icon="state.playing ? 'i-heroicons-pause-solid' : 'i-heroicons-play-solid'"
          :aria-label="state.playing ? '暫停' : '播放'"
          data-testid="player-scene-play"
          @click="togglePlay"
        />
        <UButton size="sm" square color="neutral" variant="outline" icon="i-heroicons-chevron-left" aria-label="上一格" @click="runtime.stepFrame(-1)" />
        <UButton size="sm" square color="neutral" variant="outline" icon="i-heroicons-chevron-right" aria-label="下一格" @click="runtime.stepFrame(1)" />
        <UButton size="sm" color="warning" variant="soft" icon="i-heroicons-bolt" label="跳至擊球" data-testid="player-scene-contact" @click="runtime.seekContact()" />
        <PlayerSceneTimeline :key="`${eventId}-${appliedHeight}`" :runtime="runtime" :duration-sec="state.durationSec" :contact-sec="state.contactSec" />
      </div>

      <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div class="flex flex-wrap items-center gap-1" role="group" aria-label="視角">
          <UButton
            v-for="view in VIEWS"
            :key="view"
            size="sm"
            :color="state.view === view ? 'primary' : 'neutral'"
            :variant="state.view === view ? 'solid' : 'outline'"
            :aria-pressed="state.view === view"
            :label="ZH_TW_LABELS.views[view]"
            :data-testid="`player-scene-view-${view}`"
            @click="runtime.setView(view)"
          />
        </div>
        <div class="flex items-center gap-1" role="group" aria-label="播放速率">
          <UButton
            v-for="rate in RATES"
            :key="rate"
            size="sm"
            :color="state.rate === rate ? 'primary' : 'neutral'"
            :variant="state.rate === rate ? 'solid' : 'outline'"
            :aria-pressed="state.rate === rate"
            :label="`${rate}×`"
            @click="runtime.setRate(rate)"
          />
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <USwitch :model-value="state.night" label="夜間燈光" data-testid="player-scene-night" @update:model-value="runtime.setNight($event)" />
        <USwitch :model-value="state.swingTrail" label="揮棒軌跡" @update:model-value="runtime.setSwingTrail($event)" />
        <USwitch :model-value="state.autoSlow" label="擊球自動慢動作" @update:model-value="runtime.setAutoSlow($event)" />
        <USwitch :model-value="state.followBall" label="擊球後鏡頭跟球" data-testid="player-scene-follow" @update:model-value="runtime.setFollowBall($event)" />
        <USwitch :model-value="state.smoothing" label="平滑" @update:model-value="runtime.setSmoothing($event)" />
      </div>
    </template>

    <p class="hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500 sm:flex dark:text-neutral-400">
      <span class="flex items-center gap-1"><UKbd value="←" /><UKbd value="→" />逐格</span>
      <span class="flex items-center gap-1"><UKbd value="Shift" />+<UKbd value="←" /><UKbd value="→" />一次 {{ FAST_STEP_FRAMES }} 格</span>
      <span class="flex items-center gap-1"><UKbd value="Space" />播放／暫停</span>
      <span>滑鼠：拖曳旋轉（俯視為平移） · 滾輪縮放</span>
    </p>

    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      {{ ZH_TW_LABELS.disclaimer }}
    </p>
  </div>
</template>
