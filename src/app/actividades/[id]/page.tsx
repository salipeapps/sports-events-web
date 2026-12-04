import type { Metadata } from "next";
import { OccurrenceRoute, occurrenceMetadata } from "../../_public/occurrenceRoute";
import "../../catalog.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return occurrenceMetadata("es", (await params).id);
}

export default async function OccurrencePage({ params }: Params) {
  return <OccurrenceRoute locale="es" id={(await params).id} />;
}
