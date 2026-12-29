<script setup lang="ts">
interface PendingPayment {
  id: string;
  kind: "PLANO" | "COMANDA";
  method: string;
  grossAmount: number;
  createdAt: string;
  scheduledAt: string | null;
  customerName: string;
}

const emit = defineEmits<{ changed: [] }>();
const { message: apiErrorMessage } = useApiError();
const payments = ref<PendingPayment[]>([]);
const busyId = ref("");
const errorMessage = ref("");

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const when = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

async function load(): Promise<void> {
  try {
    payments.value = await $fetch<PendingPayment[]>("/api/admin/payments/pending");
  } catch (error: unknown) {
    errorMessage.value = apiErrorMessage(error, "Não foi possível listar os pagamentos pendentes.");
  }
}

async function resolve(id: string, action: "confirm" | "cancel"): Promise<void> {
  if (busyId.value) return;
  busyId.value = id;
  errorMessage.value = "";
  try {
    await $fetch(`/api/admin/payments/${id}/${action}`, { method: "POST" });
    await load();
    emit("changed");
  } catch (error: unknown) {
    errorMessage.value = apiErrorMessage(error, "Não foi possível atualizar o pagamento.");
    await load();
  } finally {
    busyId.value = "";
  }
}

onMounted(load);
</script>

<template>
  <article class="border-2 border-(--border-color) bg-(--bg-surface) p-5 shadow-hard">
    <h2 class="text-2xl font-black">PAGAMENTOS AGUARDANDO CONFIRMAÇÃO</h2>
    <p class="mt-2 font-bold">Confirme só depois de ver o dinheiro ou o PIX na conta. Pedidos sem resposta expiram em 1 hora.</p>
    <p v-if="errorMessage" role="alert" class="mt-3 border-2 border-(--border-color) bg-(--bg-danger-subtle) p-3 font-bold">{{ errorMessage }}</p>
    <p v-if="!payments.length" class="mt-4 border-2 border-(--border-color) bg-(--bg-surface-alt) p-3 font-bold">Nenhum pagamento pendente.</p>
    <ul v-else class="mt-4 grid gap-3">
      <li v-for="payment in payments" :key="payment.id" class="flex flex-wrap items-center justify-between gap-3 border-2 border-(--border-color) bg-(--bg-surface-alt) p-3">
        <div class="font-bold">
          <p class="text-lg font-black">{{ payment.customerName }} — {{ money.format(payment.grossAmount) }}</p>
          <p>{{ payment.kind === "PLANO" ? "Plano VIP" : "Comanda" }} · {{ payment.method }} · pedido {{ when.format(new Date(payment.createdAt)) }}<template v-if="payment.scheduledAt"> · corte {{ when.format(new Date(payment.scheduledAt)) }}</template></p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="min-h-12 border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black text-(--text-on-accent) shadow-hard-xs" :disabled="busyId === payment.id" @click="resolve(payment.id, 'confirm')">CONFIRMAR</button>
          <button type="button" class="min-h-12 border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black shadow-hard-xs" :disabled="busyId === payment.id" @click="resolve(payment.id, 'cancel')">CANCELAR</button>
        </div>
      </li>
    </ul>
  </article>
</template>
