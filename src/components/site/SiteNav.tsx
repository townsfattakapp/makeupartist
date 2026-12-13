"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";
import * as ui from "./styles";

export const NAV = [
  { href: "/services", label: "Services" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

/** The main links, with the academy after Portfolio while the studio has it switched on. */
function navItems(academy: boolean) {
  return academy ? [...NAV.slice(0, 2), { href: "/academy", label: "Academy" }, ...NAV.slice(2)] : NAV;
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DesktopNav({ academy = false }: { academy?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="hidden items-center gap-6 lg:flex xl:gap-8">
      {navItems(academy).map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={isActive(pathname, n.href) ? "page" : undefined}
          className={`${ui.link} text-[0.9rem] text-ink-2 hover:text-ink aria-[current=page]:text-ink`}
        >
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

/** Full-screen menu for phones. Closes on navigation, Escape and outside focus; returns focus to the toggle. */
export function MobileMenu({
  studioName,
  tagline,
  academy = false,
}: {
  studioName: string;
  tagline: string;
  academy?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const toggle = toggleRef.current;
    document.body.style.overflow = "hidden";
    const first = panelRef.current?.querySelector<HTMLElement>("a,button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && panelRef.current) {
        const items = [
          ...panelRef.current.querySelectorAll<HTMLElement>("a,button"),
        ];
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl?.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      toggle?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setOpen(true)}
        className="-mr-2 flex h-11 w-11 items-center justify-center text-ink lg:hidden"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="site-mobile-menu"
      >
        <Menu className="h-5 w-5" strokeWidth={1.5} />
      </button>
      {/* Portalled to <body>: the sticky header's backdrop blur would otherwise trap position:fixed inside it. */}
      {open &&
        createPortal(
          <div
            id="site-mobile-menu"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="fixed inset-0 z-[80] flex flex-col bg-bg lg:hidden"
          >
            <div
              className={`${ui.container} flex h-16 items-center justify-between`}
            >
              <span className="display text-xl text-ink">{studioName}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="-mr-2 flex h-11 w-11 items-center justify-center"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" strokeWidth={1.5} />
              </button>
            </div>
            {/* Any link inside closes the menu; navigation then happens as normal. */}
            <nav
              aria-label="Main"
              className={`${ui.container} mt-6 flex flex-1 flex-col`}
              onClick={(e) =>
                (e.target as HTMLElement).closest("a") && setOpen(false)
              }
            >
              <Link
                href="/"
                className="display border-b border-line py-4 text-3xl text-ink"
                aria-current={pathname === "/" ? "page" : undefined}
              >
                Home
              </Link>
              {navItems(academy).map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={isActive(pathname, n.href) ? "page" : undefined}
                  className="display border-b border-line py-4 text-3xl text-ink aria-[current=page]:italic"
                >
                  {n.label}
                </Link>
              ))}
              <div className="mt-auto pb-10">
                {tagline && <p className="eyebrow mb-4">{tagline}</p>}
                <Link href="/book" className={`${ui.btnPrimary} w-full`}>
                  Check your date
                </Link>
              </div>
            </nav>
          </div>,
          document.body,
        )}
    </>
  );
}
