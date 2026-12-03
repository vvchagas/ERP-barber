<script setup lang="ts">
const username = ref("");
const password = ref("");
const errorMessage = ref("");
const busy = ref(false);
const route = useRoute();
const { message: apiErrorMessage } = useApiError();

if (route.query.error === "access") {
  errorMessage.value = "Não foi possível validar o acesso do proprietário. Tente novamente.";
}

async function login(): Promise<void> {
  busy.value = true;
  errorMessage.value = "";
  try {
    await $fetch("/api/admin/login", {
      method: "POST",
      body: { username: username.value, password: password.value },
    });
    await navigateTo("/admin");
  } catch (error: unknown) {
    errorMessage.value = apiErrorMessage(error, "Falha no login.");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="grid min-h-screen place-items-center bg-(--bg-page) px-4 pt-32 sm:pt-18">
    <form class="w-full max-w-md border-2 border-(--border-color) bg-(--bg-surface) p-6 shadow-hard" @submit.prevent="login">
      <h1 class="text-3xl font-black">ACESSO ADMINISTRATIVO</h1>
      <p class="mt-3 border-2 border-(--border-color) bg-(--bg-warning-subtle) p-3 font-bold">Entre primeiro em <NuxtLink to="/login?redirect=/admin/login" class="underline">sua conta do proprietário</NuxtLink>. Esta etapa valida a segunda credencial administrativa.</p>
      <label class="mt-6 block font-black">USUÁRIO ADMINISTRATIVO
        <input v-model="username" autocomplete="username" class="mt-2 min-h-12 w-full border-2 border-(--border-color) px-3">
      </label>
      <label class="mt-4 block font-black">SENHA ADMINISTRATIVA
        <input v-model="password" type="password" autocomplete="current-password" class="mt-2 min-h-12 w-full border-2 border-(--border-color) px-3">
      </label>
      <p v-if="errorMessage" role="alert" class="mt-4 border-2 border-(--border-color) bg-(--warning-primary) p-3 font-black text-(--text-on-accent)">{{ errorMessage }}</p>
      <button type="submit" class="mt-6 min-h-12 w-full border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black shadow-hard-sm" :disabled="busy">
        {{ busy ? "ENTRANDO..." : "ENTRAR" }}
      </button>
    </form>
  </main>
</template>
