<script setup lang="ts">
const route = useRoute();
const { message: apiErrorMessage } = useApiError();
useHead({ title: "Lembrete", meta: [{ name: "robots", content: "noindex" }] });

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const id = text(route.query.id);
const sig = text(route.query.sig);
const action = text(route.query.action) === "cancel" ? "cancel" : "confirm";
const busy = ref(false);
const done = ref(false);
const errorMessage = ref("");

async function submit(): Promise<void> {
  busy.value = true;
  errorMessage.value = "";
  try {
    await $fetch("/api/appointments/quick-action", { method: "POST", body: { id, action, sig } });
    done.value = true;
  } catch (error: unknown) {
    errorMessage.value = apiErrorMessage(error, "Não foi possível concluir. Fale com a barbearia.");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="min-h-screen bg-(--bg-page) px-4 pb-12 pt-28 text-(--text-primary)">
    <section class="mx-auto max-w-xl border-2 border-(--border-color) bg-(--bg-surface) p-6 shadow-hard">
      <p class="inline-block border-2 border-(--border-color) bg-(--accent-primary) px-3 py-1 font-black text-(--text-on-accent)">LEMBRETE DE HORÁRIO</p>
      <h1 class="mt-4 text-3xl font-black">{{ action === "cancel" ? "Liberar sua vaga?" : "Confirmar presença?" }}</h1>
      <p class="mt-2">{{ action === "cancel" ? "O horário será cancelado e ficará livre para outro cliente." : "Avisamos o barbeiro que você vai comparecer." }}</p>
      <p v-if="done" class="mt-6 border-2 border-(--border-color) bg-(--success-primary) p-3 font-bold text-(--text-on-accent)" role="status">
        {{ action === "cancel" ? "Vaga liberada. Obrigado por avisar!" : "Presença confirmada. Até já!" }}
      </p>
      <template v-else>
        <p v-if="errorMessage" class="mt-6 border-2 border-(--border-color) bg-(--warning-primary) p-3 font-black text-(--text-on-accent)" role="alert">{{ errorMessage }}</p>
        <button
          type="button"
          class="mt-6 min-h-14 w-full border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black text-(--text-on-accent) shadow-hard-sm disabled:opacity-50"
          :disabled="busy || !id || !sig"
          @click="submit"
        >
          {{ busy ? "ENVIANDO…" : action === "cancel" ? "SIM, LIBERAR VAGA" : "SIM, CONFIRMAR" }}
        </button>
      </template>
      <NuxtLink to="/" class="mt-5 inline-block font-black underline">VOLTAR AO INÍCIO</NuxtLink>
    </section>
  </main>
</template>
