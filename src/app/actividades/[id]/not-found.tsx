import { OccurrenceNotFound, occurrenceNotFoundMetadata } from "../../_public/occurrenceRoute";
import "../../catalog.css";

export const metadata = occurrenceNotFoundMetadata("es");

export default function NotFound() {
  return <OccurrenceNotFound locale="es" />;
}
