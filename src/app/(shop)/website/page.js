"use client";
import { useState } from "react";
import QuotesTab from "@/components/website/QuotesTab";
import MessagesTab from "@/components/website/MessagesTab";
import BlogTab from "@/components/website/BlogTab";
import PagesTab from "@/components/website/PagesTab";
import CustomersTab from "@/components/website/CustomersTab";
import { toast } from "@/components/Toaster";

const TABS = [
  ["quotes", "Quote requests", QuotesTab],
  ["messages", "Messages", MessagesTab],
  ["customers", "Customers", CustomersTab],
  ["blog", "Blog", BlogTab],
  ["pages", "Text & pictures", PagesTab],
];

// alterique.co.uk, managed entirely from here — the owner never needs the
// website's own admin page: quote requests (and whether their emails arrive),
// contact messages, the website's customer list, the blog, and every piece of
// text and every picture on the site.
export default function WebsitePage() {
  const [tab, setTab] = useState("quotes");
  const [dirty, setDirty] = useState(false);
  const Tab = TABS.find(([k]) => k === tab)[2];

  function open(k) {
    if (dirty && k !== tab) return toast("Save or cancel your changes first");
    setTab(k);
  }
  return (
    <>
      <header className="head">
        <div><div className="eyebrow">alterique.co.uk</div><h1>Website</h1></div>
        <div className="row">
          {TABS.map(([k, label]) => <button key={k} type="button" className="pill" aria-pressed={tab === k} onClick={() => open(k)}>{label}</button>)}
        </div>
      </header>
      <Tab onDirty={setDirty} />
    </>
  );
}
