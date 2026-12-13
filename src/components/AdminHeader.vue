<script setup lang="ts">
import { LogOut } from "lucide-vue-next";
import { api, me } from "@/lib/api";
import Logo from "./Logo.vue";

const links = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/logins", label: "Stores and logins" },
  { to: "/admin/thresholds", label: "Thresholds" },
];

async function signOut() {
  await api("/logout", { method: "POST" }).catch(() => {});
  me.value = null;
}
</script>

<template>
  <header class="sticky top-0 z-20 border-b border-line bg-background/90 backdrop-blur">
    <div class="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8">
      <div class="flex min-w-0 items-center gap-6">
        <Logo />
        <nav class="hidden items-center gap-1 md:flex">
          <RouterLink v-for="l in links" :key="l.to" :to="l.to"
            class="flex h-8 items-center rounded-lg px-3 text-sm text-secondary transition-colors hover:text-foreground"
            exact-active-class="bg-raised text-foreground">{{ l.label }}</RouterLink>
        </nav>
      </div>
      <div class="flex items-center gap-1">
        <span class="hidden text-sm text-muted lg:inline">{{ me?.name }}</span>
        <RouterLink to="/password" class="press flex h-9 items-center rounded-lg px-3 text-sm text-secondary hover:bg-raised hover:text-foreground">Password</RouterLink>
        <button class="press grid size-9 place-items-center rounded-lg text-secondary hover:bg-raised hover:text-foreground" aria-label="Sign out" @click="signOut">
          <LogOut class="size-4" :stroke-width="1.5" />
        </button>
      </div>
    </div>
    <nav class="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden">
      <RouterLink v-for="l in links" :key="l.to" :to="l.to"
        class="flex h-8 shrink-0 items-center rounded-lg px-3 text-sm text-secondary"
        exact-active-class="bg-raised text-foreground">{{ l.label }}</RouterLink>
    </nav>
  </header>
</template>
