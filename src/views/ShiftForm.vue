<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationRaw } from "vue-router";
import { ArrowLeft, Check, Loader2, Lock, Plus, Trash2 } from "lucide-vue-next";
import {
  CHANNEL_LABEL, CHANNEL_TERMINAL, COUNTED, TERMINAL_FIELDS,
  addTotals, computeTotals, emptyInput, nightShare, shiftFlags, type Shift, type ShiftInput, type ShiftTotals, businessDateNow, entryProblem,
} from "@shared/recon";
import type { ShiftFormData, SubmissionSummary } from "@shared/api";
import { api, me, settings } from "@/lib/api";
import { countdown, dayLabel, SHIFT_DUE, SHIFT_LABEL, timeOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import MoneyInput from "@/components/MoneyInput.vue";
import Receipt from "@/components/Receipt.vue";

const route = useRoute();
const router = useRouter();
const date = route.params.date as string;
const shift = route.params.shift as Shift;
const store = me.value!.store!;

const input = ref<ShiftInput>(emptyInput(store.terminals));
const existing = ref<SubmissionSummary | null>(null);
const editable = ref(true);
const deadline = ref(0);
const loaded = ref(false);
const busy = ref(false);
const error = ref("");
const done = ref(false);
const sheetOpen = ref(false);
const morning = ref<ShiftTotals | null>(null);
const night = shift === "night";
// a submitted handover is final; to fix a mistake the shift is submitted again as a new handover
const resubmitting = ref(false);
const canEnter = computed(() => editable.value && (!existing.value || resubmitting.value));
function startResubmit() {
  resubmitting.value = true;
  sheetOpen.value = false;
  nextTick(() => document.getElementById("gross-dineIn")?.scrollIntoView({ behavior: "smooth", block: "center" }));
}

// one last check before anything is sent
const confirmOpen = ref(false);
const confirmBtn = ref<HTMLButtonElement>();
let confirmAnswer: ((ok: boolean) => void) | null = null;
function askConfirm() {
  sheetOpen.value = false;
  confirmOpen.value = true;
  nextTick(() => confirmBtn.value?.focus());
  return new Promise<boolean>((resolve) => (confirmAnswer = resolve));
}
function answer(ok: boolean) {
  confirmOpen.value = false;
  confirmAnswer?.(ok);
  confirmAnswer = null;
}

onMounted(async () => {
  try {
    const r = await api<ShiftFormData>(`/store/submission?date=${date}&shift=${shift}`);
    morning.value = r.morning;
    if (r.input) input.value = { ...r.input, onlinePos: r.input.onlinePos ?? { used: false, card: 0 } };
    // the Z report carries the morning's online POS payments too: ask the night the same question
    else if (night) carryMorningOnline();
    if (night && r.input) nightOnline.value = !!r.input.onlinePos?.used
      && (r.input.onlinePos.card > (r.morning?.onlineCard ?? 0) + 0.005 || r.input.terminals.some((t) => t.onlinePos && TERMINAL_FIELDS.some(([k]) => Number(t[k]) > 0)));
    if (r.input) for (const ch of COUNTED) input.value.sales[ch].employeeDrinks ??= 0; // handovers made before the option
    existing.value = r.summary;
    editable.value = r.editable;
    deadline.value = r.deadline;
  } catch (e: any) { error.value = e.message; }
  saved.value = JSON.stringify(input.value);
  loaded.value = true;
});

// unsaved changes: leaving the form asks to save or discard
const saved = ref("");
const dirty = computed(() => loaded.value && canEnter.value && !done.value && JSON.stringify(input.value) !== saved.value);
const leaveTo = ref<RouteLocationRaw | null>(null);
const saveBtn = ref<HTMLButtonElement>();
let leaving = false;
function guardLeave(to: { fullPath: string }) {
  if (leaving || !dirty.value || !me.value) return true; // signed out: let the login redirect through
  sheetOpen.value = false;
  leaveTo.value = to.fullPath;
  nextTick(() => saveBtn.value?.focus());
  return false;
}
onBeforeRouteLeave(guardLeave);
// night → morning of the same day is the same route with new params
onBeforeRouteUpdate(guardLeave);
function go() {
  const to = leaveTo.value!;
  leaveTo.value = null;
  leaving = true;
  router.push(to);
}
async function saveAndLeave() {
  const to = leaveTo.value;
  leaveTo.value = null;
  if (await submit() && to) { leaving = true; router.push(to); }
}
// closing the tab or reloading: the browser shows its own prompt
const onUnload = (e: BeforeUnloadEvent) => { if (dirty.value) { e.preventDefault(); e.returnValue = ""; } };
onMounted(() => window.addEventListener("beforeunload", onUnload));
onBeforeUnmount(() => window.removeEventListener("beforeunload", onUnload));

// the night form takes the Z report's full-day sales, but the night's own slips and cash;
// the night answers for (Z − morning sales) − night slips, and the day for both shifts together
const full = computed(() => computeTotals(input.value));
const totals = computed(() => (night ? nightShare(full.value, morning.value) : full.value));
const day = computed(() => (night ? addTotals(morning.value, totals.value) : null));
const flags = computed(() => shiftFlags(totals.value, settings.value));
const outOfBalance = computed(() => Math.abs(totals.value.cashDiff) > settings.value.tolerance);
const belowMorning = computed(() => night && !!morning.value && full.value.net > 0 && full.value.net + 0.005 < morning.value.net);
const scope = night ? "Full day" : "Morning";
const report = night ? "Z report" : "X report";
const shiftName = night ? "Night" : "Morning";

// online POS used for dine in: its manual card payments went through one more mada machine,
// whose slip has to be entered so the card side tallies; it counts as dine in
const remembered = store.terminals.find((t) => t.onlinePos)?.tid ?? "";
const onlineIdx = computed(() => input.value.terminals.findIndex((t) => t.onlinePos));
// The online POS question is about this shift. The Z report's online manual card payments are for the
// full day, so a night that didn't use the online POS just carries the morning's figure: nothing to enter,
// and no machine to reconcile.
const morningOnline = computed(() => (night ? morning.value?.onlineCard ?? 0 : 0));
const nightOnline = ref(false);
const shiftUsed = computed(() => (night ? nightOnline.value : input.value.onlinePos.used));
function carryMorningOnline() {
  input.value.onlinePos = { used: morningOnline.value > 0, card: morningOnline.value };
  if (!morningOnline.value) input.value.sales.online.gross = 0;
}
function onlineOff() {
  if (night) { nightOnline.value = false; carryMorningOnline(); }
  else input.value.onlinePos.used = false;
}
function setOnlineUsed(used: boolean) {
  const i = onlineIdx.value;
  if (used) {
    if (night && !nightOnline.value) { nightOnline.value = true; input.value.onlinePos.card = 0; }
    input.value.onlinePos.used = true;
    if (i < 0) {
      const zeros = Object.fromEntries(TERMINAL_FIELDS.map(([k]) => [k, 0])) as Record<(typeof TERMINAL_FIELDS)[number][0], number>;
      input.value.terminals.push({ tid: remembered, channel: "dineIn", onlinePos: true, ...zeros });
    }
    return;
  }
  // switching to No takes the machine away; one with entries asks first
  if (i >= 0 && hasEntries(input.value.terminals[i])) {
    confirmRemove.value = i;
    nextTick(() => document.getElementById(`machine-${i}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
    return;
  }
  if (i >= 0) input.value.terminals.splice(i, 1);
  onlineOff();
}

function addMachine() {
  const zeros = Object.fromEntries(TERMINAL_FIELDS.map(([k]) => [k, 0])) as Record<(typeof TERMINAL_FIELDS)[number][0], number>;
  input.value.terminals.push({ tid: "", channel: "dineIn", ...zeros });
}
// a machine with a TID or any amount asks before it goes; an empty one goes at once
const confirmRemove = ref<number | null>(null);
type Machine = ShiftInput["terminals"][number];
const hasEntries = (t: Machine) => !!t.tid.trim() || TERMINAL_FIELDS.some(([k]) => Number(t[k]) !== 0);
function askRemove(i: number) {
  if (hasEntries(input.value.terminals[i])) confirmRemove.value = i;
  else removeMachine(i);
}
function removeMachine(i: number) {
  if (input.value.terminals[i]?.onlinePos) onlineOff();
  input.value.terminals.splice(i, 1);
  confirmRemove.value = null;
}
const needsNote = computed(() => outOfBalance.value && !input.value.notes.trim());
const late = computed(() => night && !existing.value && deadline.value > 0 && Date.now() > deadline.value);
const onlineSlipMissing = computed(() => shiftUsed.value && input.value.onlinePos.card - morningOnline.value > 0.005
  && !input.value.terminals.some((t) => t.onlinePos && TERMINAL_FIELDS.some(([k]) => Number(t[k]) > 0)));
const onlineOver = computed(() => shiftUsed.value && input.value.sales.online.gross > 0
  && input.value.onlinePos.card > input.value.sales.online.gross + 0.005);
const onlineBelowMorning = computed(() => night && !!morning.value && nightOnline.value
  && input.value.onlinePos.card + 0.005 < morning.value.onlineCard);

const title = `${store.code} ${store.name} · ${SHIFT_LABEL[shift]} shift`;
// the night handed over in the daytime is usually the morning shift opening the wrong card
const riyadhHour = () => new Date(Date.now() + 3 * 3600_000).getUTCHours();
const early = computed(() => night && date === businessDateNow() && riyadhHour() >= 6 && riyadhHour() < 18);
const subtitle = dayLabel(date, { weekday: "long", day: "numeric", month: "long" });

async function submit(): Promise<boolean> {
  error.value = "";
  if (!input.value.cashier.trim()) { error.value = "Add the name of the person handing over"; focus("cashier"); return false; }
  if (belowMorning.value) { error.value = "Full-day sales are lower than the morning's. Enter the full-day Z report"; focus("gross-dineIn"); return false; }
  if (onlineOver.value) { error.value = "Manual card payments can't be more than the online POS total"; focus("online-card"); return false; }
  if (onlineSlipMissing.value) { error.value = "Enter the reconciliation of the mada machine used for the online POS orders"; focus(`t${onlineIdx.value}-mada`); return false; }
  if (onlineBelowMorning.value) { error.value = "Online POS manual card payments are lower than the morning's. Enter the full-day figure from the Z report"; focus("online-card"); return false; }
  const problem = entryProblem(input.value, shift, night ? morning.value : null, settings.value);
  if (problem) { error.value = problem.message; focus(problem.field); return false; }
  // the count is entered blind; only a mismatch beyond the tolerance is mentioned, never the amount
  if (needsNote.value) { error.value = "The cash count doesn't match. Count the drawer again; if it's right, explain the difference in the notes"; focus("notes"); return false; }
  if (!(await askConfirm())) return false;
  busy.value = true;
  try {
    await api("/store/submission", { method: "PUT", json: { date, shift, input: input.value, resubmit: !!existing.value } });
    saved.value = JSON.stringify(input.value);
    done.value = true;
    sheetOpen.value = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  } catch (e: any) { error.value = e.message; return false; }
  finally { busy.value = false; }
}

function focus(id: string) {
  sheetOpen.value = false;
  const el = document.getElementById(id);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => el?.focus({ preventScroll: true }), 300);
}

const sectionCls = "rounded-2xl border border-line bg-card p-4 sm:p-6";
const headCls = "flex items-baseline gap-3";
</script>

<template>
  <div class="mx-auto w-full max-w-6xl px-4 pb-40 sm:px-6 lg:pb-16">
    <header class="flex h-16 items-center justify-between">
      <button class="press -ml-2 flex h-9 items-center gap-2 rounded-lg px-2 text-sm text-secondary hover:bg-raised hover:text-foreground" @click="router.push('/')">
        <ArrowLeft class="size-4" :stroke-width="1.5" /> Today
      </button>
      <span class="num text-xs text-muted">{{ SHIFT_DUE[shift] }}</span>
    </header>

    <!-- submitted -->
    <section v-if="done" class="mx-auto max-w-md animate-in pt-6 fade-in slide-in-from-bottom-2 duration-500">
      <div class="flex items-center gap-3">
        <span class="grid size-9 place-items-center rounded-full bg-accent text-white"><Check class="size-5" :stroke-width="2" /></span>
        <div>
          <h1 class="text-xl font-medium">Handover submitted</h1>
          <p class="text-sm text-secondary">Head office can see it now</p>
        </div>
      </div>
      <Receipt class="mt-6" :totals="totals" :title="title" :subtitle="subtitle" :flags="flags" :notes="input.notes" :day="day" :morning="morning"
        :footer="`Handed over by ${input.cashier} · ${timeOf(Date.now())}`" />
      <button class="press mt-6 h-11 w-full rounded-[10px] bg-foreground font-medium text-background" @click="router.push('/')">Back to today</button>
    </section>

    <template v-else>
      <section class="pt-4 sm:pt-6">
        <p class="text-sm text-secondary">{{ subtitle }}</p>
        <h1 class="mt-1 text-[28px] leading-tight font-medium tracking-[-0.02em]">{{ SHIFT_LABEL[shift] }} shift handover</h1>
        <p v-if="night" class="mt-3 max-w-2xl rounded-xl bg-card px-4 py-3 text-sm text-secondary ring-1 ring-line">
          Sales come from the <span class="font-medium text-foreground">Z report</span> printed at closing, for the full day.
          <template v-if="morning">
            Card machine reconciliations and cash are <span class="font-medium text-foreground">the night's only</span>: the morning already reconciled its machines and handed over its cash.
            The morning's sales are taken off, and the whole day's result is shown after you submit
          </template>
          <template v-else>
            <span class="font-medium text-warning">No morning handover for this day.</span> Enter the <span class="font-medium text-foreground">whole day</span>: every card machine reconciliation since opening and all the cash sales. A morning can't be added once the night is submitted
          </template>
        </p>
        <p v-else class="mt-3 max-w-2xl rounded-xl bg-card px-4 py-3 text-sm text-secondary ring-1 ring-line">
          Enter the <span class="font-medium text-foreground">morning so far</span>: print the X report from each POS terminal (it doesn't close the till),
          each card machine's reconciliation, and count the drawer.
          <span class="mt-1.5 block font-medium text-foreground">Submit the morning handover at a time that suits you. The time you submit is recorded</span>
        </p>
        <!-- the most common mistake: mixing the other shift's slips or cash into this one -->
        <div v-if="canEnter && loaded && (!night || morning)" role="note"
          class="mt-4 max-w-2xl rounded-2xl border-2 border-negative/50 bg-negative-soft px-5 py-4 text-negative">
          <p class="text-lg leading-snug font-semibold">{{ night ? "Night shift: enter ONLY the night's part" : "Morning shift: enter ONLY the morning's part" }}</p>
          <ul class="mt-2 list-disc space-y-1 pl-5 text-[15px]">
            <template v-if="night">
              <li><span class="font-semibold">Reconciliation:</span> only the night's card machine reconciliation. Do not include the morning's reconciliation</li>
              <li><span class="font-semibold">Cash:</span> only the night's cash sales. Do not include the morning's cash or the float</li>
              <li><span class="font-semibold">Sales:</span> the Z report for the full day. The app takes off the morning's sales by itself</li>
            </template>
            <template v-else>
              <li><span class="font-semibold">Reconciliation:</span> only the morning's card machine reconciliation</li>
              <li><span class="font-semibold">Cash:</span> only the morning's cash sales. Do not include the float or any deposit in the drawer</li>
            </template>
          </ul>
          <p class="mt-2 text-[15px] font-semibold">{{ night ? "If you include the morning's reconciliation or cash, the shift will show a big over." : "If you include the float or a deposit, the shift will show as over." }}</p>
        </div>
        <div v-if="early && canEnter && loaded" class="mt-3 max-w-2xl rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
          <p class="font-medium">It's {{ timeOf(Date.now()) }}. Are you the night shift?</p>
          <p class="mt-1">The night handover is done at closing, with the Z report. If you're handing over the morning, open the morning instead.</p>
          <button type="button" class="press mt-3 h-10 rounded-[10px] border border-warning/40 bg-card px-4 font-medium text-foreground hover:bg-raised"
            @click="router.push(`/shift/${date}/morning`)">Open the morning instead</button>
        </div>
        <p v-if="!editable && loaded" class="mt-3 flex items-center gap-2 text-sm text-secondary">
          <Lock class="size-4" :stroke-width="1.5" /> {{ night ? "The night can only be handed over for today or yesterday" : "The morning can only be handed over for today. Open today's morning from today's page" }}
        </p>
        <p v-else-if="late" class="mt-3 text-sm text-warning">The deadline has passed. This shift will be marked late</p>
        <div v-else-if="existing && !resubmitting" class="mt-3 max-w-2xl rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-line">
          <p class="font-medium">Submitted at {{ timeOf(existing.submittedAt) }}{{ existing.version > 1 ? ` · handover ${existing.version} for this shift` : "" }}. This handover is final</p>
          <p class="mt-1 text-secondary">Found a mistake? Submit the shift again as a new handover. The handover already submitted stays on record unchanged</p>
          <button type="button" class="press mt-3 h-10 rounded-[10px] border border-line-strong bg-card px-4 text-sm font-medium hover:bg-raised" @click="startResubmit">Submit again as a new handover</button>
        </div>
        <p v-else-if="existing" class="mt-3 max-w-2xl rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
          New handover for this shift. Fix the wrong entries and submit; the earlier handover stays on record unchanged
        </p>
      </section>

      <div class="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <fieldset :disabled="!canEnter || !loaded" class="min-w-0 space-y-4">
          <!-- 1 · sales -->
          <section :class="sectionCls">
            <div :class="headCls"><span class="num text-xs text-muted">01</span><h2 class="font-medium">{{ scope }} sales from the {{ report }}</h2></div>
            <p class="mt-1 text-[13px] text-secondary">Copy Total Sale and Total Return from each terminal's {{ report }}</p>
            <p v-if="store.employeeDrinks" class="mt-3 rounded-[10px] bg-warning-soft px-3 py-2.5 text-[13px] text-warning">
              <span class="font-semibold">Employee drinks have their own box.</span> Copy the Employee Drink sale from the {{ report }}{{ night ? ", full day" : "" }}. Do not add it to Total return, and do not take it off Total sale
            </p>
            <div class="mt-4 space-y-3">
              <div v-for="ch in COUNTED" :key="ch"
                :class="cn('grid grid-cols-2 gap-3 sm:items-end', store.employeeDrinks ? 'sm:grid-cols-[120px_1fr_1fr_1fr]' : 'sm:grid-cols-[120px_1fr_1fr]')">
                <span class="col-span-2 text-sm font-medium sm:col-span-1 sm:pb-2">{{ CHANNEL_LABEL[ch] }}<span class="block text-xs font-normal text-muted">{{ CHANNEL_TERMINAL[ch] }}</span></span>
                <MoneyInput :id="`gross-${ch}`" v-model="input.sales[ch].gross" label="Total sale" />
                <MoneyInput :id="`ret-${ch}`" v-model="input.sales[ch].returns" label="Total return" />
                <MoneyInput v-if="store.employeeDrinks" :id="`drinks-${ch}`" v-model="input.sales[ch].employeeDrinks!" label="Employee drinks" class="col-span-2 sm:col-span-1" />
              </div>
            </div>
            <!-- online POS used for dine-in: only its manual card payments count, so the slips still tally -->
            <div class="mt-5 border-t border-line pt-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <span class="text-sm font-medium">{{ night ? "Did the night use the online POS for dine in?" : "Used the online POS for dine in?" }}
                  <span class="block text-xs font-normal text-muted">{{ CHANNEL_TERMINAL.online }}</span></span>
                <div class="flex rounded-[10px] bg-raised p-1" role="radiogroup" aria-label="Used the online POS for dine in">
                  <button v-for="opt in [false, true]" :key="String(opt)" type="button" role="radio" :aria-checked="shiftUsed === opt"
                    :class="cn('press h-9 min-w-16 rounded-lg px-4 text-sm', shiftUsed === opt ? 'bg-card font-medium shadow-sm ring-1 ring-line' : 'text-secondary')"
                    @click="setOnlineUsed(opt)">{{ opt ? "Yes" : "No" }}</button>
                </div>
              </div>
              <p v-if="night && morningOnline" class="mt-3 rounded-[10px] bg-raised px-3 py-2.5 text-[13px] text-secondary">
                The morning took <span class="num font-medium text-foreground">{{ morningOnline.toFixed(2) }}</span> in online POS manual card payments and reconciled them.
                {{ nightOnline ? "Enter the full-day figure from the Z report below. The morning's part is taken off by itself"
                  : "It's carried into the full day for you. If the night didn't use the online POS, there is nothing to enter" }}
              </p>
              <div v-if="shiftUsed" class="mt-4">
                <div class="grid grid-cols-2 gap-3">
                  <MoneyInput id="online-total" v-model="input.sales.online.gross" :label="night ? 'Online total sale, full day' : 'Online total sale'" />
                  <MoneyInput id="online-card" v-model="input.onlinePos.card" :label="night ? 'Manual card payments, full day' : 'Manual card payments'" />
                </div>
                <p class="mt-2 text-[13px] text-secondary">
                  From the online terminal on the {{ report }}{{ night ? ", full day" : "" }}. Only the manual card payments are counted, because they're in the card machine reconciliation.
                  Online app payments are not counted
                </p>
              </div>
            </div>
          </section>

          <!-- 4 · card machines -->
          <section :class="sectionCls">
            <div :class="headCls"><span class="num text-xs text-muted">02</span><h2 class="font-medium">Card machines</h2></div>
            <p v-if="night && morning" class="mt-2 rounded-[10px] bg-negative-soft px-3 py-2.5 text-[14px] font-medium text-negative">Only the night's reconciliation. Do not add the morning's reconciliation</p>
            <p class="mt-1 text-[13px] text-secondary">{{ night ? "Each machine's reconciliation at closing. It covers the night only, since the morning reconciliation" : "Each machine's reconciliation" }}: SPAN is mada, then Visa, Mastercard and GCCNET totals</p>
            <div class="mt-4 space-y-3">
              <div v-for="(t, i) in input.terminals" :id="`machine-${i}`" :key="i"
                 class="rounded-xl bg-background/60 p-3 ring-1 ring-line sm:p-4">
                <div class="flex flex-wrap items-end gap-3">
                  <label class="flex flex-col gap-1.5">
                    <span class="text-[13px] text-secondary">Counter</span>
                    <select v-model="t.channel" class="h-11 rounded-[10px] border border-line-strong bg-card px-3 text-[15px] outline-none focus:border-accent">
                      <option v-for="ch in COUNTED" :key="ch" :value="ch">{{ CHANNEL_LABEL[ch] }}</option>
                    </select>
                  </label>
                  <label class="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span class="text-[13px] text-secondary">Machine TID</span>
                    <input :id="`tid-${i}`" v-model="t.tid" inputmode="numeric" maxlength="20" placeholder="From the reconciliation"
                      class="num h-11 w-full rounded-[10px] border border-line-strong bg-card px-3 outline-none transition-[border-color,box-shadow] placeholder:font-sans placeholder:text-muted/60 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]" />
                  </label>
                  <button v-if="input.terminals.length > 1" type="button" class="press grid size-11 place-items-center rounded-[10px] text-muted hover:bg-raised hover:text-negative"
                    :aria-label="`Remove machine ${i + 1}`" @click="askRemove(i)">
                    <Trash2 class="size-4" :stroke-width="1.5" />
                  </button>
                </div>
                <!-- mada carries most of the volume: its own row, then the other brands two or four across -->
                <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <MoneyInput v-for="([k, label], j) in TERMINAL_FIELDS" :key="k" :id="`t${i}-${k}`" v-model="t[k]" :label="label"
                    :class="j === 0 ? 'col-span-2 sm:col-span-4' : ''" />
                </div>
                <div v-if="confirmRemove === i" role="alertdialog" :aria-labelledby="`rm-${i}`"
                  class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-negative-soft px-3 py-2.5">
                  <p :id="`rm-${i}`" class="text-[13px] text-negative">
                    {{ t.onlinePos ? "This machine has entries. Delete it and answer No to the online POS question?" : "This machine has entries. Delete it?" }}
                  </p>
                  <div class="flex gap-2">
                    <button type="button" class="press h-9 rounded-lg px-3 text-sm text-secondary hover:bg-card" @click="confirmRemove = null">Keep</button>
                    <button type="button" class="press h-9 rounded-lg bg-negative px-3 text-sm font-medium text-white" @click="removeMachine(i)">Delete machine</button>
                  </div>
                </div>
              </div>
            </div>
            <button v-if="input.terminals.length < 8" type="button" class="press mt-3 flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-secondary hover:bg-raised hover:text-foreground" @click="addMachine">
              <Plus class="size-4" :stroke-width="1.5" /> Add a machine
            </button>
          </section>

          <!-- 3 · cash -->
          <section :class="sectionCls">
            <div :class="headCls"><span class="num text-xs text-muted">03</span><h2 class="font-medium">Cash count and handover</h2></div>
            <p class="mt-1 text-[13px] text-secondary">Count the drawer and enter the cash sales. The result is worked out when you submit</p>
            <p class="mt-3 rounded-[10px] bg-warning-soft px-3 py-2.5 text-[13px] text-warning">
              <template v-if="night && morning"><span class="font-semibold">Only the night's cash sales.</span> Do not include the morning's cash, the float or any deposit, otherwise the shift shows a big over</template>
              <template v-else>Enter <span class="font-medium">cash sales only</span>. Take out the float or any deposit kept in the drawer before you enter the amount, otherwise the shift shows as over</template>
            </p>
            <div class="mt-4 grid gap-4 sm:grid-cols-2">
              <MoneyInput id="cash" v-model="input.cash" :label="night ? 'Night cash sales, without the float' : 'Cash sales, without the float'" large />
            </div>
            <label class="mt-4 flex flex-col gap-1.5">
              <span class="text-[13px] text-secondary">Handed over by</span>
              <input id="cashier" v-model="input.cashier" autocomplete="name" placeholder="Full name"
                class="h-11 rounded-[10px] border border-line-strong bg-card px-3 outline-none transition-[border-color,box-shadow] placeholder:text-muted/60 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)] disabled:bg-raised" />
            </label>
            <label class="mt-4 flex flex-col gap-1.5">
              <span class="flex items-center justify-between text-[13px] text-secondary">
                Notes
                <span class="text-muted">Required if the count doesn't match</span>
              </span>
              <textarea id="notes" v-model="input.notes" rows="3" maxlength="500"
                placeholder="What happened, for example a refund paid in cash"
                class="rounded-[10px] border border-line-strong bg-card px-3 py-2.5 outline-none transition-[border-color,box-shadow] placeholder:text-muted/60 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)] disabled:bg-raised" />
            </label>
          </section>


          <p v-if="error" class="rounded-xl bg-negative-soft px-4 py-3 text-sm text-negative lg:hidden" role="alert">{{ error }}</p>
        </fieldset>

        <!-- receipt: sticky on desktop -->
        <aside class="hidden lg:sticky lg:top-6 lg:block">
          <template v-if="existing">
            <p class="mb-2 text-xs text-muted">As submitted at {{ timeOf(existing.submittedAt) }}</p>
            <Receipt :totals="existing" :title="title" :subtitle="subtitle" :flags="existing.flags" :day="existing.day" :morning="morning" />
          </template>
          <div v-else class="rounded-2xl border border-dashed border-line-strong bg-card/60 px-5 py-6 text-sm text-secondary">
            <div class="font-medium text-foreground">Results after you submit</div>
            <p class="mt-1">Enter the figures exactly as they are on the {{ report }}, the card machine reconciliation and in the drawer. The cash result is shown once the handover is submitted</p>
          </div>
          <p v-if="error" class="mt-4 rounded-xl bg-negative-soft px-4 py-3 text-sm text-negative" role="alert">{{ error }}</p>
          <button v-if="canEnter" :disabled="busy || !loaded"
            class="press mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-accent font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            @click="submit">
            <Loader2 v-if="busy" class="size-4 animate-spin" :stroke-width="1.5" />
            {{ existing ? "Submit as a new handover" : "Submit handover" }}
          </button>
          <button v-else-if="existing && editable" class="press mt-4 h-12 w-full rounded-[10px] border border-line-strong bg-card font-medium hover:bg-raised" @click="startResubmit">
            Submit again as a new handover
          </button>
        </aside>
      </div>

      <!-- mobile: sticky summary bar + receipt sheet -->
      <div class="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <div class="mx-auto flex max-w-xl items-center gap-3">
          <button v-if="existing" class="press flex min-w-0 flex-1 flex-col items-start rounded-lg py-1 text-left" @click="sheetOpen = true">
            <span class="text-xs text-secondary">Submitted {{ timeOf(existing.submittedAt) }}</span>
            <span class="mt-0.5 text-sm font-medium">View result</span>
          </button>
          <span v-else class="min-w-0 flex-1 text-xs text-secondary">Results are shown after you submit</span>
          <button v-if="canEnter" :disabled="busy || !loaded"
            class="press flex h-12 items-center gap-2 rounded-[10px] bg-accent px-5 font-medium text-white disabled:opacity-60"
            @click="submit">
            <Loader2 v-if="busy" class="size-4 animate-spin" :stroke-width="1.5" />
            Submit
          </button>
          <button v-else-if="existing && editable" class="press h-12 rounded-[10px] border border-line-strong bg-card px-4 text-sm font-medium" @click="startResubmit">
            Submit again
          </button>
        </div>
      </div>

      <Teleport to="body">
        <Transition name="sheet">
          <div v-if="sheetOpen && existing" class="fixed inset-0 z-30 flex items-end lg:hidden" @click.self="sheetOpen = false">
            <div class="sheet-backdrop absolute inset-0 bg-foreground/30" @click="sheetOpen = false" />
            <div class="sheet-panel relative max-h-[85dvh] w-full overflow-y-auto rounded-t-[20px] bg-background px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
              <div class="mx-auto mb-4 h-1 w-10 rounded-full bg-line-strong" />
              <p class="mb-2 text-xs text-muted">As submitted at {{ timeOf(existing.submittedAt) }}</p>
              <Receipt :totals="existing" :title="title" :subtitle="subtitle" :flags="existing.flags" :day="existing.day" :morning="morning" />
              <button class="press mt-4 h-11 w-full rounded-[10px] bg-raised font-medium" @click="sheetOpen = false">Close</button>
            </div>
          </div>
        </Transition>
      </Teleport>
      <Teleport to="body">
        <Transition name="fade">
          <div v-if="confirmOpen" class="fixed inset-0 z-50 grid place-items-center bg-foreground/30 p-4" @keydown.esc="answer(false)">
            <div class="w-full max-w-sm rounded-2xl bg-background p-5 shadow-[0_24px_64px_rgba(31,27,22,0.25)]" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
              <h2 id="confirm-title" class="font-medium">Is everything correct?</h2>
              <div id="confirm-body" class="mt-2 space-y-2 text-[13px] text-secondary">
                <p v-if="early" class="rounded-lg bg-warning-soft px-3 py-2 font-medium text-warning">It's {{ timeOf(Date.now()) }}, before closing. Only submit if this really is the night handover.</p>
                <p class="rounded-lg bg-raised px-3 py-2 text-foreground"><span class="font-medium">{{ SHIFT_LABEL[shift] }} shift · {{ subtitle }}</span>. Is this the right day and shift?</p>
                <p>Check the {{ report }} figures, every card machine reconciliation and the cash count before you submit.</p>
                <p v-if="night && morning" class="rounded-lg bg-negative-soft px-3 py-2 font-medium text-negative">Card machine reconciliation and cash are the night's only, not the morning's. Otherwise the shift shows a big over.</p>
                <p>The cash is <span class="font-medium text-foreground">cash sales only</span>, without the float or any deposit kept in the drawer.</p>
                <p class="font-medium text-foreground">Once submitted, this handover can't be changed.</p>
                <p>If you find a mistake later, you'll have to submit this shift again as a new handover. The one you submit now stays on record as it is.</p>
              </div>
              <div class="mt-5 flex flex-col gap-2">
                <button ref="confirmBtn" class="press h-11 rounded-[10px] bg-accent font-medium text-white hover:bg-accent-hover" @click="answer(true)">{{ early ? "Yes, it's the night. Submit" : "Yes, all checked. Submit" }}</button>
                <button class="press h-11 rounded-[10px] font-medium text-secondary hover:bg-raised" @click="answer(false)">Go back and check</button>
              </div>
            </div>
          </div>
        </Transition>
      </Teleport>
      <Teleport to="body">
        <Transition name="fade">
          <div v-if="leaveTo" class="fixed inset-0 z-40 grid place-items-center bg-foreground/30 p-4" @click.self="leaveTo = null" @keydown.esc="leaveTo = null">
            <div class="w-full max-w-sm rounded-2xl bg-background p-5 shadow-[0_24px_64px_rgba(31,27,22,0.25)]" role="alertdialog" aria-modal="true" aria-labelledby="leave-title" aria-describedby="leave-body">
              <h2 id="leave-title" class="font-medium">Save your changes?</h2>
              <p id="leave-body" class="mt-1.5 text-[13px] text-secondary">
                This {{ shiftName.toLowerCase() }} handover has changes that aren't saved. Saving submits it{{ existing ? " as a new handover" : "" }}, after you confirm; discarding loses them.
              </p>
              <div class="mt-5 flex flex-col gap-2">
                <button ref="saveBtn" class="press h-11 rounded-[10px] bg-accent font-medium text-white hover:bg-accent-hover" @click="saveAndLeave">Save changes</button>
                <button class="press h-11 rounded-[10px] bg-negative-soft font-medium text-negative" @click="go">Discard changes</button>
                <button class="press h-11 rounded-[10px] font-medium text-secondary hover:bg-raised" @click="leaveTo = null">Keep editing</button>
              </div>
            </div>
          </div>
        </Transition>
      </Teleport>
    </template>
  </div>
</template>

<style scoped>
.sheet-enter-active, .sheet-leave-active { transition: opacity 300ms var(--ease-drawer); }
.sheet-enter-active .sheet-panel, .sheet-leave-active .sheet-panel { transition: transform 360ms var(--ease-drawer); }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.fade-enter-active, .fade-leave-active { transition: opacity 180ms var(--ease); }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.sheet-enter-from .sheet-panel, .sheet-leave-to .sheet-panel { transform: translateY(100%); }
</style>
