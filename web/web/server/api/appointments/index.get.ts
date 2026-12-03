import { prisma } from "../../utils/prisma";
import { requireBarberOrAbove } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  if (staff.role === "BARBER" && !staff.barberId) return [];

  const query = {
    where: staff.role === "BARBER" ? { barberId: staff.barberId! } : undefined,
    orderBy: { scheduledAt: "desc" as const },
  };

  if (staff.role === "BARBER") {
    const appointments = await prisma.appointment.findMany({
      ...query,
      select: {
        id: true,
        scheduledAt: true,
        status: true,
        customer: { select: { name: true, phone: true } },
        barber: { select: { id: true, name: true } },
        services: {
          select: {
            quantity: true,
            unitPrice: true,
            service: { select: { name: true } },
          },
        },
      },
    });

    await writeAccessLog(event, true, "appointments_list_barber", staff.email ?? undefined);
    return appointments.map((appointment) => ({
      ...appointment,
      services: appointment.services.map((item) => ({
        name: item.service.name,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
      })),
    }));
  }

  const appointments = await prisma.appointment.findMany({
    ...query,
    select: {
      id: true,
      scheduledAt: true,
      status: true,
      customer: { select: { name: true, phone: true } },
      barber: { select: { id: true, name: true } },
      services: {
        select: {
          quantity: true,
          unitPrice: true,
          service: { select: { name: true } },
        },
      },
    },
  });

  await writeAccessLog(event, true, `appointments_list_${staff.role.toLowerCase()}`, staff.email ?? undefined);
  return appointments.map((appointment) => ({
    ...appointment,
    services: appointment.services.map((item) => ({
      name: item.service.name,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
    })),
  }));
});
