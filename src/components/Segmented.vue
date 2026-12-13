<script setup lang="ts" generic="T extends string">
// Shared-layout active pill, after Inspira UI AnimatedTabs (motion-v layoutId),
// with the bounce removed: this control is used many times a day.
import { motion } from "motion-v";
import { useId } from "vue";
import { cn } from "@/lib/utils";

defineProps<{ options: { value: T; label: string }[]; class?: string; size?: "sm" | "md" }>();
const model = defineModel<T>({ required: true });
const id = useId();
</script>

<template>
  <div
    role="tablist"
    :class="cn('inline-flex items-center gap-0.5 rounded-[10px] bg-sunken p-0.5', $props.class)"
  >
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="tab"
      :aria-selected="model === o.value"
      :class="cn(
        'press relative rounded-lg px-3 font-medium transition-colors',
        size === 'sm' ? 'h-7 text-[13px]' : 'h-8 text-sm',
        model === o.value ? 'text-foreground' : 'text-secondary hover:text-foreground',
      )"
      @click="model = o.value"
    >
      <motion.span
        v-if="model === o.value"
        :layout-id="`seg-${id}`"
        :transition="{ type: 'spring', bounce: 0, duration: 0.32 }"
        class="absolute inset-0 rounded-lg bg-card shadow-[0_1px_2px_rgba(31,27,22,0.08),0_0_0_1px_rgba(31,27,22,0.06)]"
      />
      <span class="relative">{{ o.label }}</span>
    </button>
  </div>
</template>
