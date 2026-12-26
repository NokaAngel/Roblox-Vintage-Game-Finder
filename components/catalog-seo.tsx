import Link from "next/link";
import { CLASSIC_SEEDS } from "@/lib/classics";
import { loadArchiveIndex } from "@/lib/archive-index";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import { loadStarterPlaces } from "@/lib/starters";

export async function CatalogSeo() {
  "use cache";
  const [index, starters] = await Promise.all([loadArchiveIndex(), loadStarterPlaces()]);
  const classics = CLASSIC_SEEDS.map((seed) => {
    const archived = index.places.get(seed.placeId);
    const starter = starters.find((place) => place.placeId === seed.placeId);
    return {
      placeId: seed.placeId,
      name: starter?.name ?? archived?.name ?? seed.name ?? `Place ${seed.placeId}`,
      note: seed.note,
    };
  });
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
      },
      {
        "@type": "CollectionPage",
        name: "Vintage Catalog · Classic Roblox Places",
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        isPartOf: { "@type": "WebSite", url: SITE_URL },
      },
    ],
  };

  return (
    <section className="classic-shell classic-page px-3 pb-4 text-[12px] leading-5 text-[#333]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <h2 className="text-[16px] font-bold text-[#003399]">Classic Roblox places</h2>
      <p className="mt-1 max-w-3xl">
        Vintage Catalog lists early Roblox places, including archived Item.aspx
        names from 2006 to 2010. Open a place page for the archived title and
        creator, or use the catalog above to check whether it is still playable.
      </p>
      <ul className="mt-2 columns-1 gap-x-6 sm:columns-2">
        {classics.map((place) => (
          <li key={place.placeId}>
            <Link href={`/places/${place.placeId}`}>{place.name}</Link>
            {" · "}
            {place.note}
          </li>
        ))}
      </ul>
    </section>
  );
}
