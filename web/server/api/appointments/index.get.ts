import { db } from "../../utils/prisma";
import { requireBarberOrAbove } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  if (staff.role === "BARBER" && !staff.barberId) return [];

  const appointmentQuery = db.orm.public.Appointment
    .where(staff.role === "BARBER" ? { barberId: staff.barberId! } : {})
    .orderBy((row) => row.scheduledAt.desc());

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
