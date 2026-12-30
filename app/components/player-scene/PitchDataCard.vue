<script setup lang="ts">
/** 投球數據卡：出手後才出現。上排是打者打的那一球，下排是投手動作（不同球） */
import type { PlayerSceneLabels } from './core/labels'
import type { PitchMetricKey, PitchMetricValue } from './core/pitchMetrics'
import { computed } from 'vue'
import { formatMetric, formatMetricBrief, formatNumber } from '../bpe-data/core/format'
import SceneDataCard from './SceneDataCard.vue'

const props = defineProps<{ metrics: readonly PitchMetricValue[], labels: PlayerSceneLabels, narrow?: boolean }>()

const SHOWN: readonly PitchMetricKey[] = ['ball_speed', 'plate_height', 'plate_side', 'release_height', 'stride_length']

function format({ key, value, unit }: PitchMetricValue) {
  if (key === 'ball_speed')
    return formatMetricBrief(value, unit)
  // 公分量級的誤差比小數大，只顯示整數
  const text = `${formatNumber(Math.abs(Math.round(value)))} ${unit}`
  return key === 'plate_side' ? (value < 0 ? props.labels.thirdBaseSide : props.labels.firstBaseSide).replace('{value}', text) : text
}

const items = computed(() => SHOWN.flatMap((key) => {
  const metric = props.metrics.find(m => m.key === key)
  return metric
    ? [{ key, label: props.labels.pitchMetrics[key], text: format(metric), hint: formatMetric(metric.value, metric.unit) }]
    : []
}))
</script>

<template>
  <SceneDataCard :title="labels.pitchData" :items="items" :narrow="narrow" test-id="player-scene-pitch-data" />
</template>
