import { db } from "../../utils/prisma";

export default defineEventHandler(async () => {
  const services = await db.orm.public.Service.where({ active: true }).orderBy((row) => row.name.asc()).all();
  return services.map((service) => ({
    ...service,
    price: Number(service.price),
    promoPrice: service.promoPrice === null ? null : Number(service.promoPrice),
  }));
});
