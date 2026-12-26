import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="classic-footer">
      <hr />
      <p className="classic-legalese">
        Vintage Catalog is not affiliated with Roblox Corporation.
        <br />
        Checks use public place metadata and archived Item.aspx pages. This
        catalog does not open, download, or bypass access to a place.
        <br />
        Use of this site signifies your acceptance of the{" "}
        <Link href="/terms">Terms of Service</Link>.
        <br />
        <Link href="/privacy">Privacy Policy</Link>
        {" | "}
        <Link href="/about">About Us</Link>
        {" | "}
        <Link href="/terms">Terms of Service</Link>
      </p>
    </footer>
  );
}
