import { hasCloudSqlConfig } from "@/db";
import { DrizzleDataPointRepository } from "./drizzle-repository";
import { MemoryDataPointRepository } from "./memory-repository";

const isTestRuntime =
  process.env.VITEST === "true" ||
  process.env.NODE_ENV === "test";

const cloudSqlEnabled = !isTestRuntime && hasCloudSqlConfig();

export const dataPointRepositoryBackend = cloudSqlEnabled ? "postgres" : "memory";

export const dataPointRepository = cloudSqlEnabled
  ? new DrizzleDataPointRepository()
  : new MemoryDataPointRepository();
