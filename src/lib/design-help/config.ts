/** Whether an image-service key is one that could work. Pure: the value is passed in. */
export function imageKeyUsable(value: string | undefined | null): boolean {
  const key = (value ?? "").trim();
  // .env.example ships a placeholder; it is not a key.
  return key.length >= 16 && !/^replace|^your[-_ ]|^changeme|^xxx/i.test(key) && !/\s/.test(key);
}

export const NOT_CONFIGURED_TEXT =
  "Image generation is not set up on this site: no image-service key (FAL_KEY) is configured. Backgrounds can still be uploaded by hand under Text and images.";
export const MIGRATION_NEEDED_TEXT =
  "Image generation needs database migration 0013 (design help). Apply it, then try again.";
