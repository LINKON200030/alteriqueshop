// Automatic off-site backups to a private Cloudflare R2 bucket. Node only.
//
// Runs on the server (Vercel), called by the cron at /api/cron/backup, so the
// database password never has to be on the shop PC. The archive is exactly the
// format of `npm run backup` (gzipped Extended JSON, every collection), so
// `npm run restore -- <file> --yes` restores it. See OPERATIONS.md §3.
//
// Settings (Vercel environment):
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
//   BACKUP_KEEP_DAYS   how long to keep archives (default 30)
//   R2_ENDPOINT        only to point at a test server instead of Cloudflare

import { gzipSync } from "node:zlib";
import mongoose from "mongoose";
import { EJSON } from "bson";
import { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { connectDB } from "@/lib/db";

export const PREFIX = "backups/";

export function r2Configured() {
  return Boolean(process.env.R2_BUCKET && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && (process.env.R2_ACCOUNT_ID || process.env.R2_ENDPOINT));
}

function client() {
  return new S3Client({
    region: "auto",
    endpoint: process.env.R2_ENDPOINT || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: Boolean(process.env.R2_ENDPOINT),
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
    // Cloudflare's advice for R2: only send checksums where the API requires them.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

// Every collection, type-faithful, gzipped. Same layout as scripts/backup.mjs.
export async function buildArchive() {
  await connectDB();
  const db = mongoose.connection.db;
  const names = (await db.listCollections().toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();
  const payload = { meta: { app: "alterique-shop", format: 1, takenAt: new Date().toISOString(), database: db.databaseName, source: "cron" }, collections: {} };
  const counts = {};
  for (const name of names) {
    const docs = await db.collection(name).find({}).toArray();
    payload.collections[name] = docs;
    counts[name] = docs.length;
  }
  return { body: gzipSync(EJSON.stringify(payload, { relaxed: false }), { level: 9 }), counts };
}

// alterique-2026-12-24-1830.json.gz in UTC: sorts by time, matches `npm run backup`.
export function archiveName(date = new Date()) {
  const iso = date.toISOString();
  return `alterique-${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}.json.gz`;
}

export async function uploadBackup() {
  const { body, counts } = await buildArchive();
  const key = PREFIX + archiveName();
  const s3 = client();
  await s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key, Body: body, ContentType: "application/gzip" }));
  const removed = await pruneOld(s3);
  return { key, bytes: body.length, counts, removed };
}

// Keep BACKUP_KEEP_DAYS (default 30) of archives; delete older ones.
export async function pruneOld(s3 = client(), now = Date.now()) {
  const days = Math.max(1, Number(process.env.BACKUP_KEEP_DAYS || 30));
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const old = [];
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET, Prefix: PREFIX, ContinuationToken: token }));
    for (const o of page.Contents || []) if (o.LastModified && new Date(o.LastModified).getTime() < cutoff) old.push(o.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  for (let i = 0; i < old.length; i += 1000) {
    await s3.send(new DeleteObjectsCommand({ Bucket: process.env.R2_BUCKET, Delete: { Objects: old.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
  }
  return old;
}
