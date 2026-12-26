import type { Metadata } from "next";
import { CatalogApp } from "@/components/catalog-app";
import { CatalogSeo } from "@/components/catalog-seo";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function Home() {
  return (
    <>
      <CatalogApp />
      <CatalogSeo />
      <div className="classic-page">
        <div className="classic-shell">
          <SiteFooter />
        </div>
      </div>
    </>
  );
}
