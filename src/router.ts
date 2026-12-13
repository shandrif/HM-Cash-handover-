import { createRouter, createWebHistory } from "vue-router";
import { loadMe, me, meLoaded } from "./lib/api";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: () => import("./views/Login.vue"), meta: { public: true } },
    { path: "/", component: () => import("./views/StoreHome.vue"), meta: { role: "store" } },
    { path: "/shift/:date/:shift(morning|night)", component: () => import("./views/ShiftForm.vue"), meta: { role: "store" } },
    { path: "/password", component: () => import("./views/ChangePassword.vue") },
    { path: "/admin", component: () => import("./views/Dashboard.vue"), meta: { role: "admin" } },
    { path: "/admin/logins", component: () => import("./views/Logins.vue"), meta: { role: "admin" } },
    { path: "/admin/thresholds", component: () => import("./views/Thresholds.vue"), meta: { role: "admin" } },
    { path: "/:rest(.*)*", redirect: "/" },
  ],
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});

router.beforeEach(async (to) => {
  if (!meLoaded.value) await loadMe();
  const home = () => (me.value!.mustChange ? "/password" : me.value!.role === "admin" ? "/admin" : "/");
  if (to.meta.public) return me.value ? home() : true;
  if (!me.value) return { path: "/login", query: to.fullPath !== "/" ? { next: to.fullPath } : {} };
  if (me.value.mustChange) return to.path === "/password" ? true : "/password";
  if (to.meta.role === "store" && me.value.role === "admin") return "/admin";
  if (to.meta.role === "admin" && me.value.role !== "admin") return "/";
  return true;
});
