import { describe, expect, it } from "vitest";
import { getPostgresConfig } from "./postgres-config";

describe("PostgreSQL configuration", () => {
  it("accepts server-only PostgreSQL URLs", () => {
    expect(getPostgresConfig({ DATABASE_URL: "postgresql://energy:secret@localhost:5432/energy" })).not.toBeNull();
  });

  it("rejects missing or non-PostgreSQL URLs", () => {
    expect(getPostgresConfig({})).toBeNull();
    expect(getPostgresConfig({ DATABASE_URL: "https://example.com" })).toBeNull();
  });
});
