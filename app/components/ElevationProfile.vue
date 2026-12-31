<script setup lang="ts">
// Height along the route, filled by slope; hover for the numbers
import { GRADE_BANDS, gradeRuns, valueAt, type Course } from '~/lib/course'

const props = defineProps<{ course: Course; at?: number; legend?: boolean }>()
const emit = defineEmits<{ hover: [metres: number | undefined] }>()

const W = 1000
const H = 100
const TOP = 12
const range = computed(() => {
  let lo = Infinity
  let hi = -Infinity
  for (const e of props.course.ele) {
    lo = Math.min(lo, e)
    hi = Math.max(hi, e)
  }
  // At least 50 m of scale, so a flat route looks flat
  return { lo, hi, top: Math.max(hi, lo + 50) }
})
const xOf = (s: number) => (s / props.course.length) * W
const yOf = (e: number) => H - 4 - ((e - range.value.lo) / (range.value.top - range.value.lo)) * (H - 4 - TOP)

const shape = computed(() => {
  const c = props.course
  const stride = Math.max(1, Math.floor(c.ele.length / 1500))
  const line = (from: number, to: number) => {
    let d = ''
    for (let i = from; ; i = Math.min(to, i + stride)) {
      d += `${d ? 'L' : 'M'}${xOf(i * c.step).toFixed(1)},${yOf(c.ele[i]!).toFixed(1)}`
      if (i === to) return d
    }
  }
  const last = c.ele.length - 1
  return {
    line: line(0, last),
    runs: gradeRuns(c).map((r) => ({ color: r.color, d: `${line(r.from, r.to)}L${xOf(r.to * c.step).toFixed(1)},${H}L${xOf(r.from * c.step).toFixed(1)},${H}Z` })),
  }
})

const hover = ref<number>()
function move(ev: PointerEvent) {
  const box = (ev.currentTarget as Element).getBoundingClientRect()
  hover.value = Math.max(0, Math.min(1, (ev.clientX - box.left) / box.width)) * props.course.length
  emit('hover', hover.value)
}
function leave() {
  hover.value = undefined
  emit('hover', undefined)
}
const tip = computed(() => {
  if (hover.value === undefined) return
  const c = props.course
  return `${(hover.value / 1000).toFixed(1)} km ・ ${valueAt(c, c.ele, hover.value).toFixed(0)} m ・ ${valueAt(c, c.grade, hover.value).toFixed(1)}%`
})
</script>

<template>
  <figure class="profile">
    <div class="plot" @pointermove="move" @pointerleave="leave">
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="`標高プロフィール ${range.lo.toFixed(0)}〜${range.hi.toFixed(0)} m`">
        <path v-for="(r, i) in shape.runs" :key="i" :d="r.d" :fill="r.color" fill-opacity="0.75" />
        <path :d="shape.line" fill="none" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        <rect v-if="at !== undefined" :width="xOf(at)" :height="H" fill="#0b0e20" fill-opacity="0.55" />
      </svg>
      <i v-if="at !== undefined" class="now" :style="{ left: `${(at / course.length) * 100}%` }" />
      <i v-if="hover !== undefined" class="cross" :style="{ left: `${(hover / course.length) * 100}%` }" />
      <span v-if="tip" class="tip" :style="{ left: `${Math.max(14, Math.min(86, (hover! / course.length) * 100))}%` }">{{ tip }}</span>
      <span class="hi">{{ range.hi.toFixed(0) }} m</span>
      <span class="lo">{{ range.lo.toFixed(0) }} m</span>
    </div>
    <figcaption v-if="legend">
      <span v-for="b in GRADE_BANDS" :key="b.label"><i :style="{ background: b.color }" />{{ b.label }}</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.profile { margin: 0; }
.plot { position: relative; height: var(--profile-h, 90px); touch-action: none; }
svg { width: 100%; height: 100%; display: block; border-radius: 8px; }
.now, .cross { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; pointer-events: none; }
.cross { width: 1px; opacity: 0.6; }
.tip { position: absolute; top: -30px; transform: translateX(-50%); white-space: nowrap; background: #0b0e20; border: 1px solid var(--line); border-radius: 6px; padding: 3px 8px; font-size: 12px; pointer-events: none; }
.hi, .lo { position: absolute; left: 6px; font-size: 11px; color: var(--ink-2); text-shadow: 0 0 4px #000; pointer-events: none; }
.hi { top: 2px; }
.lo { bottom: 4px; }
figcaption { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 6px; font-size: 11px; color: var(--ink-2); }
figcaption i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 4px; }
</style>
