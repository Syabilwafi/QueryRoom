"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useLab } from "./lab-provider";

const NAV_ITEMS = [
  { href: "/" as const, label: "Terminal", match: (p: string) => p === "/" },
  {
    href: "/practice" as const,
    label: "Practice",
    match: (p: string) => p === "/practice" || p.startsWith("/practice/"),
  },
  { href: "/database" as const, label: "Database", match: (p: string) => p === "/database" },
  { href: "/downloads" as const, label: "Downloads", match: (p: string) => p === "/downloads" },
];

export default function Header() {
  const pathname = usePathname() || "/";
  const { storageStatus, apiConnected } = useLab();

  const statusText = apiConnected
    ? "Supabase API synced"
    : storageStatus === "local"
      ? "Local workspace"
      : "Session only";

  return (
    <header className="qr-header">
      <div className="top">
        <Link className="brand" href="/" aria-label="Queryroom home">
          <span className="logo" aria-hidden="true">
            ≋
          </span>
          Queryroom
        </Link>
        <nav className="qr-nav" aria-label="Main navigation">
          {NAV_ITEMS.map(({ href, label, match }) => {
            const active = match(pathname);
            return (
              <Link
                key={href}
                href={href}
                className={active ? "active" : undefined}
                aria-current={active ? "page" : undefined}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <span className="saved">
          <span className="saved-dot" aria-hidden="true" />
          {statusText}
        </span>
      </div>
    </header>
  );
}
