import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "../../utils/prisma";
import { requireBarberOrAbove } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  if (staff.role === "BARBER" && !staff.barberId) return [];

  // Só os últimos 30 dias (e futuro): a lista não pode crescer com a história inteira.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const appointmentQuery = db.orm.public.Appointment
    .where((row) => staff.role === "BARBER" ? and(row.barberId.eq(staff.barberId!), row.scheduledAt.gte(since)) : row.scheduledAt.gte(since))
    .orderBy((row) => row.scheduledAt.desc())
    .limit(500);

  if (staff.role === "BARBER") {
    const appointments = await appointmentQuery.select("id", "scheduledAt", "status").include("customer", (rel) => rel.select("name", "phone")).include("barber", (rel) => rel.select("id", "name")).include("services", (rel) => rel.select("quantity", "unitPrice").include("service", (service) => service.select("name"))).all();

    await writeAccessLog(event, true, "appointments_list_barber", staff.email ?? undefined);
    return appointments.map((appointment) => ({
      ...appointment,
      services: appointment.services.map((item) => ({
        name: item.service?.name ?? "Serviço removido",
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
      })),
    }));
  }

  const appointments = await appointmentQuery.select("id", "scheduledAt", "status").include("customer", (rel) => rel.select("name", "phone")).include("barber", (rel) => rel.select("id", "name")).include("services", (rel) => rel.select("quantity", "unitPrice").include("service", (service) => service.select("name"))).all();

  await writeAccessLog(event, true, `appointments_list_${staff.role.toLowerCase()}`, staff.email ?? undefined);
  return appointments.map((appointment) => ({
    ...appointment,
    services: appointment.services.map((item) => ({
      name: item.service?.name ?? "Serviço removido",
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
    })),
  }));
});
