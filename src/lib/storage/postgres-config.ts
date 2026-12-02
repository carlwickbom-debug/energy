export interface PostgresConfig {
  connectionString: string;
}

export function getPostgresConfig(env: Record<string, string | undefined> = process.env): PostgresConfig | null {
  const connectionString = env.DATABASE_URL?.trim();
  if (!connectionString) return null;
  if (!/^postgres(ql)?:\/\//i.test(connectionString)) return null;
  return { connectionString };
}
