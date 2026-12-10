<template>
  <div class="min-h-screen flex items-center justify-center p-6 bg-[var(--color-bg,#f7f3ee)] text-[var(--color-text,#1a1a1a)]">
    <div class="w-full max-w-xl border-4 border-black bg-[var(--color-surface,#fff)] p-8 shadow-[8px_8px_0_#000]">
      <p class="text-sm font-black uppercase tracking-widest mb-2">NAVALHA & CORTE</p>
      <h1 class="text-4xl font-black mb-4">{{ statusTitle }}</h1>
      <p class="text-base mb-6">{{ statusMessage }}</p>
      <div class="flex gap-3 flex-wrap">
        <button class="px-5 py-3 border-4 border-black font-black bg-[var(--color-primary,#F59E0B)] shadow-[4px_4px_0_#000]" @click="handleClear">
          Tentar novamente
        </button>
        <NuxtLink to="/" class="px-5 py-3 border-4 border-black font-black bg-white shadow-[4px_4px_0_#000]">
          Ir para o início
        </NuxtLink>
      </div>
      <p v-if="isDev && error?.stack" class="mt-6 text-xs whitespace-pre-wrap opacity-70">{{ safeStack }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps<{ error: NuxtError }>();
const isDev = import.meta.dev;

const statusTitle = computed(() => {
  const code = props.error?.statusCode ?? 500;
  if (code === 404) return "Página não encontrada";
  if (code === 401) return "Sessão necessária";
  if (code === 403) return "Acesso negado";
  if (code === 503) return "Serviço indisponível";
  return "Algo deu errado";
});

const statusMessage = computed(() => {
  const code = props.error?.statusCode ?? 500;
  if (code === 404) return "O endereço que você abriu não existe.";
  if (code === 401) return "Entre na sua conta para continuar.";
  if (code === 403) return "Você não tem permissão para acessar isso.";
  if (code === 503) return "O serviço está temporariamente indisponível. Tente de novo em instantes.";
  // Never leak internal details in prod
  if (isDev) return props.error?.statusMessage || props.error?.message || "Erro inesperado.";
  return "Tente novamente. Se continuar, avise a barbearia.";
});

const safeStack = computed(() => {
  const stack = String(props.error?.stack || "");
  return stack.replace(/(password|secret|token|authorization|cookie|api[_-]?key)([\"'\s:=]+)([^\s"',;]+)/ig, "$1$2[REDACTED]").slice(0, 2000);
});

function handleClear() {
  clearError({ redirect: "/" });
}
</script>
