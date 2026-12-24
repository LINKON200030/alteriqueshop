// A pretend Bixolon SRP-275III on the network (raw TCP, default port 9100).
//
// Behaves like the real one where it matters to the print agent:
//  - DLE EOT n (real-time status) is answered at once, even mid-job.
//  - Everything else is "printed" in order from a buffer. While the paper is out
//    or the cover is open the buffer stops, and carries on when it is fixed.
//  - GS r 1 is answered only when the printer reaches it in the buffer.
//  - Every command is checked against the manual, and every line against the
//    40-column limit (see escpos-check.mjs).
//
// const p = await startFakePrinter({ port: 9100 }); p.slips, p.errors, p.setState("paper_out"), p.stop()

import { createServer } from "node:net";
import { tokenize, PrintModel } from "./escpos-check.mjs";

export async function startFakePrinter({ port = 9100, host = "127.0.0.1", msPerLine = 2 } = {}) {
  const model = new PrintModel();
  const printer = {
    state: "ok", // ok | paper_out | cover_open | off
    slips: model.slips,
    errors: model.errors,
    commandErrors: [],
    commandsSeen: new Set(),
    connections: 0,
    linesPrinted: 0,
    runOutAfterLines: null, // simulate the roll ending part way through a job
    jobsWithConfirm: 0,
    listeners: new Set(),
  };
  const queue = []; // { token, socket }
  let busy = false;

  const statusByte = (n) => {
    const s = printer.state;
    if (n === 1) return 0x12 | (s === "ok" ? 0 : 0x08);
    if (n === 2) return 0x12 | (s === "cover_open" ? 0x04 : 0) | (s === "paper_out" ? 0x20 : 0);
    if (n === 3) return 0x12;
    return 0x12 | (s === "paper_out" ? 0x60 : 0);
  };

  const notify = () => { for (const fn of printer.listeners) fn(); };

  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) {
        if (printer.state !== "ok") return; // stopped: carries on when setState("ok")
        const { token, socket } = queue.shift();
        if (token.cmd === "GS r") {
          printer.jobsWithConfirm++;
          if (!socket.destroyed) socket.write(Buffer.from([0x00])); // paper adequate
          continue;
        }
        model.feed(token);
        if (token.cmd === "LF") {
          printer.linesPrinted++;
          if (printer.runOutAfterLines !== null && --printer.runOutAfterLines <= 0) {
            printer.runOutAfterLines = null;
            printer.state = "paper_out";
          }
          if (msPerLine) await new Promise((r) => setTimeout(r, msPerLine));
        }
        if (token.cmd === "GS V") notify();
      }
    } finally {
      busy = false;
    }
  }

  const server = createServer((socket) => {
    if (printer.state === "off") return socket.destroy();
    printer.connections++;
    let pending = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      const { tokens, errors, rest } = tokenize(Buffer.concat([pending, chunk]), { partial: true });
      pending = Buffer.from(rest);
      printer.commandErrors.push(...errors);
      for (const t of tokens) {
        if (t.cmd) printer.commandsSeen.add(t.cmd);
        if (t.realtime) socket.write(Buffer.from([statusByte(t.args[0])]));
        else queue.push({ token: t, socket });
      }
      pump();
    });
  });
  const sockets = new Set();
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, host, resolve); });

  printer.port = port;
  printer.setState = (state) => {
    printer.state = state;
    if (state === "off") for (const s of sockets) s.destroy();
    if (state === "ok") pump();
  };
  // Resolves once at least n slips have been cut (or rejects after ms).
  printer.waitForSlips = (n, ms = 60000) =>
    new Promise((resolve, reject) => {
      if (printer.slips.length >= n) return resolve(printer.slips);
      const timer = setTimeout(() => { printer.listeners.delete(check); reject(new Error(`Only ${printer.slips.length} of ${n} slips printed within ${ms}ms`)); }, ms);
      const check = () => { if (printer.slips.length >= n) { clearTimeout(timer); printer.listeners.delete(check); resolve(printer.slips); } };
      printer.listeners.add(check);
    });
  printer.stop = () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); });
  return printer;
}
