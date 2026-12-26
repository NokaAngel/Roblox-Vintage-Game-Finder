import type { Metadata } from "next";
import { InfoPage } from "@/components/info-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What Vintage Catalog stores in the browser and what a place check sends.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <InfoPage title="Privacy Policy">
      <p>Updated December 24, 2026.</p>
      <p>
        Vintage Catalog does not ask you to create an account, and it does not
        set a sign-in cookie of its own.
      </p>
      <h3>What stays in this browser</h3>
      <p>
        The saved list and recent place checks are stored in this browser only,
        under the names <code>vintage-catalog-list</code> and{" "}
        <code>vintage-catalog-history</code>. They are not sent to a Vintage
        Catalog account, because there is no account. Clearing this site&apos;s
        data in the browser removes them. Export writes the saved list as a text
        file on your device.
      </p>
      <h3>What a check sends</h3>
      <p>
        A lookup, search, creator search, archive search, browse, or ID scan sends the place ID, link,
        creator name, or search text to this site. The site then asks public Roblox metadata
        services and, for archive search, the Wayback Machine. Those services
        receive the request needed to answer the check. This catalog does not
        ask Roblox for a password and does not download a place file.
      </p>
      <p>
        Public place records that have already been checked are kept in the
        catalog cache so later visits can browse them. That cache stores place
        names, status, visits, and thumbnail addresses. It does not store a
        visitor account.
      </p>
      <h3>What this site does not do</h3>
      <p>
        Vintage Catalog does not sell a list of visitors, and it does not use
        the saved list to identify you on another site. Server logs from the
        host that runs the site may still record ordinary request details, such
        as the time of a check.
      </p>
    </InfoPage>
  );
}
