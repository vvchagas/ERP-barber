import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "../../prisma/generated/contract.d.js";
import contractJson from "../../prisma/generated/contract.json";

function getDatabaseConnectionString(): string | undefined {
  const rawConnectionString = process.env.DATABASE_URL;
  if (!rawConnectionString) return undefined;
  let connectionString = rawConnectionString.trim();
  if (
    (connectionString.startsWith('"') && connectionString.endsWith('"'))
    || (connectionString.startsWith("'") && connectionString.endsWith("'"))
  ) {
    connectionString = connectionString.slice(1, -1);
  }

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

const rawDb = globalForDb.__navalhaDb ?? createDb();
if (process.env.NODE_ENV !== "production") globalForDb.__navalhaDb = rawDb;

const TRANSIENT_CODES = new Set([
  "ECONNRESET","ECONNREFUSED","ETIMEDOUT","EPIPE","57P01","57P03","08006","08001","08003","P1001","P1002","P1017",
]);

function isTransient(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as any;
  const code = String(e.code ?? e.cause?.code ?? "");
  if (TRANSIENT_CODES.has(code)) return true;
  const msg = String(e.message ?? e.cause?.message ?? "").toLowerCase();
  return msg.includes("connection terminated") || msg.includes("connection closed") || msg.includes("connect etimedout")
    || msg.includes("econnreset") || msg.includes("fetch failed") || msg.includes("terminating connection")
    || msg.includes("sorry, too many clients") || msg.includes("server closed the connection");
}

async function withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isTransient(err)) throw err;
    console.warn("[DB_RETRY]", label);
    await new Promise((r) => setTimeout(r, 250));
    return await fn();
  }
}

function wrapDb<T extends object>(target: T, label = "db"): T {
  return new Proxy(target, {
    get(obj, prop, receiver) {
      const value = Reflect.get(obj, prop, receiver);
      if (typeof value !== "function") {
        // wrap nested objects like orm/raw/query namespaces lazily
        if (value && typeof value === "object") {
          // avoid double-wrapping primitives/specials; wrap common namespaces
          if (prop === "orm" || prop === "raw") return wrapDb(value as object, `${label}.${String(prop)}`);
        }
        return value;
      }
      return (...args: unknown[]) => {
        // Don't retry transactions as a whole blindly (they have side effects/locks) except safe read-only cases are unknown.
        // We only retry the top-level query/execute helpers; transaction gets a single retry only when it fails before work? too risky.
        if (prop === "transaction") {
          // Wrap the tx argument so queries inside can still be normal; but do not auto-retry the whole transaction.
          return (value as Function).apply(obj, args);
        }
        if (prop === "query" || prop === "execute") {
          const result = (value as Function).apply(obj, args);
          // Some APIs return a builder/promise-like; if it has .then, retry at call.
          if (result && typeof result === "object") {
            // If it's thenable (direct promise)
            if (typeof (result as any).then === "function" && typeof (result as any).build !== "function") {
              return withRetry(() => (value as Function).apply(obj, args), `${label}.${String(prop)}`);
            }
            // Query builder: wrap terminal methods (all/build/run/execute) if present
            return wrapBuilder(result as object, `${label}.${String(prop)}`);
          }
          return result;
        }
        // For orm model methods that return promises/builders, try to wrap result
        const result = (value as Function).apply(obj, args);
        if (result && typeof result === "object") {
          if (typeof (result as any).then === "function") {
            return withRetry(() => (value as Function).apply(obj, args), `${label}.${String(prop)}`);
          }
          return wrapBuilder(result as object, `${label}.${String(prop)}`);
        }
        return result;
      };
    },
  });
}

function wrapBuilder<T extends object>(builder: T, label: string): T {
  const terminal = new Set(["all", "first", "get", "run", "execute", "build", "count", "updateAndCount", "deleteAndCount"]);
  return new Proxy(builder, {
    get(obj, prop, receiver) {
      const value = Reflect.get(obj, prop, receiver);
      if (typeof value !== "function") return value;
      if (terminal.has(String(prop))) {
        return (...args: unknown[]) => {
          const out = (value as Function).apply(obj, args);
          if (out && typeof (out as any).then === "function") {
            return withRetry(() => (value as Function).apply(obj, args), `${label}.${String(prop)}`);
          }
          // some terminal methods return another builder (like build()) - wrap it
          if (out && typeof out === "object") return wrapBuilder(out as object, `${label}.${String(prop)}`);
          return out;
        };
      }
      // chainable method
      return (...args: unknown[]) => {
        const out = (value as Function).apply(obj, args);
        if (out && typeof out === "object") return wrapBuilder(out as object, label);
        return out;
      };
    },
  });
}

// Export a wrapped db that retries transient connection failures once.
export const db: Db = wrapDb(rawDb as unknown as object, "db") as Db;

export type PrismaContext = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
