<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowDown, ArrowUp, RefreshCw, Search, X } from "lucide-vue-next";
import type { FlagRow, Overview, StoreOps, StoreRow } from "@shared/api";
import { addDays, businessDateNow } from "@shared/recon";
import { api, settings } from "@/lib/api";
import { dayLabel, money0, pct, rangeLabel, SHIFT_LABEL, signed } from "@/lib/format";
import { cn } from "@/lib/utils";
import AdminHeader from "@/components/AdminHeader.vue";
import DatePicker from "@/components/DatePicker.vue";
import Segmented from "@/components/Segmented.vue";
import NumberTicker from "@/components/inspira/NumberTicker.vue";
import BlurReveal from "@/components/inspira/BlurReveal.vue";
import SalesChart, { type ChartItem } from "@/components/SalesChart.vue";
import StoreDrawer from "@/components/StoreDrawer.vue";
import VarianceChip from "@/components/VarianceChip.vue";

const route = useRoute();
const router = useRouter();

// ---- period and ops-structure filters (kept in the URL so a view can be shared) ----
type Period = "today" | "yesterday" | "7d" | "30d" | "month";
type Dim = "region" | "rom" | "areaManager" | "city";
type GroupBy = "store" | Dim;

const q = (k: string) => (typeof route.query[k] === "string" ? (route.query[k] as string) : "");
// the test store is never mixed into the real figures: it can only be looked at on its own
const testView = ref(q("test") === "1");
// dates picked on the calendar; null while a preset such as "Last 7 days" is on
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && s <= businessDateNow();
const picked = ref<{ from: string; to: string } | null>(
  isDay(q("from")) && isDay(q("to")) && q("from") <= q("to") ? { from: q("from"), to: q("to") } : null);
const period = ref<Period>((["today", "yesterday", "7d", "30d", "month"].includes(q("period")) ? q("period") : "7d") as Period);
const filters = ref<Record<Dim, string>>({ region: q("region"), rom: q("rom"), areaManager: q("am"), city: q("city") });
const groupBy = ref<GroupBy>((["store", "region", "rom", "areaManager", "city"].includes(q("group")) ? q("group") : "store") as GroupBy);
const search = ref("");

const periods = [
  { value: "today" as const, label: "Today" },
  { value: "yesterday" as const, label: "Yesterday" },
  { value: "7d" as const, label: "Last 7 days" },
  { value: "30d" as const, label: "Last 30 days" },
  { value: "month" as const, label: "This month" },
];
const dims: { key: Dim; label: string; plural: string }[] = [
  { key: "region", label: "Region", plural: "regions" },
  { key: "rom", label: "Regional ops manager", plural: "ROMs" },
  { key: "areaManager", label: "Area manager", plural: "area managers" },
  { key: "city", label: "City", plural: "cities" },
];
const groupOptions = [
  { value: "store" as const, label: "Store" },
  { value: "areaManager" as const, label: "Area manager" },
  { value: "rom" as const, label: "ROM" },
  { value: "city" as const, label: "City" },
  { value: "region" as const, label: "Region" },
];

const range = computed(() => {
  if (picked.value) return picked.value;
  const to = businessDateNow();
  if (period.value === "yesterday") return { from: addDays(to, -1), to: addDays(to, -1) };
  const from = period.value === "today" ? to : period.value === "7d" ? addDays(to, -6)
    : period.value === "30d" ? addDays(to, -29) : to.slice(0, 8) + "01";
  return { from, to };
});
const oneDay = computed(() => range.value.from === range.value.to);
/** The day the morning/night dots are for: the last day on screen */
const statusDay = computed(() => range.value.to === businessDateNow() ? "today" : dayLabel(range.value.to, { day: "numeric", month: "short" }));
function pickPreset(value: string) {
  picked.value = null;
  period.value = value as Period;
}

const data = ref<Overview | null>(null);
const loading = ref(false);
const error = ref("");
let latest = 0; // stepping through days quickly: only the last request may fill the page
async function load() {
  const mine = ++latest;
  loading.value = true;
  error.value = "";
  const p = new URLSearchParams({ from: range.value.from, to: range.value.to });
  if (testView.value) p.set("test", "1");
  const f = filters.value;
  if (f.region) p.set("region", f.region);
  if (f.rom) p.set("rom", f.rom);
  if (f.areaManager) p.set("am", f.areaManager);
  if (f.city) p.set("city", f.city);
  try {
    const res = await api<Overview>(`/admin/overview?${p}`);
    if (mine === latest) data.value = res;
  }
  catch (e: any) { if (mine === latest) error.value = e.message; }
  finally { if (mine === latest) loading.value = false; }
}
watch([range, filters, testView], load, { immediate: true, deep: true });
watch([picked, period, filters, groupBy, testView], () => {
  const f = filters.value;
  router.replace({ query: Object.fromEntries(Object.entries({
    from: picked.value?.from, to: picked.value?.to,
    period: picked.value || period.value === "7d" ? "" : period.value, group: groupBy.value === "store" ? "" : groupBy.value,
    region: f.region, rom: f.rom, am: f.areaManager, city: f.city, test: testView.value ? "1" : "",
  }).filter(([, v]) => v)) });
}, { deep: true });

/** Options for each filter, narrowed by the other filters so they never lead to an empty view */
function optionsFor(dim: Dim) {
  const rows = (data.value?.structure ?? []).filter((s) =>
    dims.every(({ key }) => key === dim || !filters.value[key] || s[key as keyof StoreOps] === filters.value[key]));
  return [...new Set(rows.map((s) => s[dim]).filter(Boolean))].sort();
}
const activeFilters = computed(() => dims.filter((d) => filters.value[d.key]));
const clearFilters = () => { filters.value = { region: "", rom: "", areaManager: "", city: "" }; };

// ---- figures ------------------------------------------------------------------
const t = computed(() => data.value?.totals);
const netChange = computed(() => {
  const p = data.value?.previous.net ?? 0;
  return p > 0 && t.value ? (t.value.net - p) / p : null;
});
const missing = computed(() => data.value?.flags.filter((f) => f.flag.kind === "missing").length ?? 0);
const shortShifts = computed(() => data.value?.flags.filter((f) => f.flag.kind === "cash_short").length ?? 0);

// ---- rows: stores, or stores rolled up by the chosen dimension ---------------------
interface Row extends Omit<StoreRow, "today" | "id" | "code"> {
  key: string; id: number | null; code: string; stores: number; missingToday: number; today: StoreRow["today"] | null;
}
const rows = computed<Row[]>(() => {
  const stores = data.value?.stores ?? [];
  if (groupBy.value === "store") {
    return stores.map((s) => ({ ...s, key: String(s.id), stores: 1, missingToday: Object.values(s.today).filter((x) => x === "missing").length }));
  }
  const dim = groupBy.value;
  const groups = new Map<string, StoreRow[]>();
  for (const s of stores) groups.set(s[dim] || "Unassigned", [...(groups.get(s[dim] || "Unassigned") ?? []), s]);
  return [...groups.entries()].map(([name, list]) => {
    const sum = (k: "net" | "cash" | "card" | "online" | "cashDiff" | "flags" | "highFlags" | "shifts") =>
      Math.round(list.reduce((a, s) => a + s[k], 0) * 100) / 100;
    const first = list[0];
    return {
      key: name, id: null, code: "", name, stores: list.length,
      region: dim === "region" ? name : new Set(list.map((s) => s.region)).size === 1 ? first.region : "",
      rom: dim === "rom" ? name : new Set(list.map((s) => s.rom)).size === 1 ? first.rom : "",
      areaManager: dim === "areaManager" ? name : new Set(list.map((s) => s.areaManager)).size === 1 ? first.areaManager : "",
      city: dim === "city" ? name : new Set(list.map((s) => s.city)).size === 1 ? first.city : "",
      net: sum("net"), cash: sum("cash"), card: sum("card"), online: sum("online"), cashDiff: sum("cashDiff"),
      flags: sum("flags"), highFlags: sum("highFlags"), shifts: sum("shifts"),
      cashShare: sum("net") > 0 ? sum("cash") / sum("net") : 0,
      missingToday: list.reduce((a, s) => a + Object.values(s.today).filter((x) => x === "missing").length, 0),
      today: null,
    };
  });
});

type SortKey = "name" | "city" | "areaManager" | "rom" | "net" | "cash" | "card" | "cashShare" | "cashDiff" | "flags";
const sortKey = ref<SortKey>("flags");
const sortDir = ref<1 | -1>(-1);
const TEXT_KEYS: SortKey[] = ["name", "city", "areaManager", "rom"];
function sortBy(k: SortKey) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 1 ? -1 : 1;
  // text A→Z, variances most-short first, everything else largest first
  else { sortKey.value = k; sortDir.value = TEXT_KEYS.includes(k) || k === "cashDiff" ? 1 : -1; }
}
const sorted = computed(() => {
  const k = sortKey.value;
  const term = search.value.trim().toLowerCase();
  const list = rows.value.filter((r) => !term ||
    [r.name, r.code, r.city, r.areaManager, r.rom].some((v) => v.toLowerCase().includes(term)));
  const val = (r: Row) => (k === "flags" ? r.highFlags * 1000 + r.flags : r[k]);
  return list.sort((a, b) => {
    const x = val(a), y = val(b);
    const c = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number);
    return c * sortDir.value || a.name.localeCompare(b.name);
  });
});

const columns = computed(() => {
  const cols: { key: SortKey; label: string; num?: boolean }[] = [{ key: "name", label: groupOptions.find((g) => g.value === groupBy.value)!.label }];
  if (groupBy.value === "store") cols.push({ key: "city", label: "City" }, { key: "areaManager", label: "Area manager" }, { key: "rom", label: "ROM" });
  if (groupBy.value === "areaManager") cols.push({ key: "rom", label: "ROM" });
  if (groupBy.value === "city") cols.push({ key: "rom", label: "ROM" });
  cols.push(
    { key: "net", label: "Sales", num: true }, { key: "cash", label: "Cash", num: true }, { key: "card", label: "Card", num: true },
    { key: "cashShare", label: "Cash share", num: true }, { key: "cashDiff", label: "Cash var.", num: true },
    { key: "flags", label: "To review", num: true },
  );
  return cols;
});

const statusDot = {
  done: "bg-accent", late: "bg-warning", pending: "bg-transparent ring-1 ring-inset ring-line-strong", missing: "bg-negative",
} as const;
const statusText = { done: "Submitted", late: "Submitted late", pending: "Not due yet", missing: "Missing" } as const;

function openRow(r: Row) {
  if (r.id != null) return openStore(r.id);
  filters.value = { ...filters.value, [groupBy.value]: r.key };
  groupBy.value = "store";
}

// ---- chart ------------------------------------------------------------------------
const chartItems = computed<ChartItem[]>(() => {
  if (!data.value) return [];
  if (oneDay.value) {
    return [...rows.value].sort((a, b) => b.net - a.net).slice(0, 30).map((r) => ({
      key: r.key, label: r.code || r.name.split(" ")[0], sub: r.code ? `${r.code} ${r.name}` : r.name,
      net: r.net, cash: r.cash, card: r.card, cashDiff: r.cashDiff,
    }));
  }
  return data.value.days.map((d) => ({
    key: d.date, label: dayLabel(d.date, range.value.from.slice(0, 7) === range.value.to.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "short" }), sub: dayLabel(d.date, { weekday: "long", day: "numeric", month: "short" }), ...d,
  }));
});
const chartTitle = computed(() => !oneDay.value ? "Daily sales by payment"
  : groupBy.value === "store" ? (rows.value.length > 30 ? "Top 30 stores by sales" : "Sales by store")
  : `Sales by ${groupOptions.find((g) => g.value === groupBy.value)!.label.toLowerCase()}`);

// ---- review list -------------------------------------------------------------------
const showAllFlags = ref(false);
const flags = computed(() => (data.value?.flags ?? []).slice(0, showAllFlags.value ? 300 : 7));

// ---- drawer -------------------------------------------------------------------------
const drawerStore = ref<number | null>(null);
const drawerSubmission = ref<number | null>(null);
function openStore(id: number, submissionId: number | null = null) {
  drawerSubmission.value = submissionId;
  drawerStore.value = id;
}
const openFlag = (f: FlagRow) => openStore(f.storeId, f.submissionId);

const selectCls = "h-9 min-w-0 max-w-full appearance-none truncate rounded-lg border border-line-strong bg-card bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%237b7266' stroke-width='1.5'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E\")] bg-[right_8px_center] bg-no-repeat pr-8 pl-3 text-sm outline-none transition-colors hover:border-line-strong focus:border-accent";
</script>

<template>
  <div class="min-h-dvh">
    <AdminHeader />

    <main class="mx-auto max-w-[1440px] px-4 pb-16 sm:px-8">
      <!-- title row -->
      <section class="flex flex-col gap-4 pt-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p class="text-sm text-secondary">
            <template v-if="t">
              {{ data!.stores.length }} {{ data!.stores.length === 1 ? "store" : "stores" }} · {{ t.shifts }} shifts handed over<span v-if="missing" class="text-negative"> · {{ missing }} missing</span>
            </template><template v-else>&nbsp;</template>
          </p>
          <h1 class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[28px] leading-tight font-medium tracking-[-0.02em] sm:text-[32px]">
            {{ rangeLabel(range.from, range.to) }}
            <span v-if="data?.demo" class="rounded-md bg-warning-soft px-2 py-0.5 text-[13px] font-normal tracking-normal text-warning"
              title="Generated history for testing. Clear it before go-live">Demo data</span>
          </h1>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button class="press grid size-9 place-items-center rounded-lg text-secondary hover:bg-raised hover:text-foreground" aria-label="Refresh" @click="load">
            <RefreshCw :class="cn('size-4', loading && 'animate-spin')" :stroke-width="1.5" />
          </button>
          <button :class="cn('press h-9 rounded-lg px-3 text-sm', testView ? 'bg-warning-soft font-medium text-warning' : 'text-secondary hover:bg-raised hover:text-foreground')"
            :aria-pressed="testView" @click="testView = !testView">{{ testView ? "Back to real stores" : "Test store" }}</button>
          <DatePicker class="order-first sm:order-none" :from="range.from" :to="range.to" :today="businessDateNow()" :presets="periods" :preset="picked ? '' : period"
            @pick="(from, to) => (picked = { from, to })" @preset="pickPreset" />
        </div>
      </section>

      <p v-if="testView" class="mt-4 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
        Showing the test store only. Its handovers are never part of the real figures, Needs review or the stores table
      </p>
      <!-- ops structure filters -->
      <section class="mt-5 flex flex-wrap items-center gap-2">
        <select v-for="d in dims" :key="d.key" v-model="filters[d.key]" :aria-label="d.label"
          :class="cn(selectCls, filters[d.key] && 'border-accent/40 bg-accent-soft text-accent')">
          <option value="">All {{ d.plural }}</option>
          <option v-for="o in optionsFor(d.key)" :key="o" :value="o">{{ o }}</option>
        </select>
        <button v-if="activeFilters.length" class="press flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-secondary hover:bg-raised hover:text-foreground" @click="clearFilters">
          <X class="size-3.5" :stroke-width="1.5" /> Clear
        </button>
      </section>

      <p v-if="error" class="mt-6 rounded-xl bg-negative-soft p-4 text-sm text-negative">{{ error }}</p>

      <!-- stats -->
      <BlurReveal class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4" :delay="0.06" :duration="0.5" blur="6px" :y-offset="8">
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Sales</div>
          <div class="mt-3 flex items-baseline gap-1.5"><NumberTicker :value="t?.net ?? 0" :decimal-places="0" class="figure text-[24px] leading-none font-medium sm:text-[30px]" /><span class="num text-xs text-muted">SAR</span></div>
          <div class="mt-3 flex items-center gap-1 text-xs text-secondary">
            <template v-if="netChange != null">
              <component :is="netChange >= 0 ? ArrowUp : ArrowDown" :class="cn('size-3.5', netChange >= 0 ? 'text-positive' : 'text-negative')" :stroke-width="1.5" />
              <span class="num">{{ pct(Math.abs(netChange)) }}</span> vs previous {{ oneDay ? "day" : "period" }}
            </template>
            <template v-else>&nbsp;</template>
          </div>
        </div>
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Cash counted</div>
          <div class="mt-3 flex items-baseline gap-1.5"><NumberTicker :value="t?.cash ?? 0" :decimal-places="0" class="figure text-[24px] leading-none font-medium sm:text-[30px]" /><span class="num text-xs text-muted">SAR</span></div>
          <div class="mt-3 text-xs text-secondary"><span class="num">{{ t && t.net ? pct(t.cash / t.net) : "–" }}</span> of sales</div>
        </div>
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Card machines</div>
          <div class="mt-3 flex items-baseline gap-1.5"><NumberTicker :value="t?.card ?? 0" :decimal-places="0" class="figure text-[24px] leading-none font-medium sm:text-[30px]" /><span class="num text-xs text-muted">SAR</span></div>
          <div class="mt-3 text-xs text-secondary">
            <span class="num">{{ t && t.net ? pct(t.card / t.net) : "–" }}</span> of sales
          </div>
        </div>
        <div class="rounded-2xl border border-line bg-card p-4 sm:p-5">
          <div class="text-[13px] text-secondary">Net cash variance</div>
          <div :class="cn('mt-3 flex items-baseline gap-1.5', t && t.cashDiff < -settings.tolerance ? 'text-negative' : t && t.cashDiff > settings.tolerance ? 'text-warning' : '')">
            <span class="figure whitespace-nowrap text-[24px] leading-none font-medium sm:text-[30px]">{{ t && t.cashDiff < 0 ? "−" : t && t.cashDiff > 0 ? "+" : "" }}<NumberTicker :value="Math.abs(t?.cashDiff ?? 0)" class="figure" /></span>
            <span class="num text-xs text-muted">SAR</span>
          </div>
          <div class="mt-3 text-xs text-secondary"><span class="num">{{ shortShifts }}</span> {{ shortShifts === 1 ? "shift" : "shifts" }} short beyond ±{{ settings.tolerance }} SAR</div>
        </div>
      </BlurReveal>

      <!-- chart + review -->
      <section class="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div class="min-w-0 rounded-2xl border border-line bg-card p-4 sm:p-6">
          <div class="flex items-baseline justify-between gap-3">
            <h2 class="font-medium">{{ chartTitle }}</h2>
            <span class="num text-xs text-muted">SAR</span>
          </div>
          <SalesChart class="mt-4" :items="chartItems" />
        </div>

        <div class="flex min-w-0 flex-col rounded-2xl border border-line bg-card">
          <div class="flex items-baseline justify-between px-4 pt-4 sm:px-5 sm:pt-5">
            <h2 class="font-medium">Needs review</h2>
            <span class="num text-xs text-muted">{{ data?.flags.length ?? 0 }}</span>
          </div>
          <ul class="mt-2 max-h-[560px] flex-1 divide-y divide-line overflow-y-auto">
            <li v-for="(f, i) in flags" :key="i">
              <button class="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-raised/60 sm:px-5" @click="openFlag(f)">
                <span :class="cn('mt-[7px] size-2 shrink-0 rounded-full', f.flag.severity === 'high' ? 'bg-negative' : 'bg-warning')" />
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline justify-between gap-3">
                    <span class="truncate text-sm font-medium">{{ f.flag.label }}</span>
                    <span class="num shrink-0 text-xs text-muted">{{ dayLabel(f.date, { day: "numeric", month: "short" }) }}</span>
                  </span>
                  <span class="mt-0.5 block truncate text-[13px] text-secondary">{{ f.storeCode }} {{ f.storeName }} · {{ SHIFT_LABEL[f.shift] }} · {{ f.flag.detail }}</span>
                </span>
              </button>
            </li>
            <li v-if="data && !data.flags.length" class="px-5 py-10 text-center text-sm text-secondary">{{ t && t.shifts ? "Every shift balanced in this period" : "No handovers yet in this period" }}</li>
          </ul>
          <button v-if="(data?.flags.length ?? 0) > 7" class="border-t border-line px-5 py-3 text-left text-sm text-secondary transition-colors hover:text-foreground" @click="showAllFlags = !showAllFlags">
            {{ showAllFlags ? "Show fewer" : `Show all ${data!.flags.length}` }}
          </button>
        </div>
      </section>

      <!-- stores, or stores grouped by the ops structure -->
      <section class="mt-3 rounded-2xl border border-line bg-card">
        <div class="flex flex-col gap-3 px-4 pt-4 sm:px-6 sm:pt-5 lg:flex-row lg:items-center lg:justify-between">
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="font-medium">Group by</h2>
            <Segmented v-model="groupBy" :options="groupOptions" size="sm" class="max-w-full overflow-x-auto" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <label class="relative flex items-center">
              <Search class="pointer-events-none absolute left-2.5 size-4 text-muted" :stroke-width="1.5" />
              <input v-model="search" type="search" placeholder="Search" aria-label="Search stores and managers"
                class="h-9 w-56 rounded-lg border border-line-strong bg-card pr-3 pl-8 text-sm outline-none placeholder:text-muted/70 focus:border-accent" />
            </label>
            <span v-if="groupBy === 'store'" class="hidden items-center gap-3 text-xs text-secondary sm:flex">
              <span class="first-letter:uppercase">{{ statusDay }}</span>
              <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-accent" />in</span>
              <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-warning" />late</span>
              <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-negative" />missing</span>
            </span>
          </div>
        </div>

        <!-- desktop table -->
        <div class="mt-3 hidden overflow-x-auto md:block">
          <table class="w-full min-w-[1040px] text-sm">
            <thead>
              <tr class="border-y border-line text-xs text-muted">
                <th v-for="c in columns" :key="c.key" :class="cn('px-3 py-2.5 font-normal whitespace-nowrap first:pl-6 last:pr-6', c.num ? 'text-right' : 'text-left')">
                  <button :class="cn('inline-flex items-center gap-1 transition-colors hover:text-foreground', sortKey === c.key && 'text-foreground')" @click="sortBy(c.key)">
                    {{ c.label }}
                    <component :is="sortDir === 1 ? ArrowUp : ArrowDown" v-if="sortKey === c.key" class="size-3" :stroke-width="1.5" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              <tr v-for="r in sorted" :key="r.key" class="cursor-pointer transition-colors hover:bg-raised/60" @click="openRow(r)">
                <td class="py-3 pr-3 pl-6">
                  <span class="flex items-center gap-3">
                    <span v-if="r.today" class="flex shrink-0 gap-1" :title="`${statusDay}, morning: ${statusText[r.today.morning]} · Night: ${statusText[r.today.night]}`">
                      <span :class="cn('size-2 rounded-full', statusDot[r.today.morning])" />
                      <span :class="cn('size-2 rounded-full', statusDot[r.today.night])" />
                    </span>
                    <span class="min-w-0">
                      <span v-if="r.code" class="num mr-2 text-xs text-muted">{{ r.code }}</span>
                      <span class="font-medium">{{ r.name }}</span>
                      <span v-if="!r.id" class="ml-2 text-xs text-muted">{{ r.stores }} {{ r.stores === 1 ? "store" : "stores" }}<span v-if="r.missingToday" class="text-negative"> · {{ r.missingToday }} missing {{ statusDay }}</span></span>
                    </span>
                  </span>
                </td>
                <td v-if="groupBy === 'store'" class="px-3 text-secondary">{{ r.city }}</td>
                <td v-if="groupBy === 'store'" class="px-3 whitespace-nowrap text-secondary">{{ r.areaManager }}</td>
                <td v-if="['store', 'areaManager', 'city'].includes(groupBy)" class="px-3 whitespace-nowrap text-secondary">{{ r.rom || "Several" }}</td>
                <td class="num px-3 text-right">{{ money0(r.net) }}</td>
                <td class="num px-3 text-right text-secondary">{{ money0(r.cash) }}</td>
                <td class="num px-3 text-right text-secondary">{{ money0(r.card) }}</td>
                <td class="num px-3 text-right text-secondary">{{ pct(r.cashShare) }}</td>
                <td class="px-3 text-right"><VarianceChip :value="r.cashDiff" /></td>
                <td class="num py-3 pr-6 pl-3 text-right">
                  <span v-if="r.flags" :class="cn('inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs', r.highFlags ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning')">{{ r.flags }}</span>
                  <span v-else class="text-xs text-muted">–</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="data && !sorted.length" class="px-6 py-10 text-center text-sm text-secondary">Nothing matches “{{ search }}”</p>
        </div>

        <!-- mobile list -->
        <ul class="mt-3 divide-y divide-line border-t border-line md:hidden">
          <li v-for="r in sorted" :key="r.key">
            <button class="w-full px-4 py-3 text-left" @click="openRow(r)">
              <span class="flex items-center justify-between gap-3">
                <span class="flex min-w-0 items-center gap-2.5">
                  <span v-if="r.today" class="flex shrink-0 gap-1">
                    <span :class="cn('size-2 rounded-full', statusDot[r.today.morning])" />
                    <span :class="cn('size-2 rounded-full', statusDot[r.today.night])" />
                  </span>
                  <span v-if="r.code" class="num text-xs text-muted">{{ r.code }}</span>
                  <span class="truncate font-medium">{{ r.name }}</span>
                </span>
                <span class="num shrink-0 text-sm">{{ money0(r.net) }}</span>
              </span>
              <span class="mt-1 block truncate text-xs text-muted">
                <template v-if="r.id">{{ r.city }} · {{ r.areaManager }}</template>
                <template v-else>{{ r.stores }} stores<span v-if="r.missingToday" class="text-negative"> · {{ r.missingToday }} missing {{ statusDay }}</span></template>
              </span>
              <span class="mt-2 flex items-center justify-between gap-2 text-xs text-secondary">
                <span class="num">Cash {{ pct(r.cashShare) }}</span>
                <span class="flex items-center gap-1.5">
                  <VarianceChip :value="r.cashDiff" />
                  <span v-if="r.flags" :class="cn('num inline-flex h-6 items-center rounded-md px-1.5', r.highFlags ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning')">{{ r.flags }} to review</span>
                </span>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <p class="mt-6 text-xs text-muted">
        Sales = dine in + drive thru − returns − employee drinks (where used), from the X report (morning) and Z report (full day). Expected cash = sales − card machines.
        Night shift = full day − morning. Balanced within ±{{ settings.tolerance }} SAR.
      </p>
    </main>

    <StoreDrawer :store-id="drawerStore" :open-submission="drawerSubmission" :from="range.from" :to="range.to" @close="drawerStore = null" />
  </div>
</template>
