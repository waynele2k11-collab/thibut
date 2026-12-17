/** Whether an image-service key is one that could work. Pure: the value is passed in. */
export function imageKeyUsable(value: string | undefined | null): boolean {
  const key = (value ?? "").trim();
  // .env.example ships a placeholder; it is not a key.
  return key.length >= 16 && !/^replace|^your[-_ ]|^changeme|^xxx/i.test(key) && !/\s/.test(key);
}

/** No image service has a key: one sentence, naming both keys. */
export { NO_PROVIDER_TEXT as NOT_CONFIGURED_TEXT } from "./providers";
export const MIGRATION_NEEDED_TEXT =
  "Image generation needs database migration 0013 (design help). Apply it, then try again.";
export const TEMP_MIGRATION_NEEDED_TEXT =
  "Making backgrounds without a Custom request needs database migration 0015 (design help temporary images). Apply it, then try again. Nothing was sent or counted.";
