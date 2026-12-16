export type RegistrationMethod = "WEB" | "WHATSAPP" | "PHONE" | "EMAIL";
export type RegistrationAction = "OPEN_HTTPS" | "COPY_NUMBER" | "CALL" | "COMPOSE_EMAIL";
export interface PublicRegistration {
  method: RegistrationMethod;
  destination: string;
  action: RegistrationAction;
}
export interface OrganizerRegistration {
  method: RegistrationMethod;
  destination: string;
  evidenceUrl: string;
  organizerPublished: boolean;
}
export const registrationActions = {
  WEB: "OPEN_HTTPS",
  WHATSAPP: "COPY_NUMBER",
  PHONE: "CALL",
  EMAIL: "COMPOSE_EMAIL",
} as const;

// Match the entire raw path of a reviewed public resource. Only its ID is masked for the digit check.
const momoyogaLesson =
  /^((https:\/\/(?:www[.])?momoyoga[.]com\/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\/lesson\/)[1-9][0-9]{0,11})\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\/?(?![\s\S])/;

/** Same conservative grammar as Engine Registration.safePublicUrl. */
export function isSafeRegistrationUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    !/^https:\/\/[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?([.][a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+(\/[a-zA-Z0-9/_.~-]*)?(?![\s\S])/.test(
      value,
    ) ||
    /token|secret|password|api[_-]?key|[.]local(\/|$)|[.]internal(\/|$)/i.test(value)
  )
    return false;
  if (/^[0-9.]+$/.test(new URL(value).hostname)) return false;
  // Match Engine Registration.safePublicUrl and STAGING catalog_read.safe_url.
  // A complete five-word lowercase slug is descriptive rather than opaque.
  const readableSlug = /^[a-z]{3,24}(-[a-z]{3,24}){4,12}$/;
  const lesson = momoyogaLesson.exec(value);
  const digitScan = lesson ? lesson[2] + "x/" + lesson[3] : value;
  if (/([0-9][ .()/_~-]*){7}/.test(digitScan)) return false;
  // Only the final slug of a reviewed lesson may use capitalized descriptive words.
  const opaqueScan = lesson && readableSlug.test(lesson[3].toLowerCase()) ? lesson[1] : value;
  // A year-suffixed slug may also name race distances (10k, 5k) or years; at least one distance is required (#346).
  const distanceSlug = /^([a-z]{2,24}|[0-9]{1,3}k)(-([a-z]{2,24}|[0-9]{1,3}k|20[2-9][0-9])){3,12}-20[2-9][0-9]$/;
  const distanceToken = /(^|-)[0-9]{1,3}k(-|$)/;
  return !opaqueScan
    .split("/")
    .some(
      (segment) =>
        /[A-Za-z0-9_-]{32}/.test(segment) &&
        !/^[a-z]{2,24}(-[a-z]{2,24}){3,12}-20[2-9][0-9]$/.test(segment) &&
        !readableSlug.test(segment) &&
        !(distanceSlug.test(segment) && distanceToken.test(segment)),
    );
}
export function isRegistrationDestination(method: unknown, value: unknown): method is RegistrationMethod {
  if (typeof value !== "string") return false;
  switch (method) {
    case "WEB":
      return isSafeRegistrationUrl(value) && !/(^|\.)(wa\.me|whatsapp\.com)$/i.test(new URL(value).hostname);
    case "WHATSAPP":
    case "PHONE":
      return /^\+[1-9][0-9]{6,14}$/.test(value);
    case "EMAIL":
      return (
        value.length <= 254 &&
        value.indexOf("@") <= 64 &&
        /^[A-Za-z0-9]+([._+-][A-Za-z0-9]+)*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?([.][A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(
          value,
        ) &&
        !/[.](local|internal)$/i.test(value)
      );
    default:
      return false;
  }
}
export function decodePublicRegistration(value: unknown): PublicRegistration {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INCOMPATIBLE_CONTRACT");
  const raw = value as Record<string, unknown>;
  if (
    Object.keys(raw).length !== 3 ||
    !isRegistrationDestination(raw.method, raw.destination) ||
    raw.action !== registrationActions[raw.method]
  )
    throw new Error("INCOMPATIBLE_CONTRACT");
  return { method: raw.method, destination: raw.destination as string, action: raw.action } as PublicRegistration;
}
