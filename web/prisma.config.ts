import { definePrismaConfig } from "prisma/config";
import {
  defineConfig,
  postgres18,
  postgresDriver,
  prisma7Schema,
} from "@prisma/orm-postgres/config";

export default definePrismaConfig({
  orm: defineConfig({
    contract: prisma7Schema("prisma/schema.prisma", {
      requiredCapabilities: [...postgres18, ...postgresDriver],
    }),
    output: "prisma/generated",
    db: {
      connection: process.env.DIRECT_URL || process.env.DATABASE_URL,
    },
  }),
});
