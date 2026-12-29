import { createError } from "h3";
import { createAdminNotification } from "./adminNotifications";
import { commissionAmount } from "./paymentMath";
import type { PrismaContext } from "./prisma";

interface SettleInput {
  id: string;
  appointmentId: string | null;
  planId: string | null;
  customerId: string | null;
  method: string;
  grossAmount: unknown;
}

const SUBSCRIPTION_DAYS = 30;

// Efeitos de um pagamento CONFIRMADO. Roda dentro da transação do chamador
// (checkout da equipe ou confirmação de um pagamento pendente).
export async function settlePayment(tx: PrismaContext, payment: SettleInput): Promise<void> {
  const gross = Number(payment.grossAmount);
  const grossCents = Math.round(gross * 100);

  if (payment.planId && payment.customerId) {
    const plan = await tx.orm.public.SubscriptionPlan.where({ id: payment.planId, active: true }).select("id", "cutCredits", "beardCredits").first();
    if (!plan) throw createError({ statusCode: 409, statusMessage: "Plano não está mais disponível" });
    await tx.orm.public.CustomerSubscription.where({ customerId: payment.customerId, active: true }).updateAndCount({ active: false });
    await tx.orm.public.CustomerSubscription.create({
      customerId: payment.customerId,
      planId: plan.id,
      remainingCredits: plan.cutCredits + plan.beardCredits,
      startsAt: new Date(),
      expiresAt: new Date(Date.now() + SUBSCRIPTION_DAYS * 24 * 60 * 60 * 1000),
      active: true,
    });
    await tx.orm.public.Customer.whereUnique({ id: payment.customerId }).update({ subscriptionId: plan.id });
    await createAdminNotification({
      type: "VIP_SUBSCRIBED",
      title: "Nova assinatura VIP",
      message: `Um cliente assinou o plano ${plan.id}.`,
      metadata: { customerId: payment.customerId, planId: plan.id },
    }, tx);
  }

  if (payment.appointmentId) {
    const appointment = await tx.orm.public.Appointment.whereUnique({ id: payment.appointmentId }).include("barber").include("customer").first();
    if (appointment) {
      if (!appointment.barber || !appointment.customer) {
        throw createError({ statusCode: 409, statusMessage: "Os dados de cliente ou barbeiro do agendamento não estão disponíveis" });
      }
      const wasCompleted = appointment.status === "CONCLUIDO";
      if (!wasCompleted) {
        await tx.orm.public.Appointment.whereUnique({ id: appointment.id }).update({ status: "CONCLUIDO" });
      }
      const existingCommission = await tx.orm.public.CommissionRecord.where({ appointmentId: appointment.id, barberId: appointment.barberId }).first();
      if (!existingCommission) {
        const rate = Number(appointment.barber.commissionRate);
        await tx.orm.public.CommissionRecord.create({
          appointmentId: appointment.id,
          barberId: appointment.barberId,
          grossAmount: String(gross),
          commissionRate: String(rate),
          commissionAmount: String(commissionAmount(grossCents, rate)),
        });
      }
      if (!wasCompleted) {
        await createAdminNotification({
          type: "APPOINTMENT_COMPLETED",
          title: "Atendimento concluído",
          message: `O atendimento de ${appointment.customer.name} foi concluído após pagamento.`,
          metadata: { appointmentId: appointment.id, customerId: appointment.customerId },
        }, tx);
      }
    }
  }

  await createAdminNotification({
    type: "PAYMENT_CONFIRMED",
    title: "Pagamento confirmado",
    message: `Pagamento de R$ ${gross.toFixed(2)} confirmado via ${payment.method}.`,
    metadata: {
      paymentId: payment.id,
      ...(payment.appointmentId ? { appointmentId: payment.appointmentId } : {}),
      planId: payment.planId,
    },
  }, tx);
}
