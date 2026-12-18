<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Loader2 } from "lucide-vue-next";
import type { Me } from "@shared/api";
import { api, ApiError, me } from "@/lib/api";
import Logo from "@/components/Logo.vue";
import FlickeringGrid from "@/components/inspira/FlickeringGrid.vue";
import BorderBeam from "@/components/inspira/BorderBeam.vue";
import BlurReveal from "@/components/inspira/BlurReveal.vue";
import VariableText from "@/components/inspira/VariableText.vue";

const route = useRoute();
const router = useRouter();
const username = ref("");
const password = ref("");
const error = ref("");
const busy = ref(false);

// text thickens as the pointer comes near it
const aside = ref<HTMLElement | null>(null);
const card = ref<HTMLElement | null>(null);
const vt = { radius: 200, falloff: "linear" as const, staggerDuration: 0.03, from: "'wght' 300", to: "'wght' 700" };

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
  <main class="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
    <!-- left: what the app is for, with the slip the shift form produces -->
    <aside ref="aside" class="relative hidden overflow-hidden bg-sunken lg:flex lg:flex-col">
      <FlickeringGrid class="absolute inset-0 [mask-image:radial-gradient(70%_60%_at_45%_55%,white,transparent)]"
        :square-size="3" :grid-gap="7" color="#23715f" :max-opacity="0.16" :flicker-chance="0.12" />
      <div class="relative z-10 flex flex-1 flex-col px-12 py-10">
        <Logo />
        <div class="flex flex-1 items-center gap-16">
          <BlurReveal :delay="0.12" :duration="0.6" blur="8px" :y-offset="10" class="max-w-sm">
            <p class="text-sm text-secondary">Half Million stores</p>
            <h2 class="mt-2 text-[36px] leading-[1.1] tracking-[-0.025em] whitespace-nowrap">
              <VariableText v-for="line in ['Every shift\'s cash,', 'counted and accounted']" :key="line" :label="line" class="block"
                :container-ref="aside" :radius="vt.radius" :falloff="vt.falloff" :stagger-duration="vt.staggerDuration"
                :from-font-variation-settings="vt.from" :to-font-variation-settings="vt.to" />
            </h2>
            <p class="mt-4 text-secondary">X report when it suits the morning, Z report by 02:00. The card machine reconciliations and the drawer are checked against sales once each handover is submitted</p>
          </BlurReveal>

          <div class="hidden w-[320px] shrink-0 rotate-[-2deg] xl:block" aria-hidden="true">
            <div class="torn rounded-t-[14px] bg-paper px-6 pt-6 shadow-[0_24px_48px_-16px_rgba(31,27,22,0.25)] ring-1 ring-black/[0.04]">
              <div class="flex items-start justify-between">
                <div>
                  <div class="font-semibold">Night shift handover</div>
                  <div class="text-[13px] text-secondary">Z report, 01:42</div>
                </div>
                <span class="mt-1 h-1.5 w-10 rounded-full bg-tan" />
              </div>
              <dl class="num mt-6 space-y-2 text-[13px]">
                <div class="flex justify-between"><dt class="text-secondary">Night sales</dt><dd>15,050.60</dd></div>
                <div class="flex justify-between text-secondary"><dt>− Card machines</dt><dd>11,000.00</dd></div>
                <div class="flex justify-between border-t border-dashed border-line-strong pt-2"><dt>Expected cash</dt><dd>4,050.60</dd></div>
                <div class="flex justify-between"><dt>Counted cash</dt><dd>4,048.60</dd></div>
              </dl>
              <div class="mt-4 flex items-baseline justify-between border-t border-dashed border-line-strong pt-4 text-accent">
                <span class="text-sm font-medium">Balanced</span>
                <span class="num text-[28px] leading-none font-medium">−2.00 <span class="text-xs">SAR</span></span>
              </div>
              <div class="num mt-3 flex justify-between pb-1 text-[13px] text-secondary"><span class="font-sans">Whole day</span><span>+0.50</span></div>
            </div>
          </div>
        </div>
        <p class="text-xs text-muted">Half Million Beverage Company</p>
      </div>
    </aside>

    <!-- right: sign in -->
    <section class="flex flex-col px-6 py-8 sm:px-12">
      <div class="lg:hidden"><Logo /></div>
      <div class="flex flex-1 items-center justify-center">
        <BlurReveal :delay="0" :duration="0.5" blur="6px" :y-offset="0" class="w-full max-w-sm py-12">
          <form ref="card" class="relative rounded-2xl border border-line bg-card p-6 shadow-[0_1px_2px_rgba(31,27,22,0.05),0_16px_40px_-20px_rgba(31,27,22,0.22)] sm:p-8" @submit.prevent="submit">
            <BorderBeam :size="140" :duration="9" :border-width="1.5" color-from="#23715f" color-to="#d4b38b" />
            <h1 class="text-[26px] leading-tight tracking-[-0.02em]">
              <VariableText label="Sign in" :container-ref="card" :radius="vt.radius" :falloff="vt.falloff" :stagger-duration="vt.staggerDuration"
                :from-font-variation-settings="vt.from" :to-font-variation-settings="vt.to" />
            </h1>
            <p class="mt-1.5 text-sm text-secondary">Cash handover for your store</p>

            <label class="mt-7 flex flex-col gap-1.5">
              <span class="text-[13px] text-secondary">Store ID or username</span>
              <input v-model="username" autocomplete="username" autocapitalize="none" required placeholder="b01"
                class="h-11 rounded-[10px] border border-line-strong bg-background/50 px-3 outline-none transition-[border-color,box-shadow] placeholder:text-muted/50 focus:border-accent focus:bg-card focus:shadow-[0_0_0_3px_var(--accent-soft)]" />
            </label>
            <label class="mt-4 flex flex-col gap-1.5">
              <span class="text-[13px] text-secondary">Password</span>
              <input v-model="password" type="password" autocomplete="current-password" required
                class="h-11 rounded-[10px] border border-line-strong bg-background/50 px-3 outline-none transition-[border-color,box-shadow] focus:border-accent focus:bg-card focus:shadow-[0_0_0_3px_var(--accent-soft)]" />
            </label>

            <p v-if="error" class="mt-4 text-sm text-negative" role="alert">{{ error }}</p>

            <button type="submit" :disabled="busy"
              class="press mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-accent font-medium text-white hover:bg-accent/90 disabled:opacity-70">
              <Loader2 v-if="busy" class="size-4 animate-spin" :stroke-width="1.5" />
              Sign in
            </button>
          </form>
          <p class="mt-5 text-center text-xs text-muted">Forgot the password? Ask your area manager</p>
        </BlurReveal>
      </div>
    </section>
  </main>
</template>
