import { z } from "zod";
import { db } from "../../utils/prisma";
import { saoPauloDateParts, saoPauloDateTimeToUtc } from "../../utils/timeZone";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

const TIME_ZONE = "America/Sao_Paulo";
type SlotStatus = "AVAILABLE" | "OCCUPIED" | "PAST";

function nextDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

const querySchema = z.object({
  barberId: z.string().min(1).max(191),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const parsedDate = new Date(`${value}T00:00:00Z`);
    const year = Number(value.slice(0, 4));
    return year >= 1000
      && year <= 9998
      && !Number.isNaN(parsedDate.getTime())
      && parsedDate.toISOString().slice(0, 10) === value;
  }),
  duration: z.coerce.number().int().min(15).max(240).default(30),
});

export default defineEventHandler(async (event) => {
  const parsed = querySchema.safeParse(getQuery(event));
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Parâmetros de disponibilidade inválidos" });
  }

  const barber = await db.orm.public.Barber.where({ id: parsed.data.barberId, active: true }).select("id").first();
  if (!barber) return [];
  const dayStart = saoPauloDateTimeToUtc(parsed.data.date, "00:00");
  const nextDayUtc = saoPauloDateTimeToUtc(nextDate(parsed.data.date), "00:00");
  const selectedDay = new Date(`${parsed.data.date}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, weekday: "short" }).format(selectedDay);
  if (weekday === "Sun") return [];
  const currentParts = saoPauloDateParts(new Date());
  const currentDate = `${currentParts.year}-${currentParts.month}-${currentParts.day}`;

  const appointments = await db.orm.public.Appointment.where((row) => and(row.barberId.eq(parsed.data.barberId), and(row.scheduledAt.gte(dayStart), row.scheduledAt.lt(nextDayUtc)), row.status.in(["AGENDADO", "EM_ATENDIMENTO"]))).select("scheduledAt", "endsAt").all();

  const slots: Array<{ time: string; status: SlotStatus }> = [];
  const nowWithMargin = Date.now() + 15 * 60_000;
  for (let minutes = 8 * 60; minutes < 19 * 60; minutes += 30) {
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const localTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const start = saoPauloDateTimeToUtc(parsed.data.date, localTime);
    const end = new Date(start.getTime() + parsed.data.duration * 60_000);
    if (minutes + parsed.data.duration > 19 * 60) continue;

    const conflict = appointments.some(
      ({ scheduledAt, endsAt }) => start < endsAt && end > scheduledAt,
    );
    const parts = saoPauloDateParts(start);
    const slotDate = `${parts.year}-${parts.month}-${parts.day}`;
    const status: SlotStatus = conflict
      ? "OCCUPIED"
      : slotDate < currentDate || start.getTime() <= nowWithMargin
        ? "PAST"
        : "AVAILABLE";
    slots.push({ time: start.toISOString(), status });
  }
  return slots;
});
