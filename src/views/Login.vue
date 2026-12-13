<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Loader2 } from "lucide-vue-next";
import type { Me } from "@shared/api";
import { api, ApiError, me } from "@/lib/api";
import Logo from "@/components/Logo.vue";

const route = useRoute();
const router = useRouter();
const username = ref("");
const password = ref("");
const error = ref("");
const busy = ref(false);

async function submit() {
  error.value = "";
  busy.value = true;
  try {
    me.value = await api<Me>("/login", { method: "POST", json: { username: username.value, password: password.value } });
    const next = typeof route.query.next === "string" && route.query.next.startsWith("/") ? route.query.next : null;
    router.replace(me.value.mustChange ? "/password" : next ?? (me.value.role === "admin" ? "/admin" : "/"));
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : "Could not reach the server";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
    <section class="flex flex-col px-6 py-8 sm:px-12">
      <Logo />
      <div class="flex flex-1 items-center">
        <form class="w-full max-w-sm py-12" @submit.prevent="submit">
          <h1 class="text-[28px] leading-tight font-medium tracking-[-0.02em]">Cash handover</h1>
          <p class="mt-2 text-secondary">Morning shift by 14:00, night shift by 02:00</p>

          <label class="mt-8 flex flex-col gap-1.5">
            <span class="text-[13px] text-secondary">Store ID or username</span>
            <input v-model="username" autocomplete="username" autocapitalize="none" required
              class="h-11 rounded-[10px] border border-line-strong bg-card px-3 outline-none transition-[border-color,box-shadow] focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]" />
          </label>
          <label class="mt-4 flex flex-col gap-1.5">
            <span class="text-[13px] text-secondary">Password</span>
            <input v-model="password" type="password" autocomplete="current-password" required
              class="h-11 rounded-[10px] border border-line-strong bg-card px-3 outline-none transition-[border-color,box-shadow] focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]" />
          </label>

          <p v-if="error" class="mt-4 text-sm text-negative" role="alert">{{ error }}</p>

          <button type="submit" :disabled="busy"
            class="press mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-foreground font-medium text-background hover:bg-foreground/90 disabled:opacity-70">
            <Loader2 v-if="busy" class="size-4 animate-spin" :stroke-width="1.5" />
            Sign in
          </button>
        </form>
      </div>
      <p class="text-xs text-muted">Forgot the password? Ask your area manager</p>
    </section>

    <!-- the slip, as a preview of what the shift form produces -->
    <aside class="relative hidden items-center justify-center overflow-hidden bg-sunken lg:flex">
      <div class="w-[340px] rotate-[-2deg]">
        <div class="torn rounded-t-[14px] bg-paper px-6 pt-6 shadow-[0_24px_48px_-16px_rgba(31,27,22,0.25)] ring-1 ring-black/[0.04]">
          <div class="flex items-start justify-between">
            <div>
              <div class="font-semibold">Night shift handover</div>
              <div class="text-[13px] text-secondary">Handover to Faisal, 01:42</div>
            </div>
            <span class="mt-1 h-1.5 w-10 rounded-full bg-tan" />
          </div>
          <dl class="num mt-6 space-y-2 text-[13px]">
            <div class="flex justify-between"><dt class="text-secondary">Net sales</dt><dd>11,284.50</dd></div>
            <div class="flex justify-between text-secondary"><dt>− Delivery apps</dt><dd>512.00</dd></div>
            <div class="flex justify-between text-secondary"><dt>− App payments</dt><dd>241.00</dd></div>
            <div class="flex justify-between text-secondary"><dt>− Card machines</dt><dd>8,644.00</dd></div>
            <div class="flex justify-between border-t border-dashed border-line-strong pt-2"><dt>Expected cash</dt><dd>1,887.50</dd></div>
            <div class="flex justify-between"><dt>Counted cash</dt><dd>1,890.00</dd></div>
          </dl>
          <div class="mt-4 flex items-baseline justify-between border-t border-dashed border-line-strong pt-4 text-accent">
            <span class="text-sm font-medium">Balanced</span>
            <span class="num text-[28px] leading-none font-medium">+2.50 <span class="text-xs">SAR</span></span>
          </div>
        </div>
      </div>
    </aside>
  </main>
</template>
