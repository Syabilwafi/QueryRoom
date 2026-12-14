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
  const { storageStatus, apiConnected, user } = useLab();

  const statusText = user
    ? `${user.fullName} (${user.role})`
    : apiConnected
      ? "API ready · Sign in"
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
          {user?.role === "instructor" ? (
            <Link
              href="/admin"
              className={pathname === "/admin" ? "active" : undefined}
              aria-current={pathname === "/admin" ? "page" : undefined}
            >
              Admin
            </Link>
          ) : null}
        </nav>
        <Link href="/login" className="saved savedLink">
          <span className="saved-dot" aria-hidden="true" />
          {statusText}
        </Link>
      </div>
    </header>
  );
}
