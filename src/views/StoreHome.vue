<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ChevronRight, LogOut, Sun, Moon, Lock } from "lucide-vue-next";
import type { StoreToday, ShiftSlot } from "@shared/api";
import { api, me } from "@/lib/api";
import { countdown, dayLabel, money, SHIFT_DUE, SHIFT_LABEL, timeOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import Logo from "@/components/Logo.vue";
import VarianceChip from "@/components/VarianceChip.vue";
import BorderBeam from "@/components/inspira/BorderBeam.vue";

const router = useRouter();
const data = ref<StoreToday | null>(null);
// the shift to fill in next: the first one still open and not handed over
const dueNext = computed(() => data.value?.slots.find((s) => !s.submission && s.editable)?.shift ?? null);
const error = ref("");
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;

onMounted(async () => {
  timer = setInterval(() => (now.value = Date.now()), 30_000);
  try { data.value = await api<StoreToday>("/store/today"); } catch (e: any) { error.value = e.message; }
});
onUnmounted(() => clearInterval(timer));

async function signOut() {
  await api("/logout", { method: "POST" }).catch(() => {});
  me.value = null;
}

function status(slot: ShiftSlot) {
  if (slot.submission) {
    return { tone: slot.submission.late ? "warning" : "done", text: `Submitted ${timeOf(slot.submission.submittedAt)}${slot.submission.version > 1 ? " · resubmitted" : ""}${slot.submission.late ? " · late" : ""}` };
  }
  // the morning has no due time: the store hands over when it suits them
  if (slot.shift === "morning") return { tone: "open", text: "Submit at a time that suits you" };
  const left = slot.deadline - now.value;
  if (left < 0) return { tone: "late", text: `Overdue by ${countdown(-left)}` };
  return { tone: left < 3600_000 ? "soon" : "open", text: `${countdown(left)} left` };
}

const history = computed(() => {
  if (!data.value) return [];
  const byDate = new Map<string, typeof data.value.history>();
  for (const s of data.value.history) {
    if (s.businessDate === data.value.businessDate) continue;
    byDate.set(s.businessDate, [...(byDate.get(s.businessDate) ?? []), s]);
  }
  return [...byDate.entries()].map(([date, subs]) => ({
    date,
    morning: subs.find((s) => s.shift === "morning"),
    night: subs.find((s) => s.shift === "night"),
    net: subs.reduce((a, s) => a + s.net, 0),
  }));
});

const open = (slot: ShiftSlot) => router.push(`/shift/${data.value!.businessDate}/${slot.shift}`);
</script>

<template>
  <div class="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4 pb-12 sm:px-6">
    <header class="flex h-16 items-center justify-between">
      <Logo />
      <span class="flex items-center gap-1">
        <RouterLink to="/password" class="press flex h-9 items-center rounded-lg px-3 text-sm text-secondary hover:bg-raised hover:text-foreground">Password</RouterLink>
        <button class="press flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-secondary hover:bg-raised hover:text-foreground" @click="signOut">
          <LogOut class="size-4" :stroke-width="1.5" /> Sign out
        </button>
      </span>
    </header>

    <section class="pt-6 sm:pt-10">
      <p class="text-sm text-secondary">{{ me?.store?.code }} · {{ me?.store?.name }}, {{ me?.store?.city }}</p>
      <p v-if="me?.store?.test" class="mt-2 inline-block rounded-md bg-warning-soft px-2 py-1 text-[13px] text-warning">Test store: anything entered here is not part of the real figures</p>
      <h1 class="mt-1 text-[28px] leading-tight font-medium tracking-[-0.02em] sm:text-[32px]">
        {{ data ? dayLabel(data.businessDate, { weekday: "long", day: "numeric", month: "long" }) : "Today" }}
      </h1>
    </section>

    <p v-if="error" class="mt-6 rounded-xl bg-negative-soft p-4 text-sm text-negative">{{ error }}</p>

    <!-- today's two shifts -->
    <section class="mt-6 grid gap-3 sm:grid-cols-2">
      <template v-if="data">
        <button
          v-for="(slot, i) in data.slots"
          :key="slot.shift"
          :style="{ animationDelay: `${i * 50}ms` }"
          :class="cn('press group relative flex animate-in flex-col rounded-2xl border bg-card p-5 text-left fade-in slide-in-from-bottom-2 duration-500 fill-mode-both',
            dueNext === slot.shift ? 'border-accent/30 hover:border-accent/50' : 'border-line hover:border-line-strong')"
          @click="open(slot)"
        >
          <BorderBeam v-if="dueNext === slot.shift" :size="120" :duration="8" :border-width="1.5" color-from="#23715f" color-to="#d4b38b" />
          <span class="flex items-center justify-between">
            <span class="flex items-center gap-2.5 font-medium">
              <component :is="slot.shift === 'morning' ? Sun : Moon" class="size-[18px] text-secondary" :stroke-width="1.5" />
              {{ SHIFT_LABEL[slot.shift] }} shift
            </span>
            <span class="num text-xs text-muted">{{ SHIFT_DUE[slot.shift] }}</span>
          </span>

          <template v-if="slot.submission">
            <span class="mt-6 flex items-end justify-between gap-3">
              <span>
                <span class="block text-[13px] text-secondary">{{ slot.shift === "night" ? "Night sales" : "Sales" }}</span>
                <span class="num mt-1 block text-[22px] leading-none">{{ money(slot.submission.net) }}</span>
              </span>
              <VarianceChip :value="slot.submission.cashDiff" size="md" label />
            </span>
            <span v-if="slot.submission.day" class="mt-3 flex items-center justify-between gap-3 border-t border-dashed border-line pt-3 text-[13px]">
              <span class="text-secondary">Whole day</span>
              <VarianceChip :value="slot.submission.day.cashDiff" />
            </span>
          </template>
          <template v-else>
            <span class="mt-6 block text-[22px] leading-none font-medium tracking-[-0.01em]">Not submitted</span>
          </template>

          <span class="mt-5 flex items-center justify-between border-t border-line pt-4 text-[13px]">
            <span :class="cn('flex items-center gap-2',
              status(slot).tone === 'done' && 'text-accent',
              status(slot).tone === 'warning' && 'text-warning',
              status(slot).tone === 'late' && 'text-negative',
              status(slot).tone === 'soon' && 'text-warning',
              status(slot).tone === 'open' && 'text-secondary')">
              <span class="relative flex size-2">
                <span v-if="!slot.submission && status(slot).tone !== 'late'" class="absolute inset-0 animate-ping rounded-full bg-current opacity-40" />
                <span class="relative size-2 rounded-full bg-current" />
              </span>
              {{ status(slot).text }}
            </span>
            <span class="flex items-center gap-1 font-medium text-foreground">
              <template v-if="slot.submission && !slot.editable"><Lock class="size-3.5 text-muted" :stroke-width="1.5" /> View</template>
              <template v-else>{{ slot.submission ? "View" : "Start" }}</template>
              <ChevronRight class="size-4 text-muted transition-transform group-hover:translate-x-0.5" :stroke-width="1.5" />
            </span>
          </span>
        </button>
      </template>
      <template v-else>
        <div v-for="i in 2" :key="i" class="h-[188px] animate-pulse rounded-2xl bg-raised" />
      </template>
    </section>

    <!-- last 14 days -->
    <section v-if="history.length" class="mt-10">
      <h2 class="text-sm font-medium">Last 14 days</h2>
      <div class="mt-3 overflow-hidden rounded-2xl border border-line bg-card">
        <div class="hidden grid-cols-[1fr_120px_120px_120px] gap-3 border-b border-line px-5 py-2.5 text-xs text-muted sm:grid">
          <span>Date</span><span class="text-right">Net sales</span><span class="text-right">Morning</span><span class="text-right">Night</span>
        </div>
        <ul class="divide-y divide-line">
          <li v-for="d in history" :key="d.date" class="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-5 py-3 sm:grid-cols-[1fr_120px_120px_120px]">
            <span class="text-sm">{{ dayLabel(d.date) }}</span>
            <span class="num text-right text-sm text-secondary">{{ money(d.net) }}</span>
            <span class="flex items-center gap-2 text-xs text-muted sm:justify-end">
              <span class="sm:hidden">Morning</span>
              <RouterLink :to="`/shift/${d.date}/morning`" class="press rounded-md px-1 hover:bg-raised" :aria-label="`Open morning of ${dayLabel(d.date)}`">
                <VarianceChip v-if="d.morning" :value="d.morning.cashDiff" />
                <span v-else class="text-negative underline underline-offset-2">Missing</span>
              </RouterLink>
            </span>
            <span class="flex items-center justify-end gap-2 text-xs text-muted">
              <span class="sm:hidden">Night</span>
              <RouterLink :to="`/shift/${d.date}/night`" class="press rounded-md px-1 hover:bg-raised" :aria-label="`Open night of ${dayLabel(d.date)}`">
                <VarianceChip v-if="d.night" :value="d.night.cashDiff" />
                <span v-else class="text-negative underline underline-offset-2">Missing</span>
              </RouterLink>
            </span>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
