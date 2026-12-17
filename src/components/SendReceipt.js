"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/http";
import { toast } from "@/components/Toaster";
import { whatsappLink, normalisePhone } from "@/lib/phone";
import { receiptText } from "@/lib/receiptText";

// Send the customer their receipt: email (sent by the server), WhatsApp or text
// message (opens on this computer with the receipt already typed in).
export default function SendReceipt({ order, customer }) {
  const [email, setEmail] = useState(customer?.email || "");
  const [shop, setShop] = useState(null);
  const [sending, setSending] = useState(false);
  const phone = customer?.phone || order.customerPhone || "";

  useEffect(() => {
    api("/api/settings").then((r) => r.ok && setShop(r.data));
  }, []);

  async function sendEmail() {
    if (sending) return;
    setSending(true);
    const res = await api(`/api/orders/${order._id}/send`, { method: "POST", body: { via: "email", to: email }, timeoutMs: 30000 });
    setSending(false);
    toast(res.ok ? `Receipt emailed to ${res.data.to}` : res.error);
  }

  // Opening WhatsApp happens in the browser; tell the server so it is on record.
  const record = (via) => api(`/api/orders/${order._id}/send`, { method: "POST", body: { via } });
  const text = receiptText(order, shop);

  return (
    <div className="field" style={{ gap: 8 }}>
      <span className="lbl">Send receipt to the customer</span>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <input
          className="input"
          type="email"
          placeholder="customer@email.com"
          aria-label="Customer email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={{ flex: "1 1 auto", minWidth: 0 }}
        />
        <button type="button" className="btn" onClick={sendEmail} disabled={sending || !email.trim()}>{sending ? "Sending…" : "Email"}</button>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <a
          className={"btn" + (phone ? "" : " disabled")}
          aria-disabled={!phone}
          href={phone ? whatsappLink(phone, text) : undefined}
          target="_blank"
          rel="noopener"
          onClick={(e) => (phone ? record("whatsapp") : e.preventDefault())}
        >
          WhatsApp
        </a>
        <a
          className={"btn" + (phone ? "" : " disabled")}
          aria-disabled={!phone}
          href={phone ? `sms:+${normalisePhone(phone)}?&body=${encodeURIComponent(text)}` : undefined}
          onClick={(e) => (phone ? record("sms") : e.preventDefault())}
        >
          Text message
        </a>
        {!phone && <span className="small">No phone number on file</span>}
      </div>
    </div>
  );
}
