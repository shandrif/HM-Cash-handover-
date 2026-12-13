import { computed, ref } from "vue";
import { DEFAULT_SETTINGS } from "@shared/recon";
import type { Me } from "@shared/api";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const me = ref<Me | null>(null);
export const meLoaded = ref(false);

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: init?.json !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/login") me.value = null;
    throw new ApiError(res.status, data.error ?? "Could not reach the server");
  }
  return data as T;
}

export async function loadMe() {
  try { me.value = await api<Me>("/me"); } catch { me.value = null; }
  meLoaded.value = true;
  return me.value;
}

/** Head office's thresholds, as sent with the session */
export const settings = computed(() => me.value?.settings ?? DEFAULT_SETTINGS);
