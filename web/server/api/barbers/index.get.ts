import { db } from "../../utils/prisma";

export default defineEventHandler(async () => {
  const barbers = await db.orm.public.Barber.where({ active: true }).select("id", "name", "specialty", "bio", "photoUrl", "active").orderBy((row) => row.name.asc()).all();
  return barbers;
});
