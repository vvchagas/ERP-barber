import { db, type PrismaContext } from "./prisma";

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

type NotificationInput = {
  type:
    | "APPOINTMENT_NEW"
    | "APPOINTMENT_CANCELED"
    | "APPOINTMENT_COMPLETED"
    | "PAYMENT_CONFIRMED"
    | "PAYMENT_TEST"
    | "CUSTOMER_NEW"
    | "VIP_SUBSCRIBED"
    | "TEAM_UPDATE"
    | "SECURITY_ALERT";
  title: string;
  message: string;
  metadata?: JsonValue;
};

export async function createAdminNotification(
  input: NotificationInput,
  writer: PrismaContext = db,
): Promise<void> {
  const metadata = input.metadata === undefined
    ? undefined
    : JSON.parse(JSON.stringify(input.metadata)) as JsonValue;
  await writer.orm.public.AdminNotification.create({
    type: input.type,
    title: input.title,
    message: input.message,
    metadata,
  });
}
