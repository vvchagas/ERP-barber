import { prisma } from "../../utils/prisma";

export default defineEventHandler(async () => {
  const barbers = await prisma.barber.findMany({
    where: { active: true },
    select: { id: true, name: true, specialty: true, bio: true, photoUrl: true, active: true },
    orderBy: { name: "asc" },
  });
  return barbers;
});
