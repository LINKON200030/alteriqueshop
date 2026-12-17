"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CustomerForm from "@/components/CustomerForm";
import { toast } from "@/components/Toaster";
import { displayPhone } from "@/lib/phone";
import { fmtDate } from "@/lib/dates";
import { api } from "@/lib/http";

export default function Customers() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [list, setList] = useState([]);
  const [adding, setAdding] = useState(false);

  // Live search: results update as you type
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const res = await api(`/api/customers?limit=100&q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
      if (res.ok) setList(res.data);
      else if (!res.aborted) toast(res.error);
    }, 180);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  return (
    <>
      <header className="head">
        <div><div className="eyebrow">CRM</div><h1>Customers</h1></div>
        <button type="button" className="btn dark" onClick={() => setAdding(true)}>+ Add customer</button>
      </header>

      <div className="row">
        <label htmlFor="cq" className="sr-only">Search customers</label>
        <input id="cq" className="input" type="search" autoFocus placeholder="Start typing a name, phone, email or C-number…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 320px" }} />
      </div>

      <div className="table-wrap">
        <table style={{ minWidth: 640 }}>
          <thead><tr>
            <th scope="col" style={{ width: "16%" }}>No.</th>
            <th scope="col" style={{ width: "30%" }}>Name</th>
            <th scope="col" style={{ width: "20%" }}>Phone</th>
            <th scope="col" style={{ width: "22%" }}>Email</th>
            <th scope="col" style={{ width: "12%" }}>Updated</th>
          </tr></thead>
          <tbody>
            {!list.length && <tr><td colSpan={5} className="empty">{q ? "No match. Add them as a new customer." : "No customers yet."}</td></tr>}
            {list.map((c) => (
              <tr key={c._id} className="click" tabIndex={0} onClick={() => router.push(`/customers/${c._id}`)} onKeyDown={(e) => e.key === "Enter" && router.push(`/customers/${c._id}`)}>
                <td>{c.customerNo}</td>
                <th scope="row">{c.name}</th>
                <td>{displayPhone(c.phone)}</td>
                <td>{c.email}</td>
                <td>{fmtDate(c.updatedAt, { day: "numeric", month: "short" })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && (
        <CustomerForm
          onClose={() => setAdding(false)}
          onSaved={(c, { existing }) => {
            setAdding(false);
            toast(existing ? `Already saved as ${c.customerNo}` : `Saved as ${c.customerNo}`);
            router.push(`/customers/${c._id}`);
          }}
        />
      )}
    </>
  );
}
