import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "../../utils/prisma";
import { requireManagerSession } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  await writeAccessLog(event, true, "dashboard_access", undefined);
  // Período móvel (padrão 30 dias, até 365): o painel não carrega a história inteira a cada abertura.
  const days = Math.min(Math.max(Math.trunc(Number(getQuery(event).days)) || 30, 1), 365);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [appointments, payments, commissions] = await Promise.all([
    db.orm.public.Appointment.where((row) => row.scheduledAt.gte(since)).select("status").all(),
    db.orm.public.PaymentTransaction.where((row) => and(row.status.eq("CONFIRMADO"), row.paidAt.gte(since))).orderBy((row) => row.paidAt.asc()).all(),
    db.orm.public.CommissionRecord.where((row) => row.createdAt.gte(since)).include("barber").orderBy((row) => row.createdAt.desc()).all(),
  ]);

  const gross = payments.reduce((sum, payment) => sum + Number(payment.grossAmount), 0);
  const fees = payments.reduce((sum, payment) => sum + Number(payment.feeAmount), 0);
  const net = gross - fees;
  const missed = appointments.filter((appointment) => appointment.status === "FALTOU").length;
  const absentRate = appointments.length ? (missed / appointments.length) * 100 : 0;

  const daily = new Map<string, number>();
  payments.forEach((payment) => {
    const date = (payment.paidAt ?? payment.createdAt).toISOString().slice(0, 10);
    daily.set(date, (daily.get(date) ?? 0) + Number(payment.grossAmount));
  });

  const commissionByBarber = new Map<string, { barberId: string; name: string; total: number }>();
  commissions.forEach((commission) => {
    const current = commissionByBarber.get(commission.barberId) ?? {
      barberId: commission.barberId,
      name: commission.barber.name,
      total: 0,
    };
    current.total += Number(commission.commissionAmount);
    commissionByBarber.set(commission.barberId, current);
  });

  const paymentByMethod = {
    PIX: payments.filter((payment) => payment.method === "PIX").reduce((sum, payment) => sum + Number(payment.grossAmount), 0),
    CREDITO: payments.filter((payment) => payment.method === "CREDITO").reduce((sum, payment) => sum + Number(payment.grossAmount), 0),
    DEBITO: payments.filter((payment) => payment.method === "DEBITO").reduce((sum, payment) => sum + Number(payment.grossAmount), 0),
    DINHEIRO: payments.filter((payment) => payment.method === "DINHEIRO").reduce((sum, payment) => sum + Number(payment.grossAmount), 0),
  };

  return {
    gross,
    net,
    periodDays: days,
    ticketAverage: payments.length ? gross / payments.length : 0,
    absentRate,
    daily: Array.from(daily, ([date, amount]) => ({ date, amount })),
    commissionsByBarber: Array.from(commissionByBarber.values()),
    paymentByMethod,
  };
});
