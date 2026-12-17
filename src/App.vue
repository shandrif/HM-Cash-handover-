<script setup lang="ts">
import { watch } from "vue";
import { useRouter } from "vue-router";
import { me, meLoaded } from "./lib/api";
import BackgroundGrid from "./components/BackgroundGrid.vue";

const router = useRouter();
// a 401 anywhere clears `me`; send the person back to sign in
watch(me, (v) => { if (meLoaded.value && !v && router.currentRoute.value.path !== "/login") router.push("/login"); });
</script>

<template>
  <BackgroundGrid />
  <div class="relative z-10">
    <RouterView v-slot="{ Component }">
      <Transition name="page" mode="out-in">
        <component :is="Component" :key="$route.path" />
      </Transition>
    </RouterView>
  </div>
</template>

<style>
.page-enter-active { transition: opacity 260ms var(--ease), transform 260ms var(--ease); }
.page-leave-active { transition: opacity 120ms var(--ease); }
.page-enter-from { opacity: 0; transform: translateY(-6px); }
.page-leave-to { opacity: 0; }
</style>
