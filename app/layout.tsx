import type { Metadata } from "next";
import { Comic_Neue } from "next/font/google";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const comic = Comic_Neue({
  variable: "--font-comic",
  subsets: ["latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Vintage Catalog · Classic Roblox Places",
    template: "%s · Vintage Catalog",
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "classic Roblox",
    "vintage Roblox",
    "Roblox place catalog",
    "2006 Roblox",
    "2007 Roblox",
    "2008 Roblox",
    "Item.aspx",
    "Crossroads",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: "Vintage Catalog · Classic Roblox Places",
    description: SITE_DESCRIPTION,
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Vintage Catalog, classic Roblox place catalog" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vintage Catalog · Classic Roblox Places",
    description: SITE_DESCRIPTION,
    images: ["/og.jpg"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${comic.variable} h-full`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
