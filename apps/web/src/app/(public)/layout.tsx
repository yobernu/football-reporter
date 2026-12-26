import type { ReactNode } from "react";
import { SiteFooter } from "@/components/news/site-footer";
import { SiteHeader } from "@/components/news/site-header";
import { Container } from "@/components/news/primitives";
import { SiteStructuredData } from "@/components/seo/structured-data";
import { fetchTeams } from "@/features/public/api";

export default async function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { teams } = await fetchTeams();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteStructuredData />
      <SiteHeader teams={teams} />
      <main className="flex-1 py-10 sm:py-14">
        <Container width="full">{children}</Container>
      </main>
      <SiteFooter teams={teams} />
    </div>
  );
}
