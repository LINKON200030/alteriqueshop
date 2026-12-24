"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

// Icons are inline so the till needs no icon library (and no network on boot).
const I = {
  till: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h16l-1 12H5L4 8Z" /><path d="M8 8V6a4 4 0 0 1 8 0v2" /><path d="M12 12v4" /><path d="M10 14h4" />
    </svg>
  ),
  orders: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 5h11" /><path d="M8 12h11" /><path d="M8 19h11" /><path d="M4 5h.01" /><path d="M4 12h.01" /><path d="M4 19h.01" />
    </svg>
  ),
  customers: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.4" /><path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  ),
  partners: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9h16l-1.2 10.5a1 1 0 0 1-1 .9H6.2a1 1 0 0 1-1-.9L4 9Z" /><path d="M4 9l1.8-4.4A1 1 0 0 1 6.7 4h10.6a1 1 0 0 1 .9.6L20 9" /><path d="M9.5 13h5" />
    </svg>
  ),
  website: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17" /><path d="M12 3.5c5 5 5 12 0 17c-5-5-5-12 0-17Z" />
    </svg>
  ),
  prices: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v18" /><path d="M16.5 7.5c-.6-1.2-2.1-2-4.5-2-2.5 0-4 1-4 2.8 0 4 8.5 2.2 8.5 6.2 0 1.9-1.7 3-4.5 3-2.4 0-3.9-.8-4.5-2" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 14.6a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.5 1Z" />
    </svg>
  ),
  reports: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20V4" /><path d="M4 20h16" /><path d="M8 20v-6" /><path d="M13 20V9" /><path d="M18 20v-9" />
    </svg>
  ),
};

const LINKS = [
  ["/", "New order", I.till],
  ["/orders", "Orders", I.orders],
  ["/customers", "Customers", I.customers],
  ["/partners", "Retail partners", I.partners],
  ["/reports", "Reports", I.reports],
  ["/website", "Website", I.website],
  ["/prices", "Price list", I.prices],
  ["/settings", "Settings", I.settings],
];

export default function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const isOn = (href) => (href === "/" ? path === "/" : path.startsWith(href));

  // Escape closes the drawer — the till is driven by keyboard as much as mouse.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <>
      {open && <div className="side-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside className={open ? "side open" : "side"}>
        <button
          type="button"
          className="brand"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Hide menu" : "Show menu"}
          title={open ? "Hide menu" : "Show menu"}
        >
          <span className="mark">a</span>
          <span className="t">alterique</span>
        </button>

        <nav aria-label="Main">
          {LINKS.map(([href, label, icon]) => (
            <Link
              key={href}
              href={href}
              className={isOn(href) ? "on" : undefined}
              aria-current={isOn(href) ? "page" : undefined}
              title={label}
              onClick={() => setOpen(false)}
            >
              {icon}
              <span className="t">{label}</span>
            </Link>
          ))}
        </nav>

        <div className="foot">
          <span className="t till">Till 1</span>
          <button type="button" className="out" onClick={logout} title="Sign out" aria-label="Sign out">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 20H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h8" /><path d="M17 15l3-3-3-3" /><path d="M20 12H10" />
            </svg>
            <span className="t">Sign out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
