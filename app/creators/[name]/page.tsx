import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { InfoPage } from "@/components/info-page";
import { loadArchiveIndex } from "@/lib/archive-index";
import { SITE_URL } from "@/lib/site";

type CreatorPageProps = {
  params: Promise<{ name: string }>;
};

async function loadCreatorPlaces(rawName: string) {
  "use cache";
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    decoded = rawName;
  }
  const name = decoded.trim();
  if (name.length < 2 || name.length > 60) return null;
  const index = await loadArchiveIndex();
  const places = [...index.places.values()]
    .filter((place) => place.creatorName.trim().toLowerCase() === name.toLowerCase())
    .sort((left, right) => Number(left.placeId) - Number(right.placeId));
  if (places.length === 0) return null;
  return { name: places[0]?.creatorName ?? name, places };
}

export async function generateMetadata({ params }: CreatorPageProps): Promise<Metadata> {
  const { name } = await params;
  const creator = await loadCreatorPlaces(name);
  if (!creator) return { title: "Creator not in the catalog" };
  const title = `${creator.name} classic Roblox places`;
  const description = `${creator.places.length} archived classic Roblox places by ${creator.name}.`;
  const canonical = `/creators/${encodeURIComponent(creator.name)}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: `${SITE_URL}${canonical}`,
    },
  };
}

async function CreatorRecord({ params }: CreatorPageProps) {
  const { name } = await params;
  const creator = await loadCreatorPlaces(name);
  if (!creator) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${creator.name} classic Roblox places`,
    url: `${SITE_URL}/creators/${encodeURIComponent(creator.name)}`,
    about: { "@type": "Person", name: creator.name },
  };

  return (
    <InfoPage title={`${creator.name} places`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <p>
        {creator.places.length} archived classic Roblox{" "}
        {creator.places.length === 1 ? "place" : "places"} by {creator.name}.
      </p>
      <ul>
        {creator.places.map((place) => (
          <li key={place.placeId}>
            <Link href={`/places/${place.placeId}`}>
              {place.name} ({place.placeId})
            </Link>
          </li>
        ))}
      </ul>
    </InfoPage>
  );
}

export default function CreatorPage({ params }: CreatorPageProps) {
  return (
    <Suspense
      fallback={
        <InfoPage title="Classic Roblox creator">
          <p>Loading this creator page.</p>
        </InfoPage>
      }
    >
      <CreatorRecord params={params} />
    </Suspense>
  );
}
