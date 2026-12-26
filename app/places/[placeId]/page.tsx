import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { InfoPage } from "@/components/info-page";
import { loadArchiveIndex } from "@/lib/archive-index";
import { classicSeed } from "@/lib/classics";
import { SITE_URL } from "@/lib/site";
import { loadStarterPlaces } from "@/lib/starters";

type PlacePageProps = {
  params: Promise<{ placeId: string }>;
};

async function loadPlace(placeId: string) {
  "use cache";
  if (!/^\d{1,20}$/.test(placeId)) return null;
  const [index, starters] = await Promise.all([loadArchiveIndex(), loadStarterPlaces()]);
  const archived = index.places.get(placeId);
  const starter = starters.find((place) => place.placeId === placeId);
  const classic = classicSeed(placeId);
  if (!archived && !starter && !classic) return null;
  return {
    placeId,
    name: starter?.name ?? archived?.name ?? classic?.name ?? `Place ${placeId}`,
    creatorName:
      starter?.creatorName ?? archived?.creatorName ?? classic?.creatorName ?? null,
    archiveUrl: archived
      ? `https://web.archive.org/web/${archived.timestamp}/${archived.original}`
      : null,
  };
}

export async function generateMetadata({ params }: PlacePageProps): Promise<Metadata> {
  const { placeId } = await params;
  const place = await loadPlace(placeId);
  if (!place) return { title: "Place not in the catalog" };
  const title = `${place.name} (${place.placeId})`;
  const description = `${place.name} is classic Roblox place ${place.placeId}${
    place.creatorName ? `, created by ${place.creatorName}` : ""
  }. See the archived name and check the current place page.`;
  return {
    title,
    description,
    alternates: { canonical: `/places/${place.placeId}` },
    openGraph: { title, description, url: `${SITE_URL}/places/${place.placeId}` },
  };
}

async function PlaceRecord({ params }: PlacePageProps) {
  const { placeId } = await params;
  const place = await loadPlace(placeId);
  if (!place) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: place.name,
    url: `${SITE_URL}/places/${place.placeId}`,
    identifier: place.placeId,
    gamePlatform: "Roblox",
    ...(place.creatorName
      ? { author: { "@type": "Person", name: place.creatorName } }
      : {}),
  };

  return (
    <InfoPage title={place.name}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <p>
        {place.name} is Roblox place {place.placeId}
        {place.creatorName ? (
          <>
            {" "}
            by{" "}
            <Link href={`/creators/${encodeURIComponent(place.creatorName)}`}>
              {place.creatorName}
            </Link>
          </>
        ) : null}
        .
      </p>
      <p>
        <a href={`https://www.roblox.com/games/${place.placeId}`}>Current Roblox page</a>
        {place.archiveUrl ? (
          <>
            {" · "}
            <a href={place.archiveUrl}>Archived Item.aspx page</a>
          </>
        ) : null}
        {" · "}
        <Link href="/">Open the catalog</Link>
      </p>
    </InfoPage>
  );
}

export default function PlacePage({ params }: PlacePageProps) {
  return (
    <Suspense
      fallback={
        <InfoPage title="Classic Roblox place">
          <p>Loading this place page.</p>
        </InfoPage>
      }
    >
      <PlaceRecord params={params} />
    </Suspense>
  );
}
