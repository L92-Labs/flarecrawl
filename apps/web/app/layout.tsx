import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Flarecrawl",
    template: "%s · Flarecrawl",
  },
  description:
    "Firecrawl-shaped scrape, crawl, and extract — native on Cloudflare Workers.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
