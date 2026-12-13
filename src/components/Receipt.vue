<script setup lang="ts">
import { computed } from "vue";
import type { ShiftTotals, Flag } from "@shared/recon";
import { settings } from "@/lib/api";
import { money, signed } from "@/lib/format";
import { cn } from "@/lib/utils";
import NumberTicker from "./inspira/NumberTicker.vue";

const props = defineProps<{
  totals: ShiftTotals;
  title: string;
  subtitle: string;
  flags?: Flag[];
  notes?: string;
  footer?: string;
  class?: string;
  /** night shift: the full-day figures it was entered as, and the morning they're compared with */
  day?: ShiftTotals | null;
  morning?: ShiftTotals | null;
}>();

const cashState = computed(() =>
  Math.abs(props.totals.cashDiff) <= settings.value.tolerance ? "ok" : props.totals.cashDiff < 0 ? "short" : "over");
const cardOk = computed(() => Math.abs(props.totals.cardDiff) <= settings.value.tolerance);
const tone = { ok: "text-accent", short: "text-negative", over: "text-warning" } as const;
const stateText = computed(() => ({
  ok: "Balanced",
  short: "Cash short",
  over: "Cash over",
})[cashState.value]);
</script>

<template>
  <div :class="cn('relative', props.class)">
    <div class="torn rounded-t-[14px] bg-paper px-5 pt-5 shadow-[0_1px_2px_rgba(31,27,22,0.06),0_12px_32px_-12px_rgba(31,27,22,0.18)] ring-1 ring-black/[0.04]">
      <div class="flex items-start justify-between gap-3">
        <div>
          <div class="text-[15px] font-semibold">{{ title }}</div>
          <div class="text-[13px] text-secondary">{{ subtitle }}</div>
        </div>
        <span class="mt-1 h-1.5 w-10 rounded-full bg-tan" aria-hidden="true" />
      </div>

      <dl v-if="day" class="num mt-5 space-y-2 rounded-lg bg-background/70 px-3 py-2.5 text-[13px] ring-1 ring-line">
        <div class="flex justify-between"><dt class="text-secondary">Full-day net sales</dt><dd>{{ money(day.net) }}</dd></div>
        <div class="flex justify-between text-secondary"><dt>− Morning shift</dt><dd>{{ money(morning?.net ?? 0) }}</dd></div>
        <div v-if="!morning" class="font-sans text-xs text-warning">No morning handover yet, so this is the full day</div>
      </dl>

      <dl class="num mt-5 space-y-2 text-[13px]">
        <div class="flex justify-between"><dt class="text-secondary">{{ day ? "Night net sales" : "Net sales" }}</dt><dd>{{ money(totals.net) }}</dd></div>
        <div class="flex justify-between text-secondary"><dt>− Delivery apps</dt><dd>{{ money(totals.delivery) }}</dd></div>
        <div class="flex justify-between text-secondary"><dt>− App payments</dt><dd>{{ money(totals.app) }}</dd></div>
        <div class="flex justify-between text-secondary"><dt>− Card machines</dt><dd>{{ money(totals.terminal) }}</dd></div>
        <div class="flex justify-between border-t border-dashed border-line-strong pt-2"><dt>Expected cash</dt><dd>{{ money(totals.expectedCash) }}</dd></div>
        <div class="flex justify-between"><dt>Counted cash</dt><dd>{{ money(totals.cash) }}</dd></div>
      </dl>

      <div class="mt-4 border-t border-dashed border-line-strong pt-4">
        <div class="flex items-baseline justify-between gap-3">
          <span :class="cn('text-sm font-medium transition-colors', tone[cashState])">{{ stateText }}</span>
          <span :class="cn('flex items-baseline gap-1 transition-colors', tone[cashState])">
            <span class="num text-[28px] leading-none font-medium">{{ totals.cashDiff < 0 ? "−" : totals.cashDiff > 0 ? "+" : "" }}<NumberTicker :value="Math.abs(totals.cashDiff)" :duration="400" class="num" /></span>
            <span class="num text-xs">SAR</span>
          </span>
        </div>
        <div class="mt-1 text-right text-xs text-muted">Within ±{{ settings.tolerance }} SAR counts as balanced</div>
      </div>

      <dl class="num mt-4 space-y-2 border-t border-dashed border-line-strong pt-4 text-[13px]">
        <div class="flex justify-between text-secondary"><dt>Card machines</dt><dd>{{ money(totals.terminal) }}</dd></div>
        <div class="flex justify-between text-secondary"><dt>POS card total</dt><dd>{{ money(totals.posCard) }}</dd></div>
        <div class="flex justify-between">
          <dt>Card variance</dt>
          <dd :class="cardOk ? 'text-accent' : 'text-negative'">{{ signed(totals.cardDiff) }}</dd>
        </div>
      </dl>

      <ul v-if="flags?.length" class="mt-4 space-y-1.5 border-t border-dashed border-line-strong pt-4">
        <li v-for="f in flags" :key="f.kind" class="flex items-start gap-2 text-[13px]">
          <span :class="cn('mt-1.5 size-1.5 shrink-0 rounded-full', f.severity === 'high' ? 'bg-negative' : 'bg-warning')" />
          <span><span class="font-medium">{{ f.label }}</span> <span class="text-secondary">· {{ f.detail }}</span></span>
        </li>
      </ul>

      <p v-if="notes" class="mt-4 border-t border-dashed border-line-strong pt-4 text-[13px] text-secondary">“{{ notes }}”</p>
      <p v-if="footer" class="num mt-4 text-center text-[11px] text-muted">{{ footer }}</p>
    </div>
  </div>
</template>
