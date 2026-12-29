import { timingSafeEqual } from "node:crypto";
import { sendNotification, setVapidDetails } from "web-push";
import { db } from "../../utils/prisma";
import { getOwnerEmail } from "../../utils/serverConfig";
import { signQuickAction } from "../../utils/quickAction";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

const TIME_ZONE = "America/Sao_Paulo";
const WINDOW_MIN_MS = 105 * 60_000; // 1h45
const WINDOW_MAX_MS = 135 * 60_000; // 2h15
const SHOP_ADDRESS = "Rua das Barbearias, 100 — Centro, São Paulo/SP";

const env = (name: string): string => (process.env[name] ?? "").trim();
const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function isAuthorized(header: string | undefined): boolean {
  const secret = env("CRON_SECRET");
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header ?? "");
  return secret.length > 0 && actual.length === expected.length
    && timingSafeEqual(actual, expected);
}

async function sendEmail(apiKey: string, to: string, subject: string, html: string): Promise<boolean> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env("RESEND_FROM") || "NAVALHA & CORTE <onboarding@resend.dev>",
        to: [to],
        subject,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error("[REMINDER_EMAIL_FAIL]", response.status);
    return response.ok;
  } catch (error: unknown) {
    console.error("[REMINDER_EMAIL_FAIL]", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

function buildEmail(input: {
  customer: string;
  barber: string;
  services: string;
  when: string;
  confirmUrl: string;
  cancelUrl: string;
}): string {
  const box = "border:3px solid #000000;padding:16px;margin:0 0 16px 0;";
  const button = "display:inline-block;border:3px solid #000000;padding:12px 18px;font-weight:900;text-decoration:none;color:#000000;";
  return `<div style="font-family:Arial,Helvetica,sans-serif;background:#FFFFFF;color:#000000;max-width:560px;margin:0 auto;padding:16px;">
<h1 style="${box}background:#F59E0B;margin:0 0 16px 0;font-size:22px;">NAVALHA &amp; CORTE · LEMBRETE</h1>
<div style="${box}">
<p style="margin:0 0 8px 0;">Olá, <strong>${escapeHtml(input.customer)}</strong>! Seu horário é daqui a cerca de 2 horas.</p>
<p style="margin:0;"><strong>Barbeiro:</strong> ${escapeHtml(input.barber)}<br><strong>Serviço:</strong> ${escapeHtml(input.services)}<br><strong>Quando:</strong> ${escapeHtml(input.when)}<br><strong>Endereço:</strong> ${escapeHtml(SHOP_ADDRESS)}</p>
</div>
<p style="margin:0 0 16px 0;"><a href="${input.confirmUrl}" style="${button}background:#22C55E;">CONFIRMAR PRESENÇA</a> <a href="${input.cancelUrl}" style="${button}background:#FFFFFF;">NÃO VOU CONSEGUIR (LIBERAR VAGA)</a></p>
</div>`;
}

export default defineEventHandler(async (event) => {
  if (!isAuthorized(getHeader(event, "authorization"))) {
    throw createError({ statusCode: 401, statusMessage: "Não autorizado." });
  }

  // Limpeza de rotina: log de acesso com mais de 90 dias e janelas de rate-limit vencidas.
  // Falha aqui nunca pode impedir o envio dos lembretes.
  await Promise.all([
    db.orm.public.AccessLog.where((row) => row.createdAt.lt(new Date(Date.now() - 90 * 24 * 60 * 60 * 1000))).deleteAndCount(),
    db.orm.public.RateLimitBucket.where((row) => row.resetAt.lt(new Date())).deleteAndCount(),
  ]).catch((error: unknown) => console.warn("[CRON_CLEANUP_WARN]", error instanceof Error ? error.message : "falha"));

  const resendKey = env("RESEND_API_KEY");
  const vapidPublic = env("VAPID_PUBLIC_KEY");
  const vapidPrivate = env("VAPID_PRIVATE_KEY");
  const pushEnabled = Boolean(vapidPublic && vapidPrivate);
  if (!resendKey) console.warn("[REMINDER_WARN] RESEND_API_KEY ausente: canal de e-mail desativado.");
  if (!pushEnabled) console.warn("[REMINDER_WARN] VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY ausentes: Web Push desativado.");
  const siteUrl = String(useRuntimeConfig(event).public.siteUrl).replace(/\/$/, "");
  if (pushEnabled) {
    const ownerEmail = getOwnerEmail(event);
    setVapidDetails(env("VAPID_SUBJECT") || (ownerEmail ? `mailto:${ownerEmail}` : siteUrl), vapidPublic, vapidPrivate);
  }

  const now = Date.now();
  const appointments = await db.orm.public.Appointment.where((row) => and(
    row.status.eq("AGENDADO"),
    row.reminderSentAt.eq(null),
    row.scheduledAt.gte(new Date(now + WINDOW_MIN_MS)),
    row.scheduledAt.lte(new Date(now + WINDOW_MAX_MS)),
  ))
    .select("id", "scheduledAt")
    .include("customer", (rel) => rel
      .select("name", "email", "anonymizedAt")
      .include("pushSubscriptions", (subscription) => subscription.select("id", "endpoint", "p256dh", "auth")))
    .include("barber", (rel) => rel.select("name"))
    .include("services", (rel) => rel.include("service", (service) => service.select("name")))
    .orderBy((row) => row.scheduledAt.asc())
    .limit(200)
    .all();

  const fullDate = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, dateStyle: "full", timeStyle: "short" });
  const shortTime = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  const eligibleAppointments = appointments.filter((appointment) =>
    appointment.customer?.anonymizedAt === null && appointment.barber !== null,
  );
  const summary = { found: eligibleAppointments.length, emailed: 0, pushed: 0, released: 0 };

  for (const appointment of eligibleAppointments) {
    if (!appointment.customer || !appointment.barber) continue;
    // Reserva antes de enviar: duas execuções simultâneas do cron não duplicam o aviso.
    const claimed = await db.orm.public.Appointment.where({ id: appointment.id, reminderSentAt: null }).updateAndCount({ reminderSentAt: new Date() });
    if (claimed !== 1) continue;

    let emailed = false;
    let pushed = 0;
    try {
      if (resendKey) {
        const link = (action: "confirm" | "cancel") =>
          `${siteUrl}/api/appointments/quick-action?id=${appointment.id}&action=${action}&sig=${signQuickAction(event, appointment.id, action, appointment.scheduledAt)}`;
        emailed = await sendEmail(
          resendKey,
          appointment.customer.email,
          `Lembrete: seu horário às ${shortTime.format(appointment.scheduledAt)} na NAVALHA & CORTE`,
          buildEmail({
            customer: appointment.customer.name,
            barber: appointment.barber.name,
            services: appointment.services.map((item) => item.service?.name ?? "Serviço removido").join(", "),
            when: fullDate.format(appointment.scheduledAt),
            confirmUrl: link("confirm"),
            cancelUrl: link("cancel"),
          }),
        );
      }
      if (pushEnabled) {
        const payload = JSON.stringify({
          title: "NAVALHA & CORTE",
          body: `Seu horário com ${appointment.barber.name} é às ${shortTime.format(appointment.scheduledAt)}.`,
          url: "/",
        });
        for (const subscription of appointment.customer.pushSubscriptions) {
          try {
            await sendNotification(
              { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
              payload,
              { TTL: 3600 },
            );
            pushed += 1;
          } catch (error: unknown) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) {
              await db.orm.public.PushSubscription.where({ id: subscription.id }).deleteAndCount();
            } else {
              console.error("[REMINDER_PUSH_FAIL]", status ?? "sem-status");
            }
          }
        }
      }
    } catch (error: unknown) {
      console.error("[REMINDER_FAIL]", appointment.id, error instanceof Error ? error.message : "unknown");
    }

    if (emailed) summary.emailed += 1;
    summary.pushed += pushed;
    if (!emailed && pushed === 0) {
      // Nada saiu: libera a reserva para a próxima execução (a janela dura 30 min).
      await db.orm.public.Appointment.where({ id: appointment.id }).updateAndCount({ reminderSentAt: null });
      summary.released += 1;
    }
  }
  return summary;
});
