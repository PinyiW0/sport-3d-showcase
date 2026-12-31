<script setup lang="ts">
/** 疊在 3D 畫面角落的數據卡外框；數值與文字由呼叫端給 */
export interface SceneDataItem {
  key: string
  label: string
  text: string
  /** 滑鼠停留時顯示的說明或精確值 */
  hint: string
}

defineProps<{
  title: string
  items: readonly SceneDataItem[]
  testId: string
  /** 排成兩欄的窄卡：俯視全場時才不會蓋住球場 */
  narrow?: boolean
}>()
</script>

<template>
  <section
    v-if="items.length > 0"
    class="rounded-lg border-t-2 border-blue-600 bg-neutral-950/75 px-2 py-1.5 text-white @md:px-3 @md:py-2.5 @4xl:px-5 @4xl:py-4"
    :aria-label="title"
    :data-testid="testId"
  >
    <h2 class="mb-0.5 text-xs @md:mb-1.5 font-semibold @4xl:mb-2 @4xl:text-sm">
      {{ title }}
    </h2>
    <dl class="grid gap-x-3 gap-y-0.5 whitespace-nowrap @md:gap-x-4 @md:gap-y-1.5 @4xl:gap-x-6 @4xl:gap-y-3" :class="narrow ? 'grid-cols-2' : 'grid-cols-3'">
      <div v-for="item in items" :key="item.key" class="flex flex-col" :title="item.hint">
        <dt class="text-xs text-neutral-300">
          {{ item.label }}
        </dt>
        <dd class="text-sm font-semibold @md:text-base @4xl:text-xl tabular-nums" :data-testid="`${testId}-${item.key}`">
          {{ item.text }}
        </dd>
      </div>
    </dl>
  </section>
</template>
