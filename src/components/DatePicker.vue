<script setup lang="ts">
// Calendar for the business day on screen: one day by default, or a from–to range.
// Weeks start on Sunday. Days after today can't be picked.
import { computed, nextTick, ref, watch } from "vue";
import { onClickOutside, onKeyStroke } from "@vueuse/core";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-vue-next";
import { addDays } from "@shared/recon";
import { dayLabel, rangeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import Segmented from "./Segmented.vue";

const props = defineProps<{ from: string; to: string; today: string; presets: { value: string; label: string }[]; preset: string }>();
const emit = defineEmits<{ pick: [from: string, to: string]; preset: [value: string] }>();

/** The longest range the overview can show, in days */
const MAX_DAYS = 366;

const root = ref<HTMLElement>();
const grid = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);
const mode = ref<"day" | "range">("day");
const modes = [{ value: "day" as const, label: "One day" }, { value: "range" as const, label: "Date range" }];
const month = ref(""); // first day of the month on screen
const start = ref<string | null>(null); // first end of a range being picked
const hover = ref<string | null>(null);
watch(mode, () => { start.value = hover.value = null; });

const monthOf = (d: string) => d.slice(0, 8) + "01";
const shiftMonth = (first: string, by: number) => monthOf(addDays(first, by > 0 ? 31 : -1));

function toggle() {
  open.value = !open.value;
  if (!open.value) return;
  mode.value = props.from === props.to ? "day" : "range";
  start.value = hover.value = null;
  month.value = monthOf(props.to);
}
function close() {
  open.value = false;
  trigger.value?.focus();
}
onClickOutside(root, () => { open.value = false; });
onKeyStroke("Escape", () => open.value && close());

const days = computed(() => {
  const first = month.value;
  const blanks = new Date(first + "T00:00:00Z").getUTCDay();
  const out: (string | null)[] = Array(blanks).fill(null);
  for (let d = first; monthOf(d) === first; d = addDays(d, 1)) out.push(d);
  return out;
});

const shown = computed(() => {
  if (!start.value) return { from: props.from, to: props.to };
  const end = hover.value ?? start.value;
  return start.value <= end ? { from: start.value, to: end } : { from: end, to: start.value };
});
const disabled = (d: string) => d > props.today || (start.value !== null &&
  (d > addDays(start.value, MAX_DAYS - 1) || d < addDays(start.value, 1 - MAX_DAYS)));

function pick(d: string) {
  if (mode.value === "range" && !start.value) { start.value = d; return; }
  const a = start.value ?? d;
  emit("pick", a <= d ? a : d, a <= d ? d : a);
  close();
}
function pickPreset(value: string) {
  emit("preset", value);
  close();
}

/** Previous or next day; a range moves by its own length */
const length = computed(() => Math.round((Date.parse(props.to) - Date.parse(props.from)) / 86400_000) + 1);
function step(by: 1 | -1) {
  const to = addDays(props.to, by * length.value);
  const end = to > props.today ? props.today : to;
  emit("pick", addDays(end, 1 - length.value), end);
}

const KEYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
async function onKey(e: KeyboardEvent, d: string) {
  if (!KEYS[e.key]) return;
  e.preventDefault();
  const next = addDays(d, KEYS[e.key]);
  if (disabled(next)) return;
  month.value = monthOf(next);
  await nextTick();
  grid.value?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus();
}

const navCls = "press grid size-9 shrink-0 place-items-center rounded-lg text-secondary hover:bg-raised hover:text-foreground disabled:pointer-events-none disabled:opacity-35";
</script>

<template>
  <div ref="root" class="relative flex items-center gap-0.5">
    <button type="button" :class="navCls" :aria-label="length === 1 ? 'Previous day' : `Previous ${length} days`" @click="step(-1)"><ChevronLeft class="size-4" :stroke-width="1.5" /></button>
    <button ref="trigger" type="button" aria-haspopup="dialog" :aria-expanded="open"
      :class="cn('press flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium whitespace-nowrap', open ? 'border-accent' : 'border-line-strong')" @click="toggle">
      <Calendar class="size-4 text-secondary" :stroke-width="1.5" />
      {{ from === to ? dayLabel(from, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : rangeLabel(from, to) }}
    </button>
    <button type="button" :class="navCls" :disabled="to >= today" :aria-label="length === 1 ? 'Next day' : `Next ${length} days`" @click="step(1)"><ChevronRight class="size-4" :stroke-width="1.5" /></button>

    <div v-if="open" role="dialog" aria-label="Choose dates"
      class="absolute top-full left-0 z-30 mt-2 w-[316px] rounded-2xl border border-line bg-card p-4 shadow-[0_12px_32px_rgba(31,27,22,0.14)] sm:right-0 sm:left-auto">
      <Segmented v-model="mode" :options="modes" size="sm" class="flex w-full *:flex-1" />

      <div class="mt-3 flex items-center justify-between">
        <button type="button" :class="navCls" aria-label="Previous month" @click="month = shiftMonth(month, -1)"><ChevronLeft class="size-4" :stroke-width="1.5" /></button>
        <span class="text-sm font-medium" aria-live="polite">{{ dayLabel(month, { month: "long", year: "numeric" }) }}</span>
        <button type="button" :class="navCls" aria-label="Next month" :disabled="shiftMonth(month, 1) > today" @click="month = shiftMonth(month, 1)"><ChevronRight class="size-4" :stroke-width="1.5" /></button>
      </div>

      <div class="mt-1 grid grid-cols-7 text-center text-xs text-muted" aria-hidden="true">
        <span v-for="w in ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']" :key="w" class="py-1.5">{{ w }}</span>
      </div>
      <div ref="grid" class="grid grid-cols-7 gap-y-0.5" @pointerleave="hover = null">
        <template v-for="(d, i) in days" :key="d ?? `blank-${i}`">
          <span v-if="!d" />
          <button v-else type="button" :data-date="d" :disabled="disabled(d)"
            :aria-label="dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })"
            :aria-pressed="d >= shown.from && d <= shown.to" :aria-current="d === today ? 'date' : undefined"
            :class="cn('figure relative h-10 text-sm transition-colors disabled:text-muted/45',
              d === shown.from || d === shown.to ? 'bg-accent font-medium text-card'
                : d > shown.from && d < shown.to ? 'bg-accent-soft text-accent' : 'rounded-lg enabled:hover:bg-raised',
              d === shown.from && 'rounded-l-lg', d === shown.to && 'rounded-r-lg')"
            @click="pick(d)" @pointerenter="hover = d" @focus="hover = d" @keydown="onKey($event, d)">
            {{ Number(d.slice(8)) }}
            <span v-if="d === today" class="absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current" />
          </button>
        </template>
      </div>
      <p v-if="mode === 'range'" class="mt-2 text-xs text-secondary" aria-live="polite">
        {{ start ? `${dayLabel(start)} picked. Now pick the other end` : "Pick the first day" }}
      </p>

      <div class="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
        <button v-for="p in presets" :key="p.value" type="button" :aria-pressed="preset === p.value"
          :class="cn('press h-8 rounded-lg px-2.5 text-[13px]', preset === p.value ? 'bg-accent-soft font-medium text-accent' : 'bg-raised text-secondary hover:text-foreground')"
          @click="pickPreset(p.value)">{{ p.label }}</button>
      </div>
    </div>
  </div>
</template>
