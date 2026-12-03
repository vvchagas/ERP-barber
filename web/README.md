# NAVALHA & CORTE

Aplicação Nuxt 3 para agendamento da barbearia, checkout de caixa e ERP administrativo.

## Desenvolvimento

```powershell
cd web
Copy-Item .env.example .env
npm install
npm run dev
```

Configure NeonDB e credenciais administrativas em `.env`. Nunca versionar esse arquivo.

Para habilitar o login com Google, configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e
`GOOGLE_REDIRECT_URI` no servidor. Registre no Google Cloud Console a URI exata
`https://<domínio>/api/auth/google/callback`; se `GOOGLE_REDIRECT_URI` ficar vazio, a aplicação
resolve a origem pelo proxy/request host. `ADMIN_SESSION_SECRET` também precisa ter ao menos
32 caracteres, pois assina as sessões de cliente criadas após o callback. Mantenha os segredos
exclusivamente no ambiente privado do servidor.
