import mongoose from "mongoose";

// One shared connection, reused across hot reloads and serverless calls.
const cached = global._mongoose || (global._mongoose = { conn: null, promise: null, txn: null });

export async function connectDB() {
  if (cached.conn) return cached.conn;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Add it to .env.local");
  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        bufferCommands: false,
        // Fail fast rather than leaving the till spinning for the driver's 30s
        // default when Atlas is unreachable; the till shows the error and staff retry.
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000,
        maxPoolSize: 20,
      })
      .then((m) => m);
  }
  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null;
    throw err;
  }
  return cached.conn;
}

// Transactions need a replica set. Atlas always is one; a bare local mongod
// (or mongodb-memory-server's default) is not. Asked once, then remembered.
async function supportsTransactions() {
  if (cached.txn !== null) return cached.txn;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    cached.txn = Boolean(hello.setName || hello.msg === "isdbgrid");
  } catch {
    cached.txn = false;
  }
  return cached.txn;
}

// Runs fn(session) so that every write inside it lands together or not at all —
// an order is never saved without its payment row, or the other way round.
// Pass `session` to each write: Model.create([doc], { session }), updateOne(..., { session }).
// On a standalone dev database it runs without a transaction (session is undefined).
export async function withTransaction(fn) {
  await connectDB();
  if (!(await supportsTransactions())) return fn(undefined);
  const session = await mongoose.startSession();
  try {
    let result;
    // withTransaction retries on transient errors (a failover, a write conflict).
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
