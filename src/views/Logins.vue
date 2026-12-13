<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { Copy, Download, KeyRound, Loader2, Search, Upload, UserPlus, X } from "lucide-vue-next";
import type { ImportResult, IssuedLogin, StoreOps, UserRow } from "@shared/api";
import { api, me } from "@/lib/api";
import { lastSeen } from "@/lib/format";
import { cn } from "@/lib/utils";
import AdminHeader from "@/components/AdminHeader.vue";

const users = ref<UserRow[]>([]);
const loading = ref(true);
const error = ref("");
const search = ref("");
const role = ref<"all" | "store" | "admin">("all");

async function load() {
  loading.value = true;
  try { users.value = await api<UserRow[]>("/admin/users"); } catch (e: any) { error.value = e.message; }
  loading.value = false;
}
onMounted(load);

const shown = computed(() => {
  const t = search.value.trim().toLowerCase();
  return users.value.filter((u) => (role.value === "all" || u.role === role.value) &&
    (!t || [u.username, u.name, u.storeCode ?? "", u.city ?? ""].some((v) => v.toLowerCase().includes(t))));
});

// ---- one-time passwords: shown once, right after they're made -------------------------
const issued = ref<{ title: string; logins: IssuedLogin[] } | null>(null);
const copied = ref("");
async function copy(text: string) {
  await navigator.clipboard.writeText(text).catch(() => {});
  copied.value = text;
  setTimeout(() => (copied.value = ""), 1600);
}
function downloadCsv() {
  if (!issued.value) return;
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const csv = ["Username,Store,One-time password", ...issued.value.logins.map((l) => [l.username, l.name, l.password].map(esc).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `logins-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

async function reset(u: UserRow) {
  if (!confirm(`Make a new one-time password for ${u.username}? The current one stops working and they're signed out`)) return;
  try {
    const login = await api<IssuedLogin>(`/admin/users/${u.id}/reset`, { method: "POST" });
    issued.value = { title: `New password for ${u.username}`, logins: [login] };
    load();
  } catch (e: any) { error.value = e.message; }
}

async function toggle(u: UserRow) {
  try {
    await api(`/admin/users/${u.id}`, { method: "PATCH", json: { active: !u.active } });
    u.active = !u.active;
  } catch (e: any) { error.value = e.message; }
}

// ---- new admin ------------------------------------------------------------------------
const adminForm = ref<{ open: boolean; username: string; name: string; busy: boolean; error: string }>({ open: false, username: "", name: "", busy: false, error: "" });
async function addAdmin() {
  const f = adminForm.value;
  f.busy = true; f.error = "";
  try {
    const login = await api<IssuedLogin>("/admin/users", { method: "POST", json: { username: f.username, name: f.name } });
    issued.value = { title: `Admin login for ${login.name}`, logins: [login] };
    adminForm.value = { open: false, username: "", name: "", busy: false, error: "" };
    load();
  } catch (e: any) { f.error = e.message; }
  finally { f.busy = false; }
}

// ---- store list import (pasted from the Ops Structure sheet) --------------------------
const importOpen = ref(false);
const pasted = ref("");
const progress = ref<{ done: number; total: number } | null>(null);
const importMsg = ref("");

type Parsed = StoreOps & { code: string; name: string };
const HEADERS: Record<string, keyof Parsed> = {
  "store id": "code", "store name": "name", region: "region", city: "city",
  "area manager": "areaManager", "regional ops manager": "rom", rom: "rom",
};
const parsed = computed<Parsed[]>(() => {
  const lines = pasted.value.split(/\r?\n/).map((l) => l.split(l.includes("\t") ? "\t" : ",").map((c) => c.trim().replace(/^"|"$/g, "")));
  let order: (keyof Parsed | null)[] = ["code", "name", "region", "city", "areaManager", "rom"];
  const out: Parsed[] = [];
  for (const cells of lines) {
    if (cells.every((c) => !c)) continue;
    const lower = cells.map((c) => c.toLowerCase());
    if (lower.includes("store id")) { order = lower.map((c) => HEADERS[c] ?? null); continue; } // header row
    // the sheet's first column is a running number: skip it when the row has one extra cell
    const row = order.length === 6 && cells.length === 7 && /^\d+$/.test(cells[0]) ? cells.slice(1) : cells;
    const r = Object.fromEntries(order.map((k, i) => [k, row[i] ?? ""]).filter(([k]) => k)) as unknown as Parsed;
    if (r.code && r.name && /^[A-Za-z0-9-]{1,12}$/.test(r.code)) out.push(r);
  }
  return out;
});

async function runImport() {
  const rows = parsed.value;
  importMsg.value = "";
  progress.value = { done: 0, total: rows.length };
  const logins: IssuedLogin[] = [];
  let created = 0, updated = 0;
  try {
    for (let i = 0; i < rows.length; i += 10) { // small batches: each new login costs a password hash
      const r = await api<ImportResult>("/admin/stores/import", { method: "POST", json: { rows: rows.slice(i, i + 10) } });
      logins.push(...r.logins); created += r.created; updated += r.updated;
      progress.value = { done: Math.min(rows.length, i + 10), total: rows.length };
    }
    importMsg.value = `${created} new, ${updated} updated`;
    pasted.value = "";
    if (logins.length) issued.value = { title: `${logins.length} new store ${logins.length === 1 ? "login" : "logins"}`, logins };
    load();
  } catch (e: any) {
    importMsg.value = `Stopped after ${progress.value.done} rows: ${e.message}`;
    if (logins.length) issued.value = { title: `${logins.length} new store logins (import incomplete)`, logins };
  } finally {
    progress.value = null;
  }
}

const field = "h-10 rounded-[10px] border border-line-strong bg-card px-3 text-sm outline-none transition-[border-color,box-shadow] focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]";
</script>

<template>
  <div class="min-h-dvh">
    <AdminHeader />
    <main class="mx-auto max-w-[1200px] px-4 pb-16 sm:px-8">
      <section class="flex flex-col gap-4 pt-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 class="text-[28px] leading-tight font-medium tracking-[-0.02em]">Stores and logins</h1>
          <p class="mt-2 text-secondary">Every login starts with a one-time password and has to set its own at first sign-in</p>
        </div>
        <div class="flex gap-2">
          <button class="press flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-card px-4 text-sm font-medium hover:bg-raised" @click="adminForm.open = !adminForm.open">
            <UserPlus class="size-4" :stroke-width="1.5" /> Add admin
          </button>
          <button class="press flex h-10 items-center gap-2 rounded-[10px] bg-foreground px-4 text-sm font-medium text-background hover:bg-foreground/90" @click="importOpen = !importOpen">
            <Upload class="size-4" :stroke-width="1.5" /> Import store list
          </button>
        </div>
      </section>

      <p v-if="error" class="mt-6 rounded-xl bg-negative-soft p-4 text-sm text-negative">{{ error }}</p>

      <!-- add admin -->
      <form v-if="adminForm.open" class="mt-6 flex animate-in flex-wrap items-end gap-3 rounded-2xl border border-line bg-card p-5 fade-in slide-in-from-top-1 duration-300" @submit.prevent="addAdmin">
        <label class="flex flex-col gap-1.5"><span class="text-[13px] text-secondary">Username</span>
          <input v-model="adminForm.username" required pattern="[a-zA-Z0-9._\-]{3,40}" autocomplete="off" placeholder="first.last" :class="field" /></label>
        <label class="flex min-w-60 flex-1 flex-col gap-1.5"><span class="text-[13px] text-secondary">Name</span>
          <input v-model="adminForm.name" required autocomplete="off" :class="field" /></label>
        <button type="submit" :disabled="adminForm.busy" class="press flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-sm font-medium text-white disabled:opacity-60">
          <Loader2 v-if="adminForm.busy" class="size-4 animate-spin" :stroke-width="1.5" /> Create login
        </button>
        <p v-if="adminForm.error" class="w-full text-sm text-negative">{{ adminForm.error }}</p>
      </form>

      <!-- import -->
      <section v-if="importOpen" class="mt-6 animate-in rounded-2xl border border-line bg-card p-5 fade-in slide-in-from-top-1 duration-300 sm:p-6">
        <h2 class="font-medium">Import the store list</h2>
        <p class="mt-1 text-[13px] text-secondary">
          In the Ops Structure workbook, open the Store List tab, select the rows with the header
          (Store ID, Store Name, Region, City, Area Manager, Regional Ops Manager), copy and paste here.
          Stores are matched by Store ID; new stores get a login named after it, like <span class="num">b01</span>
        </p>
        <textarea v-model="pasted" rows="8" spellcheck="false" placeholder="Paste rows here"
          class="num mt-4 w-full rounded-[10px] border border-line-strong bg-background/60 px-3 py-2.5 text-[13px] outline-none focus:border-accent" />
        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span class="text-sm text-secondary">
            <template v-if="progress">Importing {{ progress.done }} of {{ progress.total }}…</template>
            <template v-else-if="importMsg">{{ importMsg }}</template>
            <template v-else-if="pasted">{{ parsed.length }} {{ parsed.length === 1 ? "store" : "stores" }} found<span v-if="parsed[0]">, first: <span class="num">{{ parsed[0].code }}</span> {{ parsed[0].name }}, {{ parsed[0].city }}, {{ parsed[0].areaManager }}</span></template>
          </span>
          <button :disabled="!parsed.length || !!progress" class="press flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-sm font-medium text-white disabled:opacity-50" @click="runImport">
            <Loader2 v-if="progress" class="size-4 animate-spin" :stroke-width="1.5" /> Import {{ parsed.length || "" }} stores
          </button>
        </div>
      </section>

      <!-- logins -->
      <section class="mt-6 rounded-2xl border border-line bg-card">
        <div class="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
          <h2 class="font-medium">Logins <span class="num ml-1 text-xs font-normal text-muted">{{ shown.length }}</span></h2>
          <div class="flex flex-wrap items-center gap-2">
            <select v-model="role" class="h-9 rounded-lg border border-line-strong bg-card px-3 text-sm outline-none focus:border-accent" aria-label="Role">
              <option value="all">Everyone</option><option value="store">Stores</option><option value="admin">Admins</option>
            </select>
            <label class="relative flex items-center">
              <Search class="pointer-events-none absolute left-2.5 size-4 text-muted" :stroke-width="1.5" />
              <input v-model="search" type="search" placeholder="Search" aria-label="Search logins"
                class="h-9 w-56 rounded-lg border border-line-strong bg-card pr-3 pl-8 text-sm outline-none placeholder:text-muted/70 focus:border-accent" />
            </label>
          </div>
        </div>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full min-w-[760px] text-sm">
            <thead>
              <tr class="border-y border-line text-left text-xs text-muted">
                <th class="py-2.5 pr-3 pl-6 font-normal">Username</th><th class="px-3 font-normal">Store or name</th>
                <th class="px-3 font-normal">Status</th><th class="px-3 font-normal">Last sign-in</th><th class="py-2.5 pr-6 pl-3 text-right font-normal">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              <tr v-if="loading"><td colspan="5" class="px-6 py-8"><div class="h-24 animate-pulse rounded-xl bg-raised" /></td></tr>
              <tr v-for="u in shown" :key="u.id" :class="cn(!u.active && 'text-muted')">
                <td class="num py-3 pr-3 pl-6">{{ u.username }}</td>
                <td class="px-3">
                  <template v-if="u.role === 'store'">{{ u.storeName }} <span class="text-xs text-muted">{{ u.city }}</span></template>
                  <template v-else>{{ u.name }} <span class="ml-1 rounded-md bg-raised px-1.5 py-0.5 text-xs text-secondary">Admin</span></template>
                </td>
                <td class="px-3 text-[13px]">
                  <span v-if="!u.active" class="text-muted">Switched off</span>
                  <span v-else-if="u.mustChange" class="text-warning">Waiting for first sign-in</span>
                  <span v-else class="text-accent">Active</span>
                </td>
                <td class="px-3 text-[13px] text-secondary">{{ lastSeen(u.lastLoginAt) }}</td>
                <td class="py-2 pr-6 pl-3">
                  <span class="flex justify-end gap-1">
                    <button class="press flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-secondary hover:bg-raised hover:text-foreground" @click="reset(u)">
                      <KeyRound class="size-3.5" :stroke-width="1.5" /> New password
                    </button>
                    <button v-if="u.id !== me?.id" class="press flex h-8 items-center rounded-lg px-2.5 text-[13px] text-secondary hover:bg-raised hover:text-foreground" @click="toggle(u)">
                      {{ u.active ? "Switch off" : "Switch on" }}
                    </button>
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>

    <!-- one-time passwords -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="issued" class="fixed inset-0 z-40 grid place-items-center bg-foreground/30 p-4" @click.self="issued = null">
          <div class="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-2xl bg-background shadow-[0_24px_64px_rgba(31,27,22,0.25)]" role="dialog" aria-modal="true">
            <div class="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div>
                <h2 class="font-medium">{{ issued.title }}</h2>
                <p class="mt-1 text-[13px] text-secondary">Shown only now. Share each one privately; it works once and must be changed at first sign-in</p>
              </div>
              <button class="press grid size-8 shrink-0 place-items-center rounded-lg text-secondary hover:bg-raised" aria-label="Close" @click="issued = null"><X class="size-4" :stroke-width="1.5" /></button>
            </div>
            <ul class="flex-1 divide-y divide-line overflow-y-auto px-5">
              <li v-for="l in issued.logins" :key="l.username" class="flex items-center justify-between gap-3 py-2.5">
                <span class="min-w-0"><span class="num block text-sm">{{ l.username }}</span><span class="block truncate text-xs text-muted">{{ l.name }}</span></span>
                <button class="press flex items-center gap-2 rounded-lg bg-card px-2.5 py-1.5 ring-1 ring-line hover:bg-raised" @click="copy(l.password)">
                  <span class="num text-sm">{{ l.password }}</span>
                  <span class="text-xs text-muted">{{ copied === l.password ? "Copied" : "" }}</span><Copy v-if="copied !== l.password" class="size-3.5 text-muted" :stroke-width="1.5" />
                </button>
              </li>
            </ul>
            <div class="flex justify-end gap-2 border-t border-line px-5 py-4">
              <button class="press flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-card px-4 text-sm font-medium hover:bg-raised" @click="downloadCsv">
                <Download class="size-4" :stroke-width="1.5" /> Download CSV
              </button>
              <button class="press h-10 rounded-[10px] bg-foreground px-4 text-sm font-medium text-background" @click="issued = null">Done</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 200ms var(--ease); }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
