<script setup lang="ts">
import FlickeringGrid from "@/components/inspira/FlickeringGrid.vue";

interface Props {
  squareSize?: number;
  gridGap?: number;
  color?: string;
  maxOpacity?: number;
  flickerChance?: number;
}

const props = withDefaults(defineProps<Props>(), {
  squareSize: 4,
  gridGap: 6,
  color: "#23715f",
  maxOpacity: 0.5,
  flickerChance: 0.1,
});
</script>

<!-- sits fixed behind every page; pages paint on top of it -->
<template>
  <div class="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    <FlickeringGrid
      class="relative inset-0 z-0 h-full w-full mask-[radial-gradient(450px_circle_at_center,white,transparent)]"
      :square-size="props.squareSize"
      :grid-gap="props.gridGap"
      :color="props.color"
      :max-opacity="props.maxOpacity"
      :flicker-chance="props.flickerChance"
    />
  </div>
</template>
