import type { Metadata } from "next";
import { OccurrenceRoute, occurrenceMetadata } from "../../../_public/occurrenceRoute";
import "../../../catalog.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return occurrenceMetadata("en", (await params).id);
}

export default async function EnglishOccurrencePage({ params }: Params) {
  return <OccurrenceRoute locale="en" id={(await params).id} />;
}
