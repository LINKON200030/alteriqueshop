// Local MongoDB for trying the shop system on this computer, without Atlas.
//
//   npm run dev:db        (leave it running; start the app in another window)
//
// A one-node replica set, so transactions behave as they do on Atlas. Data is
// kept in .localdb/ (git-ignored) and survives restarts. Not for real shop data —
// production uses MongoDB Atlas (see OPERATIONS.md).

import { MongoMemoryReplSet } from "mongodb-memory-server";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const port = Number(process.env.DEV_DB_PORT || 27027);
// DEV_DB_PATH lets the test suite (npm test) run its own copy without touching yours.
const dbPath = resolve(process.env.DEV_DB_PATH || ".localdb");
mkdirSync(dbPath, { recursive: true });

const rs = await MongoMemoryReplSet.create({
  replSet: { name: "alterique-local", count: 1, storageEngine: "wiredTiger" },
  instanceOpts: [{ port, dbPath, storageEngine: "wiredTiger" }],
});
const uri = `mongodb://127.0.0.1:${port}/alterique?replicaSet=alterique-local`;
console.log(`Local database running.\n  MONGODB_URI="${uri}"\n  data: ${dbPath}\nPress Ctrl+C to stop.`);

const stop = async () => { await rs.stop({ doCleanup: false, force: false }); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
