<script setup lang="ts">
defineProps<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
}>();

defineEmits<{
  confirm: [];
  cancel: [];
}>();
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 grid place-items-center bg-(--bg-inverse)/80 p-4"
    role="dialog"
    aria-modal="true"
    :aria-labelledby="title"
  >
    <section class="w-full max-w-md border-2 border-(--border-color) bg-(--bg-surface) p-6 shadow-hard">
      <h2 :id="title" class="text-2xl font-black">{{ title }}</h2>
      <p class="mt-3 text-base">{{ description }}</p>
      <div class="mt-6 flex flex-wrap justify-end gap-3">
        <button
          type="button"
          class="min-h-12 border-2 border-(--border-color) bg-(--bg-surface-alt) px-5 font-bold shadow-hard-sm"
          @click="$emit('cancel')"
        >
          {{ cancelLabel || "Cancelar" }}
        </button>
        <button
          type="button"
          class="min-h-12 border-2 border-(--border-color) bg-(--accent-primary) px-5 font-bold shadow-hard-sm"
          @click="$emit('confirm')"
        >
          {{ confirmLabel || "Confirmar" }}
        </button>
      </div>
    </section>
  </div>
</template>
