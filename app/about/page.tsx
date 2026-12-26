import type { Metadata } from "next";
import { InfoPage } from "@/components/info-page";

export const metadata: Metadata = {
  title: "About Us",
  description:
    "What Vintage Catalog checks, and how it treats classic Roblox places.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <InfoPage title="About Us">
      <p>
        Vintage Catalog is a small catalog for early Roblox places. It looks up
        a place ID, a current <code>/games/</code> link, or an old{" "}
        <code>Item.aspx</code> link, then shows what is still true about that
        place.
      </p>
      <p>Each record can show one of these results:</p>
      <ul>
        <li>Playing now, when the latest public check still shows players.</li>
        <li>Page available, when Roblox still publishes the place page.</li>
        <li>Unrated, when a signed-out check cannot confirm play access.</li>
        <li>Restricted, when the public record marks the place as restricted.</li>
        <li>
          Gone from site, when the place ID was found but Roblox no longer
          presents it as a normal public game page.
        </li>
        <li>Missing, when Roblox has no place for that ID.</li>
      </ul>
      <p>
        Browse pages through the cached catalog. Creator search lists a
        username&apos;s current games and the classic places saved under that
        name. Archive search reads Wayback Machine
        copies of Item.aspx pages captured from 2006 to 2010. An archived
        Item.aspx link appears only when that capture exists. The current
        Roblox page is <code>/games/</code> plus the place ID. Checked place
        records are kept so a later visit can browse them without starting over.
      </p>
      <p>
        The catalog grew out of Roblox Vintage Game Finder, a 2025 script that
        walked early place IDs. This site is not affiliated with Roblox
        Corporation.
      </p>
    </InfoPage>
  );
}
