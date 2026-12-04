import tailwindcss from "@tailwindcss/vite";

// Vercel injeta o host sem protocolo; em Preview/produção nunca cair em localhost.
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const configuredSiteUrl = process.env.NUXT_PUBLIC_SITE_URL
  || (vercelHost ? `https://${vercelHost}` : "http://127.0.0.1:3000");
const siteUrl = new URL(configuredSiteUrl).hostname === "localhost"
  ? "http://127.0.0.1:3000"
  : configuredSiteUrl;
if (siteUrl !== configuredSiteUrl) process.env.NUXT_PUBLIC_SITE_URL = siteUrl;

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  css: ["@/assets/css/main.css"],
  future: { compatibilityVersion: 4 },

  modules: [
    "@nuxt/a11y",
    "@nuxt/fonts",
    "@vueuse/motion/nuxt",
    "@nuxtjs/robots",
    "@nuxtjs/sitemap",
  ],

  typescript: {
    strict: true,
    typeCheck: false,
  },

  runtimeConfig: {
    adminUser: process.env.ADMIN_USER?.trim() || "",
    adminPassword: process.env.ADMIN_PASSWORD?.trim() || "",
    adminSessionSecret: process.env.ADMIN_SESSION_SECRET?.trim() || "",
    sessionSecret: process.env.SESSION_SECRET?.trim() || "",
    magicKey: process.env.MAGIC_KEY?.trim() || "",
    ownerEmail: process.env.OWNER_EMAIL?.trim().toLowerCase() || "",
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
    public: {
      siteUrl,
      barberShopName: "NAVALHA & CORTE",
      googleOAuthEnabled: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
      appleClientId: process.env.APPLE_CLIENT_ID || "",
      pixKey: process.env.NUXT_PUBLIC_PIX_KEY || "",
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim() || "",
    },
  },

  app: {
    head: {
      title: "NAVALHA & CORTE",
      titleTemplate: "%s | NAVALHA & CORTE",
      htmlAttrs: { lang: "pt-BR" },
      meta: [
        { charset: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { name: "theme-color", content: "#F59E0B" },
        { name: "description", content: "Agendamento e gestão da barbearia NAVALHA & CORTE." },
      ],
      link: [{ rel: "icon", type: "image/svg+xml", href: "/logo-navalha-corte.svg" }],
    },
  },

  nitro: {
    externals: {
      inline: ["@prisma/orm-postgres", "postgres-array", "pg", "temporal-polyfill"],
    },
  },

  vite: {
    plugins: [tailwindcss()],
    build: {
      chunkSizeWarningLimit: 510,
    },
  },

  site: {
    url: siteUrl,
    name: "NAVALHA & CORTE",
  },

  robots: {
    groups: [{ userAgent: "*", allow: "/", disallow: ["/admin"] }],
  },

  routeRules: {
    "/admin/**": { robots: false },
    "/caixa": { redirect: { to: "/admin?tab=caixa", statusCode: 302 } },
  },
});
