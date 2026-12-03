export default defineNuxtRouteMiddleware(async () => {
  const requestFetch = useRequestFetch();
  const { unlocked } = await requestFetch<{ unlocked: boolean; role: "ADMIN" | "MANAGER" | "BARBER" | null }>("/api/admin/status");
  if (!unlocked) {
    return navigateTo("/admin/login", { replace: true });
  }
});
