<script setup lang="ts">
import type { BpeMetricKey, BpeMetricValue } from '../bpe-data/core/types'
/** 擊球數據卡：擊球後才出現。數值都是 BPE 資料給的，這裡不計算 */
import type { PlayerSceneLabels } from './core/labels'
import { computed } from 'vue'
import { formatMetric, formatMetricBrief } from '../bpe-data/core/format'
import SceneDataCard from './SceneDataCard.vue'

const props = defineProps<{ metrics: readonly BpeMetricValue[], labels: PlayerSceneLabels, narrow?: boolean }>()

const SHOWN: readonly BpeMetricKey[] = ['exit_velocity', 'launch_angle', 'distance', 'bat_speed', 'attack_angle', 'estimated_hang_time']

/** 滯空時間固定用秒：共用寫法不到 1 秒會改成毫秒，換事件時不好比較 */
function format({ key, value, unit }: BpeMetricValue) {
  return key === 'estimated_hang_time' ? `${value.toFixed(2)} ${unit}` : formatMetricBrief(value, unit)
}

/** 資料缺的項目不顯示，不補 0 */
const items = computed(() => SHOWN.flatMap((key) => {
  const metric = props.metrics.find(m => m.key === key)
  return metric
    ? [{ key, label: props.labels.metrics[key] ?? metric.label, text: format(metric), hint: formatMetric(metric.value, metric.unit) }]
    : []
}))
</script>

<template>
  <SceneDataCard :title="labels.hitData" :items="items" :narrow="narrow" test-id="player-scene-hit-data" />
</template>
