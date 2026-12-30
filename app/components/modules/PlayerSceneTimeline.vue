<script setup lang="ts">
import type { PlayerSceneRuntime } from '~/components/player-scene/core/playerSceneRuntime'

// 時間軸與時間文字：播放時每一幀都會變，獨立成一個元件，其他按鈕才不用跟著每幀重畫。

const props = defineProps<{
  runtime: PlayerSceneRuntime
  durationSec: number
  contactSec: number
}>()

const timeSec = ref(0)
/** 用整數毫秒步進，避免浮點誤差 */
const timeMs = computed<number>({
  get: () => Math.round(timeSec.value * 1000),
  set: (value) => {
    // 拖曳時間軸即暫停，才不會一邊播一邊被拉回
    props.runtime.pause()
    props.runtime.seek(value / 1000)
  },
})
const durationMs = computed(() => Math.round(props.durationSec * 1000))
const contactPercent = computed(() => props.contactSec / props.durationSec * 100)

let unsubscribe: (() => void) | undefined
onMounted(() => {
  unsubscribe = props.runtime.subscribe((next) => {
    timeSec.value = next.timeSec
  })
})
onBeforeUnmount(() => unsubscribe?.())
</script>

<template>
  <div class="flex min-w-60 flex-1 items-center gap-3">
    <div class="relative flex flex-1 items-center">
      <span
        class="pointer-events-none absolute h-6 w-1 -translate-x-1/2 rounded-full bg-amber-400"
        :style="{ left: `${contactPercent}%` }"
        title="擊球"
        aria-hidden="true"
      />
      <USlider v-model="timeMs" :min="0" :max="durationMs" :step="1" size="sm" aria-label="時間軸" />
    </div>
    <span class="w-24 text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400" data-testid="player-scene-time">
      {{ (timeMs / 1000).toFixed(2) }} / {{ (durationMs / 1000).toFixed(2) }} s
    </span>
  </div>
</template>
