import { hasCloudSqlConfig } from "@/db";
import { DrizzleDataPointRepository } from "./drizzle-repository";
import { MemoryDataPointRepository } from "./memory-repository";

const cloudSqlEnabled = hasCloudSqlConfig();

export const dataPointRepositoryBackend = cloudSqlEnabled ? "postgres" : "memory";

export const dataPointRepository = cloudSqlEnabled
  ? new DrizzleDataPointRepository()
  : new MemoryDataPointRepository();
