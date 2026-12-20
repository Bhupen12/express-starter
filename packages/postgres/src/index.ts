import { Pool } from "pg";

export type PostgresOptions = {
  url: string;
  maxConnections?: number;
};

export function createPostgresPool(options: PostgresOptions): Pool {
  return new Pool({
    connectionString: options.url,
    max: options.maxConnections ?? 10,
  });
}
