import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "../../prisma/generated/contract.d.js";
import contractJson from "../../prisma/generated/contract.json";

function getDatabaseConnectionString(): string | undefined {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return undefined;

  try {
    const databaseUrl = new URL(connectionString);
    const sslMode = databaseUrl.searchParams.get("sslmode");
    if (sslMode && ["prefer", "require", "verify-ca"].includes(sslMode)) {
      databaseUrl.searchParams.set("sslmode", "verify-full");
    }
    return databaseUrl.toString();
  } catch {
    return connectionString;
  }
}

const contract = contractFromJson<Contract>(contractJson);

function createDb() {
  return postgres({
    contract,
    url: getDatabaseConnectionString() ?? "postgresql://placeholder:placeholder@localhost:5432/navalha_corte",
  });
}

type Db = ReturnType<typeof createDb>;
const globalForDb = globalThis as typeof globalThis & { __navalhaDb?: Db };

export const db = globalForDb.__navalhaDb ?? createDb();

if (process.env.NODE_ENV !== "production") globalForDb.__navalhaDb = db;

export type PrismaContext = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
