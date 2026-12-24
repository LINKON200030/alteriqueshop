"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/http";
import ReceiptDoc from "@/components/ReceiptDoc";
import { PrintSheet } from "@/components/PaperPrint";

// Preview of a receipt on A5 or A4 paper, opened in the SAME tab (the till has no
// tabs), with Back. Printing goes to the laser printer: ?paper=a5|a4,
// ?copy=customer|shop. Normal printing of new orders goes to the roll printer
// through the print agent; this page is for a lost receipt or when the roll
// printer is down.
function PrintView() {
  const { id } = useParams();
  const sp = useSearchParams();
  const router = useRouter();
  const paper = sp.get("paper") === "a4" ? "A4" : "A5";
  const copy = sp.get("copy") === "shop" ? "shop" : "customer";
  const [data, setData] = useState(null);
  const [shop, setShop] = useState(null);
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    api(`/api/orders/${encodeURIComponent(id)}`).then((r) => (r.ok ? setData(r.data) : setError(r.error || "Could not load the order")));
    // The letterhead is best-effort: a receipt must still print if settings fail.
    api("/api/settings").then((r) => r.ok && setShop(r.data));
  }, [id]);

  const back = () => (window.history.length > 1 ? router.back() : router.push("/orders"));
  const link = (p, c) => `/print/${encodeURIComponent(id)}?paper=${p}&copy=${c}`;

  if (error) return <div className="print-wrap"><div className="bar"><button type="button" className="btn" onClick={back}>← Back</button></div><div className="error">{error}</div></div>;
  if (!data) return <div className="print-wrap"><div className="small">Loading…</div></div>;

  const doc = <ReceiptDoc order={data.order} customer={data.customer} shop={shop} copy={copy} paper={paper} />;
  return (
    <div className="print-wrap">
      <div className="bar no-print">
        <button type="button" className="btn" onClick={back}>← Back</button>
        <div className="seg" aria-label="Paper size">
          <Link href={link("a5", copy)} replace aria-current={paper === "A5"} className={paper === "A5" ? "on" : ""}>A5</Link>
          <Link href={link("a4", copy)} replace aria-current={paper === "A4"} className={paper === "A4" ? "on" : ""}>A4</Link>
        </div>
        <div className="seg" aria-label="Which copy">
          <Link href={link(paper.toLowerCase(), "customer")} replace className={copy === "customer" ? "on" : ""}>Customer</Link>
          <Link href={link(paper.toLowerCase(), "shop")} replace className={copy === "shop" ? "on" : ""}>Shop copy</Link>
        </div>
        <button type="button" className="btn dark" onClick={() => setPrinting(true)} disabled={printing}>{printing ? "Printing…" : `Print ${paper}`}</button>
      </div>
      <div className={"sheet " + paper.toLowerCase()}>{doc}</div>
      {printing && <PrintSheet paper={paper} onDone={() => setPrinting(false)}>{doc}</PrintSheet>}
    </div>
  );
}

// useSearchParams needs a Suspense boundary in Next.js 15
export default function PrintPage() {
  return (
    <Suspense fallback={<div className="print-wrap"><div className="small">Loading…</div></div>}>
      <PrintView />
    </Suspense>
  );
}
