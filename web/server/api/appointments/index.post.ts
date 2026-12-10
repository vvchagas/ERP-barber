import { z } from "zod";
import { readJsonBody } from "../../utils/requestValidation";
import { db } from "../../utils/prisma";
import { getCustomerSessionIdentity } from "../../utils/customerSession";
import { createAdminNotification } from "../../utils/adminNotifications";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

const bodySchema = z.object({
  barberId: z.string().min(1).max(191),
  scheduledAt: z.string().datetime({ offset: true }),
  serviceIds: z.array(z.string().min(1).max(191)).min(1).max(10),
  noConversation: z.boolean().default(false),
  notes: z.string().trim().max(1000).default(""),
  paymentTiming: z.enum(["PRESENCIAL_BALCAO", "LIQUIDADO_AGORA"]).default("PRESENCIAL_BALCAO"),
  lgpdConsent: z.literal(true),
  usePlanCredit: z.boolean().default(false),
}).strict();

export default defineEventHandler(async (event) => {
  const customerIdentity = await getCustomerSessionIdentity(event);
  if (!customerIdentity) {
    throw createError({ statusCode: 401, statusMessage: "Entre na sua conta para agendar" });
  }
  const result = { data: await readJsonBody(event, bodySchema) };

  const data = result.data;
  return db.transaction(async (tx) => {
    const barber = await tx.orm.public.Barber.where({ id: data.barberId, active: true }).select("id", "name").first();
    if (!barber) {
      throw createError({ statusCode: 404, statusMessage: "Barbeiro não disponível" });
    }

    const services = await tx.orm.public.Service.where((row) => and(row.id.in(data.serviceIds), row.active.eq(true))).all();
    if (services.length !== new Set(data.serviceIds).size) {
      throw createError({ statusCode: 400, statusMessage: "Um ou mais serviços não estão disponíveis" });
    }

    const duration = services.reduce((total, service) => total + service.durationMin, 0);
    const start = new Date(data.scheduledAt);
    if (Number.isNaN(start.getTime())) throw createError({ statusCode: 400, statusMessage: "Data/hora inválida." });
    if (Number.isNaN(start.getTime()) || start.getTime() <= Date.now() + 15 * 60_000) {
      throw createError({ statusCode: 400, statusMessage: "O horário deve estar ao menos 15 minutos no futuro." });
    }
    const saoPauloParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(start);
    const weekday = saoPauloParts.find((part) => part.type === "weekday")?.value;
    const hour = Number(saoPauloParts.find((part) => part.type === "hour")?.value ?? "0");
    const minute = Number(saoPauloParts.find((part) => part.type === "minute")?.value ?? "0");
    const second = Number(saoPauloParts.find((part) => part.type === "second")?.value ?? "0");
    if (
      weekday === "Sun"
      || hour < 8
      || hour >= 19
      || (hour === 18 && minute > 30)
      || minute % 30 !== 0
      || second !== 0
      || start.getUTCMilliseconds() !== 0
    ) {
      throw createError({ statusCode: 400, statusMessage: "Horário fora do funcionamento" });
    }
    const end = new Date(start.getTime() + duration * 60_000);
    const endParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(end);
    const endHour = Number(endParts.find((part) => part.type === "hour")?.value ?? "24");
    const endMinute = Number(endParts.find((part) => part.type === "minute")?.value ?? "0");
    if (endHour > 19 || (endHour === 19 && endMinute > 0)) {
      throw createError({ statusCode: 400, statusMessage: "O serviço ultrapassa o horário de funcionamento" });
    }
    await tx.query(tx.raw.sql`SELECT 1 AS locked WHERE pg_advisory_xact_lock(hashtext(${`appointment:barber:${data.barberId}:${start.toISOString().slice(0, 10)}`})) IS NULL`
      .returnsRow({ locked: "pg/int4@1" })
      .build());

    const conflict = await tx.orm.public.Appointment.where((row) => and(row.barberId.eq(data.barberId), row.status.in(["AGENDADO", "EM_ATENDIMENTO"]), row.scheduledAt.lt(end), row.endsAt.gt(start))).select("id").first();
    if (conflict) {
      throw createError({ statusCode: 409, statusMessage: "Este horário acabou de ser ocupado." });
    }

    const customer = await tx.orm.public.Customer.whereUnique({ id: customerIdentity.id }).select("id", "name", "anonymizedAt").first();
    if (!customer || customer.anonymizedAt) {
      throw createError({ statusCode: 401, statusMessage: "Sessão do cliente inválida" });
    }
    await tx.query(tx.raw.sql`SELECT 1 AS locked WHERE pg_advisory_xact_lock(hashtext(${`appointment:customer:${customer.id}`})) IS NULL`
      .returnsRow({ locked: "pg/int4@1" })
      .build());
    const duplicateCustomerAppointment = await tx.orm.public.Appointment.where((row) => and(row.customerId.eq(customer.id), row.status.in(["AGENDADO", "EM_ATENDIMENTO"]), row.scheduledAt.lt(end), row.endsAt.gt(start))).select("id").first();
    if (duplicateCustomerAppointment) {
      throw createError({ statusCode: 409, statusMessage: "Você já possui um agendamento ativo neste horário" });
    }

    if (data.usePlanCredit) {
      const subscription = await tx.orm.public.CustomerSubscription.where((row) => and(row.customerId.eq(customer.id), row.active.eq(true), row.expiresAt.gt(new Date()), row.remainingCredits.gt(0))).orderBy((row) => row.expiresAt.asc()).first();
      if (!subscription) {
        throw createError({ statusCode: 409, statusMessage: "Você não possui créditos ativos para este agendamento" });
      }
      await tx.orm.public.CustomerSubscription.where({ id: subscription.id }).updateAndCount((row, { fns }) => ({
        remainingCredits: fns.raw`${row.remainingCredits} - 1`.returns("pg/int4@1"),
      }));
    }

    const appointment = await tx.orm.public.Appointment.include("barber", (rel) => rel.select("name")).create({
        customerId: customer.id,
        barberId: data.barberId,
        scheduledAt: start,
        endsAt: end,
        noConversation: data.noConversation,
        notes: data.notes,
        paymentTiming: data.paymentTiming,
        services: (relation) => relation.create(services.map((service) => ({
            serviceId: service.id,
            quantity: 1,
            unitPrice: service.promoPrice !== null
              && Math.round(Number(service.promoPrice) * 100) < Math.round(Number(service.price) * 100)
              ? service.promoPrice
              : service.price,
          }))),
      });
    if (!appointment.barber) throw createError({ statusCode: 409, statusMessage: "Perfil do barbeiro indisponível" });
    await createAdminNotification({
      type: "APPOINTMENT_NEW",
      title: "Novo agendamento",
      message: `${customer.name} agendou com ${appointment.barber.name}.`,
      metadata: { appointmentId: appointment.id, customerId: customer.id },
    }, tx);
    return { id: appointment.id, scheduledAt: appointment.scheduledAt };
  });
});
