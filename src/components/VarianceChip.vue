<script setup lang="ts">
// Signature detail: a variance reads like a till slip line — mono figure, sign, SAR.
import { computed } from "vue";
import { settings } from "@/lib/api";
import { signed } from "@/lib/format";
import { cn } from "@/lib/utils";

const props = defineProps<{ value: number; size?: "sm" | "md"; label?: boolean }>();
const state = computed(() => Math.abs(props.value) <= settings.value.tolerance ? "ok" : props.value < 0 ? "short" : "over");
const text = computed(() => ({ ok: "Balanced", short: "Short", over: "Over" })[state.value]);
</script>

<template>
  <span
    :class="cn(
      'num inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-1.5',
      size === 'md' ? 'h-7 text-[13px]' : 'h-6 text-xs',
      state === 'ok' && 'bg-accent-soft text-accent',
      state === 'short' && 'bg-negative-soft text-negative',
      state === 'over' && 'bg-warning-soft text-warning',
    )"
  >
    <span v-if="label" class="font-sans font-medium">{{ text }}</span>
    {{ signed(value) }}
  </span>
</template>
