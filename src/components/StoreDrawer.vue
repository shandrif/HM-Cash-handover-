<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { onKeyStroke } from "@vueuse/core";
import { ChevronDown, X } from "lucide-vue-next";
import type { StoreDetail, SubmissionDetail } from "@shared/api";
import { TERMINAL_FIELDS, CHANNEL_LABEL, computeTotals, terminalTotal } from "@shared/recon";
import { api } from "@/lib/api";
import { dayLabel, money, pct, rangeLabel, SHIFT_LABEL, signed, timeOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import Receipt from "./Receipt.vue";
import VarianceChip from "./VarianceChip.vue";

const props = defineProps<{ storeId: number | null; from: string; to: string; openSubmission?: number | null }>();
const emit = defineEmits<{ close: []; changed: [] }>();

const detail = ref<StoreDetail | null>(null);
const expanded = ref<number | null>(null);
const subs = ref<Record<number, SubmissionDetail>>({});

watch(() => [props.storeId, props.from, props.to] as const, async ([id]) => {
  detail.value = null;
  expanded.value = null;
  if (id == null) return;
  detail.value = await api<StoreDetail>(`/admin/store/${id}?from=${props.from}&to=${props.to}`);
  if (props.openSubmission) toggle(props.openSubmission);
}, { immediate: true });

async function toggle(id: number) {
  expanded.value = expanded.value === id ? null : id;
  if (expanded.value && !subs.value[id]) subs.value[id] = await api<SubmissionDetail>(`/admin/submission/${id}`);
}

// reopen a shift: removes all its handovers (kept on the server) so the store can enter it again
const removing = ref<number | null>(null);
const removeBusy = ref(false);
const removeError = ref("");
async function removeShift(id: number) {
  removeBusy.value = true; removeError.value = "";
  try {
    await api(`/admin/submission/${id}`, { method: "DELETE" });
    removing.value = null; expanded.value = null; subs.value = {};
    detail.value = await api<StoreDetail>(`/admin/store/${props.storeId}?from=${props.from}&to=${props.to}`);
    emit("changed");
  } catch (e: any) { removeError.value = e.message; }
  finally { removeBusy.value = false; }
}

onKeyStroke("Escape", () => props.storeId != null && emit("close"));

const totals = computed(() => {
  const s = detail.value?.submissions ?? [];
  const net = s.reduce((a, x) => a + x.net, 0);
  const cash = s.reduce((a, x) => a + x.cash, 0);
  return {
    net, cash, share: net ? cash / net : 0,
    cashDiff: s.reduce((a, x) => a + x.cashDiff, 0),
    short: s.filter((x) => x.flags.some((f) => f.kind === "cash_short")).length,
  };
});
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="storeId != null" class="fixed inset-0 z-40 flex justify-end">
        <div class="drawer-backdrop absolute inset-0 bg-foreground/25" @click="emit('close')" />
        <aside class="drawer-panel relative flex h-full w-full max-w-[640px] flex-col bg-background shadow-[0_0_48px_rgba(31,27,22,0.18)]" role="dialog" aria-modal="true">
          <header class="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
            <div>
              <p class="text-[13px] text-secondary">{{ rangeLabel(from, to) }}</p>
              <h2 class="mt-0.5 text-xl font-medium"><span v-if="detail" class="num mr-2 text-sm text-muted">{{ detail.store.code }}</span>{{ detail?.store.name ?? "…" }}</h2>
              <p v-if="detail" class="mt-1 text-[13px] text-secondary">{{ detail.store.city }} · {{ detail.store.areaManager }} · {{ detail.store.rom }}</p>
            </div>
            <button class="press grid size-9 place-items-center rounded-lg text-secondary hover:bg-raised hover:text-foreground" aria-label="Close" @click="emit('close')">
              <X class="size-[18px]" :stroke-width="1.5" />
            </button>
          </header>

          <div class="flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            <div v-if="!detail" class="space-y-2"><div v-for="i in 6" :key="i" class="h-14 animate-pulse rounded-xl bg-raised" /></div>
            <template v-else>
              <dl class="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                <div><dt class="text-xs text-secondary">Sales</dt><dd class="num mt-1 text-[17px]">{{ money(totals.net) }}</dd></div>
                <div><dt class="text-xs text-secondary">Cash share</dt><dd class="num mt-1 text-[17px]">{{ pct(totals.share) }}</dd></div>
                <div><dt class="text-xs text-secondary">Cash variance</dt><dd class="mt-1"><VarianceChip :value="totals.cashDiff" size="md" /></dd></div>
                <div><dt class="text-xs text-secondary">Short shifts</dt><dd class="num mt-1 text-[17px]">{{ totals.short }}</dd></div>
              </dl>

              <div class="mt-6 overflow-hidden rounded-2xl border border-line bg-card">
                <div class="grid grid-cols-[1fr_auto_auto_20px] gap-3 border-b border-line px-4 py-2.5 text-xs text-muted sm:grid-cols-[1fr_110px_100px_100px_20px]">
                  <span>Shift</span><span class="hidden text-right sm:block">Sales</span><span class="text-right">Card machines</span><span class="text-right">Cash var.</span><span />
                </div>
                <ul class="divide-y divide-line">
                  <li v-for="s in detail.submissions" :key="s.id">
                    <button class="grid w-full grid-cols-[1fr_auto_auto_20px] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-raised/60 sm:grid-cols-[1fr_110px_100px_100px_20px]"
                      :aria-expanded="expanded === s.id" @click="toggle(s.id)">
                      <span class="min-w-0">
                        <span class="block text-sm">{{ dayLabel(s.businessDate) }} · {{ SHIFT_LABEL[s.shift] }}</span>
                        <span class="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                          <span v-for="f in s.flags" :key="f.kind" :class="cn('size-1.5 rounded-full', f.severity === 'high' ? 'bg-negative' : 'bg-warning')" :title="f.label" />
                          <span class="truncate">{{ s.flags.length ? s.flags.map((f) => f.label).join(", ") : `${s.submittedBy}, ${timeOf(s.submittedAt)}` }}</span>
                        </span>
                        <span v-if="s.day" class="num mt-0.5 block text-xs text-secondary">Whole day {{ signed(s.day.cashDiff) }}</span>
                      </span>
                      <span class="num hidden text-right text-sm text-secondary sm:block">{{ money(s.net) }}</span>
                      <span class="num text-right text-sm text-secondary">{{ money(s.terminal) }}</span>
                      <span class="text-right"><VarianceChip :value="s.cashDiff" /></span>
                      <ChevronDown :class="cn('size-4 text-muted transition-transform duration-200', expanded === s.id && 'rotate-180')" :stroke-width="1.5" />
                    </button>
                    <div v-if="expanded === s.id" class="grid gap-5 border-t border-line bg-background/60 px-4 py-5 sm:grid-cols-[1fr_1fr]">
                      <template v-if="subs[s.id]">
                        <Receipt :totals="subs[s.id]" :title="`${subs[s.id].storeName} · ${SHIFT_LABEL[s.shift]}`" :subtitle="dayLabel(s.businessDate, { weekday: 'long', day: 'numeric', month: 'long' })"
                          :flags="subs[s.id].flags" :notes="subs[s.id].input.notes" :footer="`Handed over by ${subs[s.id].submittedBy} · ${timeOf(s.submittedAt)}`"
                          :day="subs[s.id].day" :morning="subs[s.id].morningInput ? computeTotals(subs[s.id].morningInput!) : null" />
                        <div class="num space-y-4 text-[13px]">
                          <div>
                            <div class="mb-1.5 font-sans text-xs text-muted">{{ s.shift === "night" ? "Z report, full day, by channel" : "X report by channel" }}</div>
                            <div v-for="(v, ch) in subs[s.id].input.sales" :key="ch" class="flex justify-between py-0.5">
                              <span class="font-sans text-secondary">{{ CHANNEL_LABEL[ch] }}</span>
                              <span>{{ money(v.gross - v.returns) }}<span v-if="v.returns" class="text-muted"> ({{ money(v.returns) }} ret.)</span></span>
                            </div>
                          </div>
                          <div v-for="t in subs[s.id].input.terminals" :key="t.tid">
                            <div class="mb-1.5 flex justify-between font-sans text-xs text-muted"><span>{{ CHANNEL_LABEL[t.channel] }} machine</span><span class="num">TID {{ t.tid }}</span></div>
                            <div v-for="[k, label] in TERMINAL_FIELDS" :key="k" v-show="t[k]" class="flex justify-between py-0.5">
                              <span class="font-sans text-secondary">{{ label }}</span><span>{{ money(t[k]) }}</span>
                            </div>
                            <div class="flex justify-between border-t border-line pt-1"><span class="font-sans">Total</span><span>{{ money(terminalTotal(t)) }}</span></div>
                          </div>
                        </div>
                      </template>
                      <div v-if="subs[s.id] && subs[s.id].versions.length > 1" class="sm:col-span-2">
                        <div class="mb-1.5 text-xs text-muted">Submitted {{ subs[s.id].versions.length }} times for this shift. The newest counts; earlier ones are kept as they were</div>
                        <div class="overflow-hidden rounded-xl ring-1 ring-line">
                          <div v-for="v in subs[s.id].versions" :key="v.id"
                            :class="cn('grid grid-cols-[1fr_auto_auto_auto] items-center gap-4 px-3 py-2 text-[13px]', v.replacedAt ? 'bg-background text-secondary' : 'bg-card')">
                            <span>Handover {{ v.version }} · {{ v.submittedBy }}, {{ timeOf(v.submittedAt) }}
                              <span class="text-xs text-muted">{{ v.replacedAt ? `· replaced ${timeOf(v.replacedAt)}` : "· counts" }}</span></span>
                            <span class="num">{{ money(v.net) }}</span>
                            <span class="num">{{ money(v.terminal) }}</span>
                            <VarianceChip :value="v.cashDiff" />
                          </div>
                        </div>
                      </div>
                      <div v-else-if="!subs[s.id]" class="h-64 animate-pulse rounded-xl bg-raised sm:col-span-2" />
                      <div v-if="subs[s.id]" class="border-t border-line pt-4 sm:col-span-2">
                        <button v-if="removing !== s.id" class="press h-9 rounded-lg px-3 text-[13px] text-negative hover:bg-negative-soft" @click="removing = s.id; removeError = ''">
                          Remove this handover and reopen the shift
                        </button>
                        <div v-else role="alertdialog" :aria-labelledby="`rm-sub-${s.id}`" class="rounded-[10px] bg-negative-soft px-4 py-3 text-[13px] text-negative">
                          <p :id="`rm-sub-${s.id}`" class="font-medium">Remove the {{ SHIFT_LABEL[s.shift].toLowerCase() }} handover of {{ dayLabel(s.businessDate) }}{{ subs[s.id].versions.length > 1 ? ` (all ${subs[s.id].versions.length} entries)` : "" }}?</p>
                          <p class="mt-1">The store can then enter this shift again. A copy of what's removed is kept on the server.</p>
                          <p v-if="s.shift === 'morning' && detail.submissions.some((x) => x.businessDate === s.businessDate && x.shift === 'night')" class="mt-1 font-medium">
                            This day's night is already in. Without the morning, the night will count the whole day's sales.
                          </p>
                          <p v-if="removeError" class="mt-1">{{ removeError }}</p>
                          <div class="mt-3 flex gap-2">
                            <button class="press h-9 rounded-lg bg-negative px-3 font-medium text-white disabled:opacity-60" :disabled="removeBusy" @click="removeShift(s.id)">Remove and reopen</button>
                            <button class="press h-9 rounded-lg px-3 text-secondary hover:bg-card" @click="removing = null">Keep</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                </ul>
                <p v-if="!detail.submissions.length" class="px-4 py-10 text-center text-sm text-secondary">No handovers in this period</p>
              </div>
            </template>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-enter-active, .drawer-leave-active { transition: opacity 320ms var(--ease-drawer); }
.drawer-enter-active .drawer-panel, .drawer-leave-active .drawer-panel { transition: transform 380ms var(--ease-drawer); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; }
.drawer-enter-from .drawer-panel, .drawer-leave-to .drawer-panel { transform: translateX(100%); }
</style>
