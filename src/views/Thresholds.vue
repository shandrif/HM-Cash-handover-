<script setup lang="ts">
import { computed, ref } from "vue";
import { Check, Loader2 } from "lucide-vue-next";
import { DEFAULT_SETTINGS, SETTINGS_LIMITS, type Settings } from "@shared/recon";
import { api, me, settings } from "@/lib/api";
import AdminHeader from "@/components/AdminHeader.vue";

// percentages are edited as whole numbers (65 %) and stored as fractions (0.65)
const PERCENT: (keyof Settings)[] = ["cashShareRatio", "cashShareMinDrop", "linkedMatch"];
const toForm = (s: Settings) =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, PERCENT.includes(k as keyof Settings) ? Math.round(v * 1000) / 10 : v])) as Settings;
const form = ref<Settings>(toForm(settings.value));
const busy = ref(false);
const saved = ref(false);
const error = ref("");

const fields: { key: keyof Settings; label: string; unit: string; help: string }[] = [
  { key: "tolerance", label: "Balanced within", unit: "SAR", help: "A shift's cash or card variance inside ± this counts as balanced. Outside it, staff must add a note and the shift is flagged" },
  { key: "high", label: "High severity above", unit: "SAR", help: "A shortage, overage or card mismatch beyond this is marked high and listed first" },
  { key: "cashShareRatio", label: "Cash share alert below", unit: "% of usual", help: "Flags a day when the store's cash share of sales falls under this share of its own 14-day average, a sign of sales not being rung up" },
  { key: "cashShareMinDrop", label: "…and at least", unit: "points lower", help: "Ignores small swings: the drop must also be at least this many percentage points" },
  { key: "linkedMatch", label: "Cash and card linked within", unit: "%", help: "When cash and card are both off in the same direction by amounts this close, they're flagged together: a card sale settled in cash" },
];

const changed = computed(() => JSON.stringify(form.value) !== JSON.stringify(toForm(settings.value)));
const limits = (k: keyof Settings) => SETTINGS_LIMITS[k].map((v) => (PERCENT.includes(k) ? v * 100 : v));

async function save() {
  error.value = "";
  busy.value = true;
  try {
    const body = Object.fromEntries(Object.entries(form.value).map(([k, v]) => [k, PERCENT.includes(k as keyof Settings) ? Number(v) / 100 : Number(v)]));
    const next = await api<Settings>("/admin/settings", { method: "PUT", json: body });
    if (me.value) me.value = { ...me.value, settings: next };
    form.value = toForm(next);
    saved.value = true;
    setTimeout(() => (saved.value = false), 2400);
  } catch (e: any) { error.value = e.message; }
  finally { busy.value = false; }
}
</script>

<template>
  <div class="min-h-dvh">
    <AdminHeader />
    <main class="mx-auto max-w-3xl px-4 pb-16 sm:px-8">
      <section class="pt-8">
        <h1 class="text-[28px] leading-tight font-medium tracking-[-0.02em]">Thresholds</h1>
        <p class="mt-2 text-secondary">What counts as balanced, and what gets flagged for review. Changes apply to every store and to past days on the dashboard</p>
      </section>

      <form class="mt-8 divide-y divide-line rounded-2xl border border-line bg-card" @submit.prevent="save">
        <label v-for="f in fields" :key="f.key" class="grid gap-3 p-5 sm:grid-cols-[1fr_200px] sm:items-center sm:gap-8 sm:p-6">
          <span>
            <span class="block font-medium">{{ f.label }}</span>
            <span class="mt-1 block text-[13px] text-secondary">{{ f.help }}</span>
          </span>
          <span class="flex h-11 items-center rounded-[10px] border border-line-strong bg-card pr-3 transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-soft)]">
            <input v-model.number="form[f.key]" type="number" inputmode="decimal" step="any" :min="limits(f.key)[0]" :max="limits(f.key)[1]" required
              class="num w-full min-w-0 bg-transparent pl-3 text-right text-[15px] outline-none" />
            <span class="pl-2 text-xs whitespace-nowrap text-muted">{{ f.unit }}</span>
          </span>
        </label>

        <div class="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
          <button type="button" class="text-sm text-secondary hover:text-foreground" @click="form = toForm(DEFAULT_SETTINGS)">Restore defaults</button>
          <span class="flex items-center gap-3">
            <span v-if="error" class="text-sm text-negative" role="alert">{{ error }}</span>
            <span v-if="saved" class="flex items-center gap-1.5 text-sm text-accent"><Check class="size-4" :stroke-width="2" />Saved</span>
            <button type="submit" :disabled="busy || !changed"
              class="press flex h-10 items-center gap-2 rounded-[10px] bg-accent px-5 font-medium text-white hover:bg-accent-hover disabled:opacity-50">
              <Loader2 v-if="busy" class="size-4 animate-spin" :stroke-width="1.5" /> Save thresholds
            </button>
          </span>
        </div>
      </form>
    </main>
  </div>
</template>
