import type { H3Event } from "h3";

export type PrivateConfigKey =
  | "adminUser"
  | "adminPassword"
  | "adminSessionSecret"
  | "sessionSecret"
  | "magicKey"
  | "ownerEmail";

const environmentKeys: Record<PrivateConfigKey, string> = {
  adminUser: "ADMIN_USER",
  adminPassword: "ADMIN_PASSWORD",
  adminSessionSecret: "ADMIN_SESSION_SECRET",
  sessionSecret: "SESSION_SECRET",
  magicKey: "MAGIC_KEY",
  ownerEmail: "OWNER_EMAIL",
};

export function getPrivateConfigValue(event: H3Event, key: PrivateConfigKey): string {
  const config = useRuntimeConfig(event) as unknown as Record<string, unknown>;
  const configured = config[key];
  const fallback = process.env[environmentKeys[key]];
  return String((typeof configured === "string" && configured) || fallback || "").trim();
}

export function getOwnerEmail(event: H3Event): string {
  return getPrivateConfigValue(event, "ownerEmail").toLowerCase();
}
