import { MemoryDataPointRepository } from "./memory-repository";
import { PostgresTimescaleRepository } from "./postgres-repository";
import { getPostgresConfig } from "./postgres-config";

const postgresConfig = getPostgresConfig();

export const dataPointRepositoryBackend = postgresConfig ? "postgres" : "memory";

export const dataPointRepository = postgresConfig
  ? new PostgresTimescaleRepository(postgresConfig.connectionString)
  : new MemoryDataPointRepository();
