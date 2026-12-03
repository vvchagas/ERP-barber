<script setup lang="ts">
const mode = ref<"login" | "create">("login");
const showPassword = ref(false);
const busy = ref(false);
const message = ref("");
const form = reactive({ name: "", email: "", phone: "", password: "", adminUsername: "", adminPassword: "" });
const config = useRuntimeConfig();
const smartLoader = useSmartLoader();
const { refreshSession } = useCustomerAuth();
const { message: apiErrorMessage } = useApiError();
const route = useRoute();
const lgpdConsent = ref(false);
const oauthErrorCode = String(route.query.oauthError ?? (route.query.error === "google" ? "1" : ""));
const oauthError = computed(() => oauthErrorCode !== "");

const oauthMessages: Record<string, string> = {
  CONFIG: "O acesso com Google está indisponível no momento. Entre com e-mail e senha ou tente mais tarde.",
  QUERY: "A resposta do Google veio incompleta. Clique em Continuar com Google para tentar de novo.",
  STATE: "Seu acesso com Google expirou ou foi interrompido. Clique em Continuar com Google para tentar de novo.",
  TOKEN: "O Google não confirmou seu acesso. Tente novamente em instantes.",
  USERINFO: "Não conseguimos ler os dados da sua conta Google. Confirme que o e-mail dela está verificado e tente de novo.",
  PRISMA: "Não conseguimos acessar sua conta agora. Tente novamente em instantes ou entre com e-mail e senha.",
  CONSENT: "Esta conta Google ainda não tem cadastro. Selecione Criar conta, aceite a Política de Privacidade e use Continuar com Google.",
  SESSION: "Encontramos sua conta, mas não foi possível iniciar a sessão. Tente novamente ou entre com e-mail e senha.",
  DENIED: "O acesso com Google foi cancelado. Você pode tentar de novo quando quiser.",
};

if (oauthError.value) {
  message.value = oauthMessages[oauthErrorCode]
    ?? "Não foi possível concluir o acesso com Google. Se é seu primeiro acesso, selecione Criar conta, aceite a Política de Privacidade e tente novamente.";
}

async function submit(): Promise<void> {
  const stopLoginLoader = smartLoader.beginLoginSubmit();
  busy.value = true;
  message.value = "";
  try {
    if (mode.value === "create") {
      if (!lgpdConsent.value) {
        message.value = "Marque o consentimento da Política de Privacidade para criar sua conta.";
        return;
      }
      await $fetch("/api/customer/register", {
        method: "POST",
        body: {
          name: form.name,
          email: form.email,
          phone: form.phone,
          password: form.password,
          lgpdConsent: lgpdConsent.value,
          ...(form.adminUsername ? { adminUsername: form.adminUsername } : {}),
          ...(form.adminPassword ? { adminPassword: form.adminPassword } : {}),
        },
      });
      message.value = "Conta criada com sucesso.";
      await refreshSession();
      form.adminUsername = "";
      form.adminPassword = "";
      await navigateTo(safeRedirect());
    } else {
      await $fetch("/api/customer/login", { method: "POST", body: { email: form.email, password: form.password } });
      message.value = "Login realizado com sucesso.";
      await refreshSession();
      await navigateTo(safeRedirect());
    }

  } catch (error: unknown) {
    message.value = apiErrorMessage(error, "Não foi possível concluir.");
  } finally {
    stopLoginLoader();
    busy.value = false;
  }
}

function safeRedirect(): string {
  const redirect = route.query.redirect;
  return typeof redirect === "string" && redirect.startsWith("/") && !redirect.startsWith("//")
    ? redirect
    : "/configuracoes";
}

function explainSocialSetup(provider: string): void {
  message.value = `O acesso com ${provider} precisa ser configurado no provedor de autenticação do servidor. Use seu e-mail e senha enquanto isso.`;
}

function beginGoogleLogin(): void {
  if (mode.value === "create" && !lgpdConsent.value) {
    message.value = "Aceite a Política de Privacidade antes de criar sua conta com Google.";
    return;
  }
  const redirect = route.query.redirect;
  const inviteRedirect = typeof redirect === "string"
    && /^\/convite-equipe\?code=NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(redirect)
    ? redirect
    : undefined;
  const params = new URLSearchParams();
  if (mode.value === "create") params.set("intent", "signup");
  if (inviteRedirect) params.set("redirect", inviteRedirect);
  const query = params.toString();
  window.location.assign(`/api/auth/google/login${query ? `?${query}` : ""}`);
}
</script>

<template>
  <main class="min-h-screen bg-(--bg-surface-alt) px-4 pb-10 pt-24">
    <section class="mx-auto grid min-h-155 w-full max-w-6xl overflow-hidden border-2 border-(--border-color) bg-(--bg-surface) shadow-hard lg:grid-cols-2">
      <aside class="relative flex min-h-80 flex-col justify-between overflow-hidden bg-(--bg-inverse) p-7 text-(--text-inverse) lg:p-10">
        <img src="https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1200&q=85" alt="" class="absolute inset-0 h-full w-full object-cover opacity-45" decoding="async">
        <div class="relative">
          <img src="/logo-navalha-corte.svg" alt="NAVALHA & CORTE" class="h-14 w-auto">
          <p class="mt-8 inline-block border-2 border-(--border-color) bg-(--accent-primary) px-3 py-2 font-black text-(--text-on-accent)">TRADIÇÃO EM CADA DETALHE</p>
        </div>
        <div class="relative mt-8">
          <h1 class="max-w-md text-4xl font-black sm:text-5xl">Seu próximo corte começa aqui.</h1>
          <p class="mt-4 max-w-md text-lg font-bold">Agende seu horário, escolha seu barbeiro e acompanhe seus créditos do Clube VIP.</p>
          <ul class="mt-6 grid gap-2 font-black">
            <li class="border-2 border-(--text-inverse) bg-(--bg-inverse)/80 p-3">✓ Atendimento para todas as gerações</li>
            <li class="border-2 border-(--text-inverse) bg-(--bg-inverse)/80 p-3">✓ Planos com créditos mensais</li>
            <li class="border-2 border-(--text-inverse) bg-(--bg-inverse)/80 p-3">✓ Ritual clássico da toalha quente</li>
          </ul>
        </div>
      </aside>
      <div class="p-6 lg:p-10">
        <div class="mb-7 grid grid-cols-2 gap-2">
          <button type="button" class="min-h-14 border-2 border-(--border-color) px-2 font-black" :class="mode === 'login' ? 'bg-(--accent-primary)' : 'bg-(--bg-surface)'" @click="mode = 'login'">Entrar</button>
          <button type="button" class="min-h-14 border-2 border-(--border-color) px-2 font-black" :class="mode === 'create' ? 'bg-(--accent-primary)' : 'bg-(--bg-surface)'" @click="mode = 'create'">Criar conta</button>
        </div>
        <h2 class="text-3xl font-black">{{ mode === "login" ? "Entre na sua conta" : "Cadastre-se" }}</h2>
        <Transition name="login-switch" mode="out-in">
        <form :key="mode" class="mt-5" @submit.prevent="submit">
        <label v-if="mode === 'create'" class="block font-black">Nome completo
          <input v-model="form.name" required autocomplete="name" class="mt-2 min-h-14 w-full border-2 border-(--border-color) px-3">
        </label>
        <label class="mt-4 block font-black">E-mail
          <input v-model="form.email" type="email" required autocomplete="username" class="mt-2 min-h-14 w-full border-2 border-(--border-color)">
        </label>
        <label v-if="mode === 'create'" class="mt-4 block font-black">Telefone / WhatsApp
          <input v-model="form.phone" required type="tel" autocomplete="tel" class="mt-2 min-h-14 w-full border-2 border-(--border-color) px-3">
        </label>
        <details v-if="mode === 'create'" class="mt-4 border-2 border-(--border-color) p-3">
          <summary class="cursor-pointer font-black">Cadastro do proprietário (opcional)</summary>
          <p class="text-sm font-bold">Preencha estes campos apenas se o e-mail configurado como proprietário for usado.</p>
          <label class="mt-3 block font-black">USUÁRIO ADMINISTRATIVO
            <input v-model="form.adminUsername" autocomplete="username" class="mt-2 min-h-14 w-full border-2 border-(--border-color) px-3">
          </label>
          <label class="mt-3 block font-black">SENHA ADMINISTRATIVA
            <input v-model="form.adminPassword" type="password" autocomplete="current-password" class="mt-2 min-h-14 w-full border-2 border-(--border-color) px-3">
          </label>
        </details>
        <label class="mt-4 block font-black">Senha
          <span class="mt-2 flex">
            <input v-model="form.password" :type="showPassword ? 'text' : 'password'" required :autocomplete="mode === 'create' ? 'new-password' : 'current-password'" class="min-h-14 w-full border-2 border-r-0 border-(--border-color)">
            <button type="button" class="min-h-14 border-2 border-(--border-color) px-3 font-black" @click="showPassword = !showPassword">{{ showPassword ? "Ocultar" : "Ver" }}</button>
          </span>
        </label>
        <label v-if="mode === 'create'" class="mt-5 flex items-start gap-3 font-bold">
          <input v-model="lgpdConsent" type="checkbox" required class="mt-1 h-6 w-6">
          <span>Li e aceito a <NuxtLink to="/privacidade" class="underline">Política de Privacidade</NuxtLink> para uso dos dados no cadastro e atendimento.</span>
        </label>
        <div class="mt-5 grid gap-3">
          <button
            type="button"
            v-if="config.public.googleOAuthEnabled"
            class="flex min-h-14 items-center justify-center gap-3 border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black uppercase shadow-[4px_4px_0px_var(--border-color)]"
            @click="beginGoogleLogin"
          >
            <svg aria-hidden="true" viewBox="0 0 48 48" class="h-6 w-6">
              <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"/>
              <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/>
              <path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"/>
              <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z"/>
            </svg>
            <span>Continuar com Google</span>
          </button>
          <button v-if="config.public.appleClientId" type="button" class="min-h-14 border-2 border-(--border-color) bg-(--bg-surface) px-4 font-black" @click="explainSocialSetup('Apple')">Continuar com Apple</button>
        </div>
        <p v-if="message" :role="oauthError ? 'alert' : 'status'" class="mt-5 border-2 border-(--border-color) bg-(--bg-warning-subtle) p-3 font-bold">{{ message }}</p>
        <button type="submit" class="mt-6 min-h-14 w-full border-2 border-(--border-color) bg-(--accent-primary) px-4 font-black shadow-hard-sm" :disabled="busy">
          {{ busy ? "Aguarde..." : mode === "login" ? "Entrar" : "Criar conta" }}
        </button>
        </form>
        </Transition>
      </div>
    </section>
  </main>
</template>

<style scoped>
.login-switch-enter-active,
.login-switch-leave-active {
  transition: opacity 160ms ease, transform 160ms ease;
}
.login-switch-enter-from {
  opacity: 0;
  transform: translateX(12px);
}
.login-switch-leave-to {
  opacity: 0;
  transform: translateX(-12px);
}
@media (prefers-reduced-motion: reduce) {
  .login-switch-enter-active,
  .login-switch-leave-active {
    transition: none;
  }
}
</style>
