<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowDown, ArrowUp, LogOut, RefreshCw } from "lucide-vue-next";
import type { Overview, StoreRow, FlagRow } from "@shared/api";
import { addDays, businessDateNow, TOLERANCE } from "@shared/recon";
import { api, me } from "@/lib/api";
import { dayLabel, money, money0, pct, rangeLabel, SHIFT_LABEL, signed } from "@/lib/format";
import { cn } from "@/lib/utils";
import Logo from "@/components/Logo.vue";
import Segmented from "@/components/Segmented.vue";
import NumberTicker from "@/components/inspira/NumberTicker.vue";
import SalesChart, { type ChartItem } from "@/components/SalesChart.vue";
import StoreDrawer from "@/components/StoreDrawer.vue";
import VarianceChip from "@/components/VarianceChip.vue";

type Period = "today" | "7d" | "30d" | "month";
const period = ref<Period>("7d");
const periods = [
  { value: "today" as const, label: "Today" },
  { value: "7d" as const, label: "7 days" },
  { value: "30d" as const, label: "30 days" },
  { value: "month" as const, label: "This month" },
];

const range = computed(() => {
  const to = businessDateNow();
  const from = period.value === "today" ? to : period.value === "7d" ? addDays(to, -6)
    : period.value === "30d" ? addDays(to, -29) : to.slice(0, 8) + "01";
  return { from, to };
});

const data = ref<Overview | null>(null);
const loading = ref(false);
const error = ref("");
async function load() {
  loading.value = true;
  error.value = "";
  try { data.value = await api<Overview>(`/admin/overview?from=${range.value.from}&to=${range.value.to}`); }
  catch (e: any) { error.value = e.message; }
  finally { loading.value = false; }
}
watch(range, load, { immediate: true });

async function signOut() {
  await api("/logout", { method: "POST" }).catch(() => {});
  me.value = null;
}

// ---- figures --------------------------------------------------------------
const t = computed(() => data.value?.totals);
const netChange = computed(() => {
  const p = data.value?.previous.net ?? 0;
  return p > 0 && t.value ? (t.value.net - p) / p : null;
});
const missing = computed(() => data.value?.flags.filter((f) => f.flag.kind === "missing").length ?? 0);
const shortShifts = computed(() => data.value?.flags.filter((f) => f.flag.kind === "cash_short" || f.flag.kind === "linked").length ?? 0);

const chartItems = computed<ChartItem[]>(() => {
  if (!data.value) return [];
  if (period.value === "today") {
    return [...data.value.stores].sort((a, b) => b.net - a.net).map((s) => ({
      key: String(s.id), label: s.name.replace(/^Al /, ""), sub: s.name, net: s.net, cash: s.cash, card: s.card, other: s.other, cashDiff: s.cashDiff,
    }));
  }
  return data.value.days.map((d) => ({
    key: d.date, label: dayLabel(d.date, { day: "numeric" }), sub: dayLabel(d.date, { weekday: "long", day: "numeric", month: "short" }), ...d,
  }));
});

// ---- review list ----------------------------------------------------------
const showAllFlags = ref(false);
const flags = computed(() => (data.value?.flags ?? []).slice(0, showAllFlags.value ? 200 : 7));

// ---- stores table -----------------------------------------------------------
type SortKey = "name" | "net" | "cash" | "card" | "cashShare" | "cashDiff" | "cardDiff" | "flags";
const sortKey = ref<SortKey>("flags");
const sortDir = ref<1 | -1>(-1);
function sortBy(k: SortKey) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 1 ? -1 : 1;
  // names A→Z, variances most-short first, everything else largest first
  else { sortKey.value = k; sortDir.value = k === "name" || k === "cashDiff" || k === "cardDiff" ? 1 : -1; }
}
const stores = computed(() => {
  const rows = [...(data.value?.stores ?? [])];
  const k = sortKey.value;
  const val = (r: StoreRow) => (k === "flags" ? r.highFlags * 1000 + r.flags : r[k]);
  return rows.sort((a, b) => {
    const x = val(a), y = val(b);
    return (typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number)) * sortDir.value;
  });
});
const columns: { key: SortKey; label: string; cls?: string }[] = [
  { key: "name", label: "Store" },
  { key: "net", label: "Net sales", cls: "text-right" },
  { key: "cash", label: "Cash", cls: "text-right" },
  { key: "card", label: "Card machines", cls: "text-right" },
  { key: "cashShare", label: "Cash share", cls: "text-right" },
  { key: "cashDiff", label: "Cash variance", cls: "text-right" },
  { key: "cardDiff", label: "Card variance", cls: "text-right" },
  { key: "flags", label: "To review", cls: "text-right" },
];
const statusDot = {
  done: "bg-accent", late: "bg-warning", pending: "bg-transparent ring-1 ring-inset ring-line-strong", missing: "bg-negative",
} as const;
const statusText = { done: "Submitted", late: "Submitted late", pending: "Not due yet", missing: "Missing" } as const;

// ---- drawer ---------------------------------------------------------------
const drawerStore = ref<number | null>(null);
const drawerSubmission = ref<number | null>(null);
function openStore(id: number, submissionId: number | null = null) {
  drawerSubmission.value = submissionId;
  drawerStore.value = id;
}
function openFlag(f: FlagRow) { openStore(f.storeId, f.submissionId); }
</script>

<template>
  <div class="min-h-dvh">
    <header class="sticky top-0 z-20 border-b border-line bg-background/90 backdrop-blur">
      <div class="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8">
        <div class="flex items-center gap-6">
          <Logo />
          <span class="hidden text-sm text-secondary sm:inline">Cash handover · Head office</span>
        </div>
        <button class="press flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-secondary hover:bg-raised hover:text-foreground" @click="signOut">
          <LogOut class="size-4" :stroke-width="1.5" /> <span class="hidden sm:inline">Sign out</span>
        </button>
      </div>
    </header>

    <main class="mx-auto max-w-[1440px] px-4 pb-16 sm:px-8">
      <!-- title row -->
      <section class="flex flex-col gap-4 pt-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p class="text-sm text-secondary">
            <template v-if="t">{{ t.shifts }} shifts handed over<span v-if="missing" class="text-negative"> · {{ missing }} missing</span></template><template v-else>&nbsp;</template>
          </p>
          <h1 class="mt-1 text-[28px] leading-tight font-medium tracking-[-0.02em] sm:text-[32px]">{{ rangeLabel(range.from, range.to) }}</h1>
        </div>
        <div class="flex items-center gap-2">
          <button class="press grid size-9 place-items-center rounded-lg text-secondary hover:bg-raised hover:text-foreground" aria-label="Refresh" @click="load">
            <RefreshCw :class="cn('size-4', loading && 'animate-spin')" :stroke-width="1.5" />
          </button>
          <Segmented v-model="period" :options="periods" />
        </div>
      </section>

      <p v-if="error" class="mt-6 rounded-xl bg-negative-soft p-4 text-sm text-negative">{{ error }}</p>

      <!-- stats -->
      <section class="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Net sales</div>
          <div class="mt-3 flex items-baseline gap-1.5"><NumberTicker :value="t?.net ?? 0" :decimal-places="0" class="figure text-[24px] leading-none font-medium sm:text-[30px]" /><span class="num text-xs text-muted">SAR</span></div>
          <div class="mt-3 flex items-center gap-1 text-xs text-secondary">
            <template v-if="netChange != null">
              <component :is="netChange >= 0 ? ArrowUp : ArrowDown" :class="cn('size-3.5', netChange >= 0 ? 'text-positive' : 'text-negative')" :stroke-width="1.5" />
              <span class="num">{{ pct(Math.abs(netChange)) }}</span> vs previous {{ period === "today" ? "day" : "period" }}
            </template>
            <template v-else>&nbsp;</template>
          </div>
        </div>
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Cash counted</div>
          <div class="mt-3 flex items-baseline gap-1.5"><NumberTicker :value="t?.cash ?? 0" :decimal-places="0" class="figure text-[24px] leading-none font-medium sm:text-[30px]" /><span class="num text-xs text-muted">SAR</span></div>
          <div class="mt-3 text-xs text-secondary"><span class="num">{{ t && t.net ? pct(t.cash / t.net) : "–" }}</span> of net sales</div>
        </div>
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Card machines</div>
          <div class="mt-3 flex items-baseline gap-1.5"><NumberTicker :value="t?.card ?? 0" :decimal-places="0" class="figure text-[24px] leading-none font-medium sm:text-[30px]" /><span class="num text-xs text-muted">SAR</span></div>
          <div class="mt-3 text-xs text-secondary">
            <span class="num">{{ t && t.net ? pct(t.card / t.net) : "–" }}</span> of net sales · vs POS <span :class="cn('num', t && Math.abs(t.cardDiff) > TOLERANCE && 'text-negative')">{{ t ? signed(t.cardDiff) : "" }}</span>
          </div>
        </div>
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Net cash variance</div>
          <div :class="cn('mt-3 flex items-baseline gap-1.5', t && t.cashDiff < -TOLERANCE ? 'text-negative' : t && t.cashDiff > TOLERANCE ? 'text-warning' : '')">
            <span class="figure text-[24px] leading-none font-medium sm:text-[30px]">{{ t && t.cashDiff < 0 ? "−" : t && t.cashDiff > 0 ? "+" : "" }}<NumberTicker :value="Math.abs(t?.cashDiff ?? 0)" class="figure" /></span>
            <span class="num text-xs text-muted">SAR</span>
          </div>
          <div class="mt-3 text-xs text-secondary"><span class="num">{{ shortShifts }}</span> {{ shortShifts === 1 ? "shift" : "shifts" }} short beyond ±{{ TOLERANCE }} SAR</div>
        </div>
      </section>

      <!-- chart + review -->
      <section class="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div class="min-w-0 rounded-2xl border border-line bg-card p-4 sm:p-6">
          <div class="flex items-baseline justify-between gap-3">
            <h2 class="font-medium">{{ period === "today" ? "Sales by store" : "Daily sales by payment" }}</h2>
            <span class="num text-xs text-muted">SAR</span>
          </div>
          <SalesChart class="mt-4" :items="chartItems" />
        </div>

        <div class="flex min-w-0 flex-col rounded-2xl border border-line bg-card">
          <div class="flex items-baseline justify-between px-4 pt-4 sm:px-5 sm:pt-5">
            <h2 class="font-medium">Needs review</h2>
            <span class="num text-xs text-muted">{{ data?.flags.length ?? 0 }}</span>
          </div>
          <ul class="mt-2 flex-1 divide-y divide-line">
            <li v-for="(f, i) in flags" :key="i">
              <button class="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-raised/60 sm:px-5" @click="openFlag(f)">
                <span :class="cn('mt-[7px] size-2 shrink-0 rounded-full', f.flag.severity === 'high' ? 'bg-negative' : 'bg-warning')" />
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline justify-between gap-3">
                    <span class="truncate text-sm font-medium">{{ f.flag.label }}</span>
                    <span class="num shrink-0 text-xs text-muted">{{ dayLabel(f.date, { day: "numeric", month: "short" }) }}</span>
                  </span>
                  <span class="mt-0.5 block truncate text-[13px] text-secondary">{{ f.storeName }} · {{ SHIFT_LABEL[f.shift] }} · {{ f.flag.detail }}</span>
                </span>
              </button>
            </li>
            <li v-if="data && !data.flags.length" class="px-5 py-10 text-center text-sm text-secondary">Every shift balanced in this period</li>
          </ul>
          <button v-if="(data?.flags.length ?? 0) > 7" class="border-t border-line px-5 py-3 text-left text-sm text-secondary transition-colors hover:text-foreground" @click="showAllFlags = !showAllFlags">
            {{ showAllFlags ? "Show fewer" : `Show all ${data!.flags.length}` }}
          </button>
        </div>
      </section>

      <!-- stores -->
      <section class="mt-3 rounded-2xl border border-line bg-card">
        <div class="flex items-baseline justify-between px-4 pt-4 sm:px-6 sm:pt-5">
          <h2 class="font-medium">Stores</h2>
          <span class="flex items-center gap-3 text-xs text-secondary">
            Today
            <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-accent" />in</span>
            <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-warning" />late</span>
            <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-negative" />missing</span>
          </span>
        </div>

        <!-- desktop table -->
        <div class="mt-3 hidden overflow-x-auto md:block">
          <table class="w-full min-w-[880px] text-sm">
            <thead>
              <tr class="border-y border-line text-xs text-muted">
                <th v-for="c in columns" :key="c.key" :class="cn('px-3 py-2.5 font-normal first:pl-6 last:pr-6', c.cls ?? 'text-left')">
                  <button :class="cn('inline-flex items-center gap-1 transition-colors hover:text-foreground', sortKey === c.key && 'text-foreground')" @click="sortBy(c.key)">
                    {{ c.label }}
                    <component :is="sortDir === 1 ? ArrowUp : ArrowDown" v-if="sortKey === c.key" class="size-3" :stroke-width="1.5" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              <tr v-for="s in stores" :key="s.id" class="cursor-pointer transition-colors hover:bg-raised/60" @click="openStore(s.id)">
                <td class="py-3 pr-3 pl-6">
                  <span class="flex items-center gap-3">
                    <span class="flex gap-1" :title="`Morning: ${statusText[s.today.morning]} · Night: ${statusText[s.today.night]}`">
                      <span :class="cn('size-2 rounded-full', statusDot[s.today.morning])" />
                      <span :class="cn('size-2 rounded-full', statusDot[s.today.night])" />
                    </span>
                    <span>
                      <span class="font-medium">{{ s.name }}</span>
                      <span class="ml-2 text-xs text-muted">{{ s.city }}</span>
                    </span>
                  </span>
                </td>
                <td class="num px-3 text-right">{{ money0(s.net) }}</td>
                <td class="num px-3 text-right text-secondary">{{ money0(s.cash) }}</td>
                <td class="num px-3 text-right text-secondary">{{ money0(s.card) }}</td>
                <td class="num px-3 text-right text-secondary">{{ pct(s.cashShare) }}</td>
                <td class="px-3 text-right"><VarianceChip :value="s.cashDiff" /></td>
                <td class="px-3 text-right"><VarianceChip :value="s.cardDiff" /></td>
                <td class="num py-3 pr-6 pl-3 text-right">
                  <span v-if="s.flags" :class="cn('inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs', s.highFlags ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning')">{{ s.flags }}</span>
                  <span v-else class="text-xs text-muted">–</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- mobile list -->
        <ul class="mt-3 divide-y divide-line border-t border-line md:hidden">
          <li v-for="s in stores" :key="s.id">
            <button class="w-full px-4 py-3 text-left" @click="openStore(s.id)">
              <span class="flex items-center justify-between gap-3">
                <span class="flex items-center gap-2.5">
                  <span class="flex gap-1">
                    <span :class="cn('size-2 rounded-full', statusDot[s.today.morning])" />
                    <span :class="cn('size-2 rounded-full', statusDot[s.today.night])" />
                  </span>
                  <span class="font-medium">{{ s.name }}</span>
                </span>
                <span class="num text-sm">{{ money0(s.net) }}</span>
              </span>
              <span class="mt-2 flex items-center justify-between gap-2 text-xs text-secondary">
                <span class="num">Cash {{ pct(s.cashShare) }}</span>
                <span class="flex items-center gap-1.5">
                  <VarianceChip :value="s.cashDiff" />
                  <span v-if="s.flags" :class="cn('num inline-flex h-6 items-center rounded-md px-1.5', s.highFlags ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning')">{{ s.flags }} to review</span>
                </span>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <p class="mt-6 text-xs text-muted">
        Expected cash = net sales − delivery apps − app payments − card machines. Balanced within ±{{ TOLERANCE }} SAR.
        Card variance compares the machines' settlement with the POS card total.
      </p>
    </main>

    <StoreDrawer :store-id="drawerStore" :open-submission="drawerSubmission" :from="range.from" :to="range.to" @close="drawerStore = null" />
  </div>
</template>
