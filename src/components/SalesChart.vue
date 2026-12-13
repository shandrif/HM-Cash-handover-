<script setup lang="ts">
// Main chart: sales stacked by how they were paid, with the cash variance mirrored below
// the axis. Cash carries the accent because cash is what this tool watches.
import { computed, ref } from "vue";
import { useElementSize } from "@vueuse/core";
import { settings } from "@/lib/api";
import { money, signed } from "@/lib/format";

export interface ChartItem { key: string; label: string; sub?: string; net: number; cash: number; card: number; other: number; cashDiff: number }
const props = defineProps<{ items: ChartItem[] }>();

const el = ref<HTMLDivElement>();
const { width } = useElementSize(el);
const H = 300, VAR_H = 56, PAD_L = 44, PAD_B = 22, GAP_AXIS = 10;
const topH = H - VAR_H - PAD_B - GAP_AXIS;

const max = computed(() => {
  const m = Math.max(1, ...props.items.map((d) => d.cash + d.card + d.other));
  const step = 10 ** Math.floor(Math.log10(m));
  return Math.ceil(m / step / 2) * step * 2 || 1;
});
const varMax = computed(() => Math.max(settings.value.tolerance * 3, 1, ...props.items.map((d) => Math.abs(d.cashDiff))));
const ticks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((f) => f * max.value));
const slot = computed(() => (width.value - PAD_L) / Math.max(1, props.items.length));
const barW = computed(() => Math.max(4, Math.min(40, slot.value * 0.62)));
const y = (v: number) => topH - (v / max.value) * topH;
const varMid = topH + GAP_AXIS + VAR_H / 2;
const vy = (v: number) => (Math.abs(v) / varMax.value) * (VAR_H / 2);

const hover = ref<number | null>(null);
const active = computed(() => (hover.value != null ? props.items[hover.value] : null));
const k = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v)));
const showLabel = (i: number) => {
  const every = Math.ceil(props.items.length / Math.max(1, Math.floor((width.value - PAD_L) / 56)));
  return i % every === 0 || i === props.items.length - 1;
};
function onMove(e: PointerEvent) {
  const x = e.offsetX - PAD_L;
  const i = Math.floor(x / slot.value);
  hover.value = i >= 0 && i < props.items.length ? i : null;
}
</script>

<template>
  <div class="relative">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-secondary">
      <span class="flex items-center gap-1.5"><span class="size-2 rounded-[3px] bg-accent" />Cash</span>
      <span class="flex items-center gap-1.5"><span class="size-2 rounded-[3px] bg-[#cdc2b2]" />Card machines</span>
      <span class="flex items-center gap-1.5"><span class="size-2 rounded-[3px] bg-[#e7dfd2]" />Apps and delivery</span>
      <span class="flex items-center gap-1.5 sm:ml-auto"><span class="h-2 w-0.5 bg-negative" />Cash variance, below the line</span>
    </div>

    <div ref="el" class="relative mt-4 h-[300px] w-full touch-pan-y" @pointermove="onMove" @pointerleave="hover = null">
      <svg v-if="width" :width="width" :height="H" class="block overflow-visible">
        <!-- grid -->
        <g v-for="t in ticks" :key="t">
          <line :x1="PAD_L" :x2="width" :y1="y(t)" :y2="y(t)" stroke="var(--line)" />
          <text :x="PAD_L - 10" :y="y(t) + 4" text-anchor="end" class="fill-muted font-mono text-[11px]">{{ k(t) }}</text>
        </g>
        <line :x1="PAD_L" :x2="width" :y1="varMid" :y2="varMid" stroke="var(--line-strong)" stroke-dasharray="2 3" />
        <text :x="PAD_L - 10" :y="varMid + 4" text-anchor="end" class="fill-muted font-mono text-[11px]">±0</text>

        <g v-for="(d, i) in items" :key="d.key" :opacity="hover == null || hover === i ? 1 : 0.45" class="transition-opacity duration-150">
          <rect v-if="hover === i" :x="PAD_L + i * slot" :y="0" :width="slot" :height="H - PAD_B" fill="var(--foreground)" opacity="0.035" rx="6" />
          <!-- stacked: cash at the base so its trend reads clearly -->
          <rect :x="PAD_L + i * slot + (slot - barW) / 2" :width="barW" :y="y(d.cash)" :height="Math.max(0, topH - y(d.cash))" rx="3" fill="var(--accent)" />
          <rect :x="PAD_L + i * slot + (slot - barW) / 2" :width="barW" :y="y(d.cash + d.card)" :height="Math.max(0, y(d.cash) - y(d.cash + d.card) - 1.5)" rx="3" fill="#cdc2b2" />
          <rect :x="PAD_L + i * slot + (slot - barW) / 2" :width="barW" :y="y(d.cash + d.card + d.other)" :height="Math.max(0, y(d.cash + d.card) - y(d.cash + d.card + d.other) - 1.5)" rx="3" fill="#e7dfd2" />
          <!-- variance lane -->
          <rect
            :x="PAD_L + i * slot + slot / 2 - 1.5" width="3" rx="1.5"
            :y="d.cashDiff < 0 ? varMid : varMid - vy(d.cashDiff)"
            :height="Math.max(1.5, vy(d.cashDiff))"
            :fill="Math.abs(d.cashDiff) <= settings.tolerance ? 'var(--muted)' : d.cashDiff < 0 ? 'var(--negative)' : 'var(--warning)'"
          />
          <text v-if="showLabel(i)" :x="PAD_L + i * slot + slot / 2" :y="H - 4" text-anchor="middle" class="fill-muted font-mono text-[11px]">{{ d.label }}</text>
        </g>
      </svg>

      <!-- tooltip -->
      <div v-if="active && hover != null"
        class="pointer-events-none absolute top-0 z-10 w-52 rounded-xl border border-line bg-card p-3 text-[13px] shadow-[0_8px_24px_rgba(31,27,22,0.1)]"
        :style="{ left: `${Math.min(Math.max(0, PAD_L + hover * slot + slot / 2 - 104), width - 208)}px` }">
        <div class="font-medium">{{ active.sub ?? active.label }}</div>
        <dl class="num mt-2 space-y-1">
          <div class="flex justify-between"><dt class="font-sans text-secondary">Net sales</dt><dd>{{ money(active.net) }}</dd></div>
          <div class="flex justify-between"><dt class="font-sans text-secondary">Cash</dt><dd>{{ money(active.cash) }}</dd></div>
          <div class="flex justify-between"><dt class="font-sans text-secondary">Card machines</dt><dd>{{ money(active.card) }}</dd></div>
          <div class="flex justify-between"><dt class="font-sans text-secondary">Apps and delivery</dt><dd>{{ money(active.other) }}</dd></div>
          <div class="flex justify-between border-t border-line pt-1"><dt class="font-sans text-secondary">Cash variance</dt>
            <dd :class="Math.abs(active.cashDiff) <= settings.tolerance ? '' : active.cashDiff < 0 ? 'text-negative' : 'text-warning'">{{ signed(active.cashDiff) }}</dd></div>
        </dl>
      </div>
    </div>
  </div>
</template>
