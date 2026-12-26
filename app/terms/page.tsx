import type { Metadata } from "next";
import { InfoPage } from "@/components/info-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms for using the Vintage Catalog place checker.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <InfoPage title="Terms of Service">
      <p>Updated December 24, 2026.</p>
      <p>
        Vintage Catalog is an informational catalog. It reports public metadata
        about Roblox places and, when a capture exists, links to an archived
        Item.aspx page.
      </p>
      <h3>What the catalog does</h3>
      <p>
        A check may show a place name, creator, dates, visit counts, and a
        status. Those details come from public records and can change after the
        check. A status is not a promise that a place can be played.
      </p>
      <h3>What the catalog does not do</h3>
      <p>
        The catalog does not open a place, download a place file, or bypass an
        age gate, privacy setting, or other access limit. Links to Roblox and
        the Wayback Machine lead to those sites, which have their own terms.
      </p>
      <h3>Names and pages</h3>
      <p>
        Roblox names, place pages, and images belong to their owners. Vintage
        Catalog is not affiliated with Roblox Corporation. Archived pages are
        shown through links to the Wayback Machine.
      </p>
      <h3>No warranty</h3>
      <p>
        The catalog is provided as it is. A place can disappear, change name, or
        stop returning metadata after you check it. Use of this site signifies
        your acceptance of these terms.
      </p>
    </InfoPage>
  );
}
