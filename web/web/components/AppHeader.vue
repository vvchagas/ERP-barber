<script setup lang="ts">
type Theme = "light" | "dark" | "high-contrast";
const route = useRoute();
const menuOpen = ref(false);
const theme = useState<Theme>("current-theme", () => "light");
const { customer, refresh, logout } = useCustomerAuth();
const canAccessPanel = computed(() => ["ADMIN", "MANAGER", "BARBER"].includes(customer.value?.role ?? ""));
const panelLabel = computed(() => customer.value?.role === "ADMIN" ? "PAINEL ADMIN" : "PAINEL GESTÃO");
const firstName = computed(() => customer.value?.name.split(/\s+/)[0] ?? "");
const hasVip = computed(() => (customer.value?.subscriptions.length ?? 0) > 0);
const initials = computed(() => customer.value?.name
  .split(/\s+/)
  .slice(0, 2)
  .map((part) => part.charAt(0).toUpperCase())
  .join("") ?? "");

const links = [
  { label: "Início", to: "/" },
  { label: "Agendar", to: "/agendamento" },
  { label: "Planos VIP", to: "/planos" },
  { label: "Configurações", to: "/configuracoes" },
];

function applyTheme(value: Theme): void {
  theme.value = value;
  const root = document.documentElement;
  root.classList.remove("light", "dark", "high-contrast");
  root.classList.add(value);
  root.dataset.theme = value;
  localStorage.setItem("navalha-theme", value);
}

function toggleTheme(): void {
  applyTheme(theme.value === "light" ? "dark" : theme.value === "dark" ? "high-contrast" : "light");
}

watch(menuOpen, (open) => {
  document.body.style.overflow = open ? "hidden" : "";
});

onMounted(async () => {
  const saved = localStorage.getItem("navalha-theme");
  await refresh();
  const preferred = customer.value?.theme;
  const selected = preferred === "dark" || preferred === "high-contrast"
    ? preferred
    : preferred === "light" || saved === "light"
      ? "light"
      : saved === "dark" || saved === "high-contrast" ? saved : "light";
  applyTheme(selected);
  const senior = localStorage.getItem("navalha-senior") === "true";
  document.documentElement.classList.toggle("senior-mode", senior);
});

async function signOut(): Promise<void> {
  if (customer.value?.role === "ADMIN") {
    await $fetch("/api/admin/logout", { method: "POST" }).catch(() => undefined);
  }
  await logout();
  await navigateTo("/");
}

onBeforeUnmount(() => { document.body.style.overflow = ""; });
</script>

<template>
  <header class="fixed inset-x-0 top-0 z-50 border-b-2 border-(--border-color) bg-(--bg-surface) text-(--text-primary)">
    <nav class="mx-auto flex h-18 w-full max-w-7xl items-center justify-between px-4 sm:px-6" aria-label="Navegação principal">
      <NuxtLink to="/" class="flex h-11 items-center" aria-label="NAVALHA & CORTE - Início">
        <img src="/logo-navalha-corte.svg" alt="NAVALHA & CORTE" class="h-11 w-auto">
      </NuxtLink>
      <div class="hidden items-center gap-2 lg:flex">
        <NuxtLink v-for="link in links" :key="link.to" :to="link.to"
          class="flex min-h-12 items-center border-2 px-3 font-black"
          :class="route.path === link.to ? 'border-(--border-color) bg-(--accent-primary) text-(--text-on-accent) shadow-hard-sm' : 'border-(--border-color) bg-(--bg-surface) text-(--text-primary)'">
          {{ link.label }}
        </NuxtLink>
      </div>
      <div class="flex items-center gap-2">
        <NuxtLink v-if="customer" to="/configuracoes" class="hidden min-h-12 items-center gap-2 border-2 border-(--border-color) bg-(--bg-surface) px-3 font-black sm:flex">
          <img v-if="customer.avatarUrl" :src="customer.avatarUrl" alt="" class="h-9 w-9 border-2 border-(--border-color) object-cover">
          <span v-else class="grid h-9 w-9 place-items-center border-2 border-(--border-color) bg-(--accent-primary) text-(--text-on-accent)">{{ initials }}</span>
          <span>{{ firstName }}</span>
          <span v-if="hasVip" class="border-2 border-(--border-color) bg-(--success-primary) px-2 py-1 text-xs text-(--text-on-accent)">VIP</span>
        </NuxtLink>
        <NuxtLink v-if="canAccessPanel" to="/admin" class="hidden min-h-12 items-center border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black text-(--text-on-accent) shadow-hard-sm sm:flex">
          {{ panelLabel }}
        </NuxtLink>
        <button v-if="customer" type="button" class="hidden min-h-12 border-2 border-(--border-color) bg-(--bg-surface) px-3 font-black sm:block" @click="signOut">Sair</button>
        <NuxtLink v-else to="/login" class="hidden min-h-12 items-center border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black sm:flex">Entrar / Criar Conta</NuxtLink>
        <button type="button" class="min-h-12 min-w-12 border-2 border-(--border-color) bg-(--accent-primary) px-3 font-black text-(--text-on-accent)" :aria-label="`Tema atual: ${theme}`" @click="toggleTheme">
          {{ theme === "light" ? "CL" : theme === "dark" ? "EC" : "AA" }}
        </button>
        <button type="button" class="min-h-12 min-w-12 border-2 border-(--border-color) bg-(--bg-surface) px-3 text-xl font-black lg:hidden" :aria-expanded="menuOpen" aria-controls="mobile-menu" @click="menuOpen = !menuOpen">
          {{ menuOpen ? "X" : "☰" }}
        </button>
      </div>
    </nav>
    <div v-if="menuOpen" id="mobile-menu" class="fixed inset-x-0 top-18 bottom-0 overflow-y-auto border-t-2 border-(--border-color) bg-(--bg-page) p-4 lg:hidden">
      <div class="grid gap-3">
        <NuxtLink v-for="link in links" :key="link.to" :to="link.to" class="flex min-h-14 items-center border-2 border-(--border-color) px-4 font-black" :class="route.path === link.to ? 'bg-(--accent-primary) text-(--text-on-accent)' : 'bg-(--bg-surface) text-(--text-primary)'" @click="menuOpen = false">
          {{ link.label }}
        </NuxtLink>
        <NuxtLink v-if="customer" to="/configuracoes" class="flex min-h-14 items-center gap-3 border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black" @click="menuOpen = false">
          <span class="grid h-10 w-10 place-items-center border-2 border-(--border-color) bg-(--accent-primary) text-(--text-on-accent)">{{ initials }}</span>
          {{ firstName }}
          <span v-if="hasVip" class="ml-auto border-2 border-(--border-color) bg-(--success-primary) px-2 py-1 text-xs text-(--text-on-accent)">VIP</span>
        </NuxtLink>
        <NuxtLink v-if="canAccessPanel" to="/admin" class="flex min-h-14 items-center border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black text-(--text-on-accent) shadow-hard-sm" @click="menuOpen = false">
          {{ panelLabel }}
        </NuxtLink>
        <button v-if="customer" type="button" class="min-h-14 border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black" @click="signOut">Sair</button>
        <NuxtLink v-else to="/login" class="flex min-h-14 items-center border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black" @click="menuOpen = false">Entrar / Criar Conta</NuxtLink>
      </div>
    </div>
  </header>
</template>
