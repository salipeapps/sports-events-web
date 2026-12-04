import { OccurrenceNotFound, occurrenceNotFoundMetadata } from "../../../_public/occurrenceRoute";
import "../../../catalog.css";

export const metadata = occurrenceNotFoundMetadata("en");

export default function NotFound() {
  return <OccurrenceNotFound locale="en" />;
}
