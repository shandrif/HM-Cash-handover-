<script setup lang="ts">
// Adapted from Inspira UI NumberTicker (MIT, github.com/unovue/inspira-ui),
// itself ported from Magic UI. Changes: local cn(), our number format, tweens from the
// previous value instead of 0 so period switches read as a change, not a reload.
import { TransitionPresets, useElementVisibility, useTransition } from "@vueuse/core";
import { computed, ref, watch } from "vue";
import { cn } from "@/lib/utils";

const props = withDefaults(defineProps<{
  value?: number;
  duration?: number;
  delay?: number;
  decimalPlaces?: number;
  class?: string;
}>(), { value: 0, delay: 0, duration: 700, decimalPlaces: 2 });

const spanRef = ref<HTMLSpanElement>();
const target = ref(0);
const output = useTransition(target, {
  delay: props.delay,
  duration: props.duration,
  transition: TransitionPresets.easeOutCubic,
});

const text = computed(() =>
  new Intl.NumberFormat("en-US", {
    minimumFractionDigits: props.decimalPlaces,
    maximumFractionDigits: props.decimalPlaces,
  }).format(Number(output.value.toFixed(props.decimalPlaces))),
);

const visible = useElementVisibility(spanRef, { threshold: 0 });
const seen = ref(false);
watch(visible, (v) => {
  if (v && !seen.value) { seen.value = true; target.value = props.value; }
}, { immediate: true });
watch(() => props.value, (v) => { if (seen.value) target.value = v; });
</script>

<template>
  <span ref="spanRef" :class="cn('inline-block tabular-nums', props.class)">{{ text }}</span>
</template>
