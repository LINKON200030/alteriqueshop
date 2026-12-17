import nodemailer from "nodemailer";

// Outgoing email over SMTP (customer receipts and technical alerts). Node only.
// Any SMTP provider works. For Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=465,
// SMTP_USER=the address, SMTP_PASS=a Google "app password" (not the normal one).

let transport = null;

export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && (process.env.MAIL_FROM || process.env.SMTP_USER));
}

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
      // Never let a slow mail server hold up the till.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transport;
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  if (!mailConfigured()) throw new Error("Email is not set up on the server (SMTP_HOST / MAIL_FROM). See OPERATIONS.md.");
  return getTransport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html,
    replyTo: replyTo || undefined,
  });
}

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || "").trim());
