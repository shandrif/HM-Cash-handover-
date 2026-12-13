<script setup lang="ts">
import { ref, watch } from "vue";
import { cn } from "@/lib/utils";

const props = defineProps<{ label?: string; disabled?: boolean; class?: string; id?: string; large?: boolean }>();
const model = defineModel<number>({ required: true });

const fmt = (v: number) => (v ? String(v) : "");
const text = ref(fmt(model.value));
watch(model, (v) => { if (Number(text.value || 0) !== v) text.value = fmt(v); });

function onInput(e: Event) {
  // accept digits and one decimal point; Arabic-Indic digits are normalised
  let v = (e.target as HTMLInputElement).value
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/,/g, ".")
    .replace(/[^\d.]/g, "");
  const [a, ...rest] = v.split(".");
  v = rest.length ? `${a}.${rest.join("").slice(0, 2)}` : a;
  text.value = v;
  (e.target as HTMLInputElement).value = v;
  model.value = Number(v) || 0;
}
</script>

<template>
  <label :for="id" :class="cn('group flex flex-col gap-1.5', props.class)">
    <span v-if="label" class="text-[13px] text-secondary">{{ label }}</span>
    <span
      :class="cn(
        'flex items-center rounded-[10px] border border-line-strong bg-card pr-3 transition-[border-color,box-shadow] duration-150',
        'focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-soft)]',
        disabled && 'bg-raised opacity-70',
        large ? 'h-14' : 'h-11',
      )"
    >
      <input
        :id="id"
        :value="text"
        :disabled="disabled"
        inputmode="decimal"
        autocomplete="off"
        placeholder="0.00"
        :class="cn('num w-full min-w-0 bg-transparent pl-3 text-right outline-none placeholder:text-muted/60 disabled:cursor-not-allowed', large ? 'text-xl' : 'text-[15px]')"
        @input="onInput"
        @focus="($event.target as HTMLInputElement).select()"
      />
      <span class="num pl-2 text-xs text-muted">SAR</span>
    </span>
  </label>
</template>
