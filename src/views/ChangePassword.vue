<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { Check, Loader2 } from "lucide-vue-next";
import type { Me } from "@shared/api";
import { api, me } from "@/lib/api";
import { cn } from "@/lib/utils";
import Logo from "@/components/Logo.vue";

const router = useRouter();
const current = ref("");
const next = ref("");
const confirm = ref("");
const error = ref("");
const busy = ref(false);
const forced = computed(() => !!me.value?.mustChange);

// the same rules the server checks, shown as the person types
const rules = computed(() => [
  { ok: next.value.length >= 10, text: "At least 10 characters" },
  { ok: !!next.value && !next.value.toLowerCase().includes(me.value?.username ?? "\u0000"), text: "Doesn't include the username" },
  { ok: new Set(next.value).size >= 5, text: "Varied characters" },
  { ok: !!next.value && next.value === confirm.value, text: "Both entries match" },
]);
const ready = computed(() => current.value && rules.value.every((r) => r.ok));

async function submit() {
  if (!ready.value) return;
  error.value = "";
  busy.value = true;
  try {
    me.value = await api<Me>("/password", { method: "POST", json: { current: current.value, next: next.value } });
    router.replace(me.value.role === "admin" ? "/admin" : "/");
  } catch (e: any) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function signOut() {
  await api("/logout", { method: "POST" }).catch(() => {});
  me.value = null;
}

const field = "h-11 rounded-[10px] border border-line-strong bg-card px-3 outline-none transition-[border-color,box-shadow] focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]";
</script>

<template>
  <main class="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-8">
    <div class="flex items-center justify-between">
      <Logo />
      <button v-if="forced" class="text-sm text-secondary hover:text-foreground" @click="signOut">Sign out</button>
      <button v-else class="text-sm text-secondary hover:text-foreground" @click="router.back()">Cancel</button>
    </div>

    <form class="flex flex-1 flex-col justify-center py-12" @submit.prevent="submit">
      <p class="text-sm text-secondary">{{ me?.store ? `${me.store.code} · ${me.store.name}` : me?.name }}</p>
      <h1 class="mt-1 text-[28px] leading-tight font-medium tracking-[-0.02em]">{{ forced ? "Set your own password" : "Change password" }}</h1>
      <p v-if="forced" class="mt-2 text-secondary">The password you were given works once. Choose one only your team knows</p>

      <label class="mt-8 flex flex-col gap-1.5">
        <span class="text-[13px] text-secondary">{{ forced ? "Password you were given" : "Current password" }}</span>
        <input v-model="current" type="password" autocomplete="current-password" required :class="field" />
      </label>
      <label class="mt-4 flex flex-col gap-1.5">
        <span class="text-[13px] text-secondary">New password</span>
        <input v-model="next" type="password" autocomplete="new-password" required :class="field" />
      </label>
      <label class="mt-4 flex flex-col gap-1.5">
        <span class="text-[13px] text-secondary">New password again</span>
        <input v-model="confirm" type="password" autocomplete="new-password" required :class="field" />
      </label>

      <ul class="mt-4 space-y-1.5 text-[13px]">
        <li v-for="r in rules" :key="r.text" :class="cn('flex items-center gap-2 transition-colors', r.ok ? 'text-accent' : 'text-muted')">
          <Check class="size-3.5" :stroke-width="r.ok ? 2 : 1.5" /> {{ r.text }}
        </li>
      </ul>

      <p v-if="error" class="mt-4 text-sm text-negative" role="alert">{{ error }}</p>

      <button type="submit" :disabled="busy || !ready"
        class="press mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-foreground font-medium text-background hover:bg-foreground/90 disabled:opacity-50">
        <Loader2 v-if="busy" class="size-4 animate-spin" :stroke-width="1.5" />
        Save password
      </button>
    </form>
  </main>
</template>
