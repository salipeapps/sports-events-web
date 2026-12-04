import type { Metadata } from "next";
import { HomeRoute, homeMetadata } from "../_public/homeRoute";
import type { CatalogSearchParams } from "@/presentation/public/catalogQuery";
import "../catalog.css";

type Props = { searchParams: Promise<CatalogSearchParams> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return homeMetadata("es", await searchParams);
}

export default async function HomePage({ searchParams }: Props) {
  return <HomeRoute locale="es" params={await searchParams} />;
}
