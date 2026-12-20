import { Redis } from "ioredis";

export type RedisOptions = {
  url: string;
};

export function createRedisClient(options: RedisOptions): Redis {
  // lazyConnect: the client waits until the app calls client.connect().
  return new Redis(options.url, { lazyConnect: true });
}
