import { MongoClient } from "mongodb";

export type MongoOptions = {
  url: string;
};

export function createMongoClient(options: MongoOptions): MongoClient {
  // The client does nothing until the app calls client.connect().
  return new MongoClient(options.url);
}
