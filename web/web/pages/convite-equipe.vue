<script setup lang="ts">
const { customer, refreshSession } = useCustomerAuth();
const { message: apiErrorMessage } = useApiError();
const code = ref("");
const submitting = ref(false);
const errorMessage = ref("");
const statusMessage = ref("");
const codePattern = /^NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

async function redeemInvite(): Promise<void> {
  errorMessage.value = "";
  statusMessage.value = "";
  submitting.value = true;
  try {
    const result = await $fetch<{ role: string }>("/api/customer/redeem-invite", {
      method: "POST",
      body: { code: code.value.trim().toUpperCase() },
    });
    code.value = "";
    await refreshSession();
    statusMessage.value = `Convite resgatado. Cargo ativado: ${result.role}.`;
    if (result.role === "BARBER" || result.role === "MANAGER") await navigateTo("/admin");
  } catch (error: unknown) {
    errorMessage.value = apiErrorMessage(error, "Não foi possível resgatar o convite.");
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  await refreshSession();
  if (!customer.value) await navigateTo("/login");
});
</script>

<template>
  <main class="min-h-screen bg-(--bg-page) px-4 pb-12 pt-28 text-(--text-primary)">
    <section class="mx-auto max-w-xl border-2 border-(--border-color) bg-(--bg-surface) p-6 shadow-hard">
      <p class="inline-block border-2 border-(--border-color) bg-(--accent-primary) px-3 py-1 font-black">ACESSO DE EQUIPE</p>
      <h1 class="mt-4 text-3xl font-black">Resgatar convite</h1>
      <p class="mt-2">Insira o código alfanumérico de uso único fornecido pela administração. Ele expira em 15 minutos.</p>
      <form class="mt-6 grid gap-3" @submit.prevent="redeemInvite">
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
          class="min-h-14 border-2 border-(--border-color) bg-(--bg-surface) px-3 font-mono text-xl font-black tracking-[0.15em]"
          placeholder="NC-XXXX-XXXX"
        >
        <button
          type="submit"
          class="min-h-14 border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black shadow-hard-sm disabled:opacity-50"
          :disabled="submitting || !codePattern.test(code.trim().toUpperCase())"
        >
          {{ submitting ? "VALIDANDO…" : "ATIVAR ACESSO" }}
        </button>
      </form>
      <p v-if="errorMessage" class="mt-4 border-2 border-(--border-color) bg-(--danger-primary) p-3 font-bold text-(--text-inverse)" role="alert">{{ errorMessage }}</p>
      <p v-if="statusMessage" class="mt-4 border-2 border-(--border-color) bg-(--success-primary) p-3 font-bold text-(--text-on-accent)" role="status">{{ statusMessage }}</p>
      <NuxtLink to="/configuracoes" class="mt-5 inline-block font-black underline">VOLTAR ÀS CONFIGURAÇÕES</NuxtLink>
    </section>
  </main>
</template>
