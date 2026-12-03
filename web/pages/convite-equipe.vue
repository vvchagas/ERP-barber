<script setup lang="ts">
const { customer, refreshSession } = useCustomerAuth();
const { message: apiErrorMessage } = useApiError();
const route = useRoute();
const code = ref("");
const submitting = ref(false);
const authChecked = ref(false);
const requestSent = ref(false);
const errorMessage = ref("");
const codePattern = /^NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

useHead({
  meta: [{ name: "robots", content: "noindex, nofollow" }],
});

const invitePath = computed(() => {
  const queryCode = route.query.code;
  return typeof queryCode === "string" && codePattern.test(queryCode.toUpperCase())
    ? `/convite-equipe?code=${encodeURIComponent(queryCode.toUpperCase())}`
    : "/convite-equipe";
});

const loginUrl = computed(() => `/login?redirect=${encodeURIComponent(invitePath.value)}`);

watch(
  () => route.query.code,
  (queryCode) => {
    if (typeof queryCode === "string" && codePattern.test(queryCode.toUpperCase())) {
      code.value = queryCode.toUpperCase();
    }
  },
  { immediate: true },
);

async function redeemInvite(): Promise<void> {
  errorMessage.value = "";
  requestSent.value = false;
  submitting.value = true;
  try {
    const result = await $fetch<{ requested: boolean; status: string; role: string }>("/api/customer/redeem-invite", {
      method: "POST",
      body: { code: code.value.trim().toUpperCase() },
    });
    if (!result.requested || result.status !== "PENDING_APPROVAL") {
      throw new Error("Não foi possível registrar a solicitação de aprovação.");
    }
    requestSent.value = true;
  } catch (error: unknown) {
    errorMessage.value = apiErrorMessage(error, "Não foi possível resgatar o convite.");
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  await refreshSession();
  authChecked.value = true;
});
</script>

<template>
  <main class="min-h-screen bg-(--bg-page) px-4 pb-12 pt-28 text-(--text-primary)">
    <section class="mx-auto max-w-xl border-2 border-(--border-color) bg-(--bg-surface) p-6 shadow-hard">
      <p class="inline-block border-2 border-(--border-color) bg-(--accent-primary) px-3 py-1 font-black text-(--text-on-accent)">ACESSO DE EQUIPE</p>
      <h1 class="mt-4 text-3xl font-black">Resgatar convite</h1>
      <p class="mt-2">O código é de uso único e expira em 15 minutos. Use sua conta pessoal para ativar o acesso.</p>

      <p v-if="!authChecked" class="mt-5 border-2 border-(--border-color) bg-(--bg-surface-alt) p-3 font-bold" role="status">
        Verificando sua sessão…
      </p>
      <div v-else-if="!customer" class="mt-5 border-2 border-(--border-color) bg-(--bg-warning-subtle) p-4">
        <p class="font-bold">Entre ou crie sua conta para resgatar este convite. O código será mantido durante o acesso.</p>
        <NuxtLink :to="loginUrl" class="mt-4 inline-flex min-h-14 items-center border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black text-(--text-on-accent) shadow-hard-sm">
          ENTRAR OU CRIAR CONTA
        </NuxtLink>
      </div>
      <p v-else-if="customer.role === 'CUSTOMER' && requestSent" class="mt-5 border-2 border-(--border-color) bg-(--bg-surface-alt) p-4 font-black" role="status">
        Código validado! Solicitação enviada ao proprietário. Seu acesso será liberado assim que for aprovado.
      </p>
      <form v-else-if="customer.role === 'CUSTOMER'" class="mt-6 grid gap-3" @submit.prevent="redeemInvite">
        <label for="team-invite-code" class="font-black">CÓDIGO</label>
        <input
          id="team-invite-code"
          v-model="code"
          autocomplete="one-time-code"
          autocapitalize="characters"
          maxlength="12"
          minlength="12"
          pattern="NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}"
          required
          class="min-h-14 border-2 border-(--border-color) bg-(--bg-surface) px-3 font-mono text-xl font-black tracking-[0.15em] placeholder:text-(--text-secondary)"
          placeholder="NC-XXXX-XXXX"
        >
        <button
          type="submit"
          class="min-h-14 border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black text-(--text-on-accent) shadow-hard-sm disabled:opacity-50"
          :disabled="submitting || !codePattern.test(code.trim().toUpperCase())"
        >
          {{ submitting ? "VALIDANDO…" : "ATIVAR ACESSO" }}
        </button>
      </form>
      <div v-else-if="customer" class="mt-5 border-2 border-(--border-color) bg-(--bg-surface-alt) p-4 font-bold">
        Sua conta já possui acesso de equipe. <NuxtLink to="/admin" class="underline">Ir ao painel</NuxtLink>
      </div>

      <p v-if="errorMessage" class="mt-4 border-2 border-(--border-color) bg-(--danger-primary) p-3 font-bold text-(--text-inverse)" role="alert">{{ errorMessage }}</p>
      <NuxtLink to="/configuracoes" class="mt-5 inline-block font-black underline">VOLTAR ÀS CONFIGURAÇÕES</NuxtLink>
    </section>
  </main>
</template>
