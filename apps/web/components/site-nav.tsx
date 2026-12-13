import Link from "next/link";

export function SiteNav({ apiDocs }: { apiDocs: string }) {
  return (
    <nav className="site-nav">
      <Link href="/" className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="brand-mark" src="/logo.svg" alt="" width={28} height={28} />
        Flarecrawl
      </Link>
      <div className="nav-links">
        <Link href="/playground">Playground</Link>
        <a href={apiDocs}>Docs</a>
      </div>
    </nav>
  );
}
