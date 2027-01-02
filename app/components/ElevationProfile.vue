<script setup lang="ts">
// Height along the route, filled by slope; hover for the numbers. Over it, on the ride, something that was measured
import { GRADE_BANDS, gradeRuns, valueAt, type Course } from '~/lib/course'

const props = defineProps<{ course: Course; at?: number; legend?: boolean; /** What a click does, if anything */ action?: string; trace?: { label: string; color: string; points: [number, number][]; text: string } }>()
const emit = defineEmits<{ hover: [metres: number | undefined]; pick: [metres: number] }>()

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

const measured = computed(() => props.trace?.points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * W).toFixed(1)},${(H - 10 - y * (H - 20)).toFixed(1)}`).join(''))

const hover = ref<number>()
function move(ev: PointerEvent) {
  const box = (ev.currentTarget as Element).getBoundingClientRect()
  hover.value = Math.max(0, Math.min(1, (ev.clientX - box.left) / box.width)) * props.course.length
  emit('hover', hover.value)
}
function pick(ev: MouseEvent) {
  if (!props.action) return
  const box = (ev.currentTarget as Element).getBoundingClientRect()
  emit('pick', Math.max(0, Math.min(1, (ev.clientX - box.left) / box.width)) * props.course.length)
}
function leave() {
  hover.value = undefined
  emit('hover', undefined)
}
const tip = computed(() => {
  if (hover.value === undefined) return
  const c = props.course
  return `${(hover.value / 1000).toFixed(1)} km ・ ${valueAt(c, c.ele, hover.value).toFixed(0)} m ・ ${valueAt(c, c.grade, hover.value).toFixed(1)}%${props.action ? ` ・ ${props.action}` : ''}`
})
</script>

<template>
  <figure class="profile">
    <div class="plot" :class="{ pick: action }" @click="pick" @pointermove="move" @pointerleave="leave">
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="`標高プロフィール ${range.lo.toFixed(0)}〜${range.hi.toFixed(0)} m`">
        <path v-for="(r, i) in shape.runs" :key="i" :d="r.d" :fill="r.color" fill-opacity="0.75" />
        <path :d="shape.line" fill="none" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        <rect v-if="at !== undefined" :width="xOf(at)" :height="H" fill="#0b0e20" fill-opacity="0.55" />
      </svg>
      <Transition name="trace">
        <svg v-if="trace" :key="trace.label" class="over" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
          <path :d="measured" class="casing" />
          <path :d="measured" :stroke="trace.color" />
        </svg>
      </Transition>
      <i v-if="at !== undefined" class="now" :style="{ left: `${(at / course.length) * 100}%` }" />
      <i v-if="hover !== undefined" class="cross" :style="{ left: `${(hover / course.length) * 100}%` }" />
      <span v-if="tip" class="tip" :style="{ left: `${Math.max(14, Math.min(86, (hover! / course.length) * 100))}%` }">{{ tip }}</span>
      <span v-if="trace" class="name"><i :style="{ background: trace.color }" />{{ trace.label }}<small>{{ trace.text }}</small></span>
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
.pick { cursor: pointer; }
svg { width: 100%; height: 100%; display: block; border-radius: 8px; }
.now, .cross { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; pointer-events: none; }
.cross { width: 1px; opacity: 0.6; }
.tip { position: absolute; top: -30px; transform: translateX(-50%); white-space: nowrap; background: #0b0e20; border: 1px solid var(--line); border-radius: 6px; padding: 3px 8px; font-size: 12px; pointer-events: none; }
.hi, .lo { position: absolute; left: 6px; font-size: 11px; color: var(--ink-2); text-shadow: 0 0 4px #000; pointer-events: none; }
.over { position: absolute; inset: 0; pointer-events: none; }
.over path { fill: none; stroke-width: 2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.over .casing { stroke: #0b0e20; stroke-width: 5; stroke-opacity: 0.7; }
.trace-enter-active, .trace-leave-active { transition: opacity 0.8s; }
.trace-enter-from, .trace-leave-to { opacity: 0; }
.name { position: absolute; top: 2px; right: 6px; display: flex; gap: 6px; align-items: center; padding: 0 8px; border-radius: 6px; background: rgb(11 14 32 / 72%); font-size: 12px; font-weight: 600; pointer-events: none; }
.name i { width: 14px; height: 3px; border-radius: 2px; }
.name small { color: var(--ink-2); font-weight: 400; font-variant-numeric: tabular-nums; }
.hi { top: 2px; }
.lo { bottom: 4px; }
figcaption { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 6px; font-size: 11px; color: var(--ink-2); }
figcaption i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 4px; }
</style>
