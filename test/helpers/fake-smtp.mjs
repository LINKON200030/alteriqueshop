// A pretend mail server: accepts every message and keeps it, sends nothing.
// const mail = await startFakeSmtp({ port: 2525 }); mail.messages -> [{ from, to, subject, body }]
import { createServer } from "node:net";

export async function startFakeSmtp({ port = 2525, host = "127.0.0.1" } = {}) {
  const messages = [];
  const server = createServer((socket) => {
    let mode = "cmd";
    let buffer = "";
    let msg = { to: [] };
    const say = (s) => socket.write(s + "\r\n");
    socket.on("error", () => {});
    say("220 fake-smtp ready");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (true) {
        if (mode === "data") {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          const raw = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          const subject = /^Subject: (.*)$/im.exec(raw)?.[1]?.trim() || "";
          const split = raw.indexOf("\r\n\r\n");
          messages.push({ ...msg, subject: decodeSubject(subject), raw, body: split >= 0 ? raw.slice(split + 4) : raw, at: new Date() });
          msg = { to: [] };
          mode = "cmd";
          say("250 OK queued");
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl < 0) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO" || verb === "HELO") say("250 fake-smtp");
        else if (verb === "MAIL") { msg.from = line.slice(10).trim(); say("250 OK"); }
        else if (verb === "RCPT") { msg.to.push(line.slice(8).trim()); say("250 OK"); }
        else if (verb === "DATA") { mode = "data"; say("354 go ahead"); }
        else if (verb === "QUIT") { say("221 bye"); socket.end(); return; }
        else if (verb === "RSET" || verb === "NOOP") say("250 OK");
        else say("250 OK");
      }
    });
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, host, resolve); });
  return {
    messages,
    port,
    waitFor: async (pred, ms = 30000) => {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        const m = messages.find(pred);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error("Expected email did not arrive. Got: " + messages.map((m) => m.subject).join(" | "));
    },
    stop: () => new Promise((r) => server.close(() => r())),
  };
}

// "=?UTF-8?Q?...?=" / "=?UTF-8?B?...?=" -> text
function decodeSubject(s) {
  return s.replace(/=\?utf-8\?([qb])\?([^?]*)\?=/gi, (_, enc, text) =>
    enc.toLowerCase() === "b"
      ? Buffer.from(text, "base64").toString("utf8")
      : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8")
  ).replace(/\s+(?==\?)/g, "");
}
