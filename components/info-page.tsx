import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";

const INFO_LINKS = [
  { href: "/", label: "Catalog" },
  { href: "/about", label: "About Us" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
] as const;

export function InfoPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="classic-page">
      <div className="classic-shell flex min-w-0 flex-col gap-3">
        <div className="classic-masthead">
          <header className="classic-banner">
            <Link href="/" aria-label="Vintage Catalog home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/banner.png"
                alt="Vintage Catalog, Classic Place Catalog"
                width={997}
                height={197}
              />
            </Link>
          </header>
          <nav className="classic-nav classic-info-nav" aria-label="Site">
            {INFO_LINKS.map((item, index) => (
              <span key={item.href}>
                {index > 0 ? (
                  <span className="classic-nav-sep" aria-hidden="true">
                    {" "}
                    |{" "}
                  </span>
                ) : null}
                <Link href={item.href}>{item.label}</Link>
              </span>
            ))}
          </nav>
        </div>
        <article className="classic-info">
          <h2>{title}</h2>
          <div className="classic-info-body">{children}</div>
        </article>
        <SiteFooter />
      </div>
    </div>
  );
}
