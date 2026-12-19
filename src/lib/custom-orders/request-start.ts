/**
 * Where the custom request form starts when it was opened from a design's page
 * (/custom/request?design=<slug>). Pure: no database, no framework.
 *
 * The form's first two fields are "What is it for?" (a collection) and "Occasion". Left
 * alone they start on the first collection and its first occasion, which is wrong for most
 * designs (a salon counter sign would start as "Personal, Wedding"). Opened from a design,
 * they start on that design's own collection and category instead. It is only a start: the
 * customer can change both, and the server checks what is sent exactly as before.
 */
export interface StartDivision {
  slug: string;
  /** The address segments of its visible occasions, as the form offers them. */
  occasions: readonly string[];
}

export interface StartingChoice {
  /** A collection the form offers, or null for the form's usual start. */
  division: string | null;
  /** An occasion of that collection that the form offers, or null for its first one. */
  occasion: string | null;
}

export function startingChoice(
  divisions: readonly StartDivision[],
  designDivision: string | null | undefined,
  designOccasion: string | null | undefined
): StartingChoice {
  const division = designDivision ? divisions.find((option) => option.slug === designDivision) : undefined;
  if (!division) return { division: null, occasion: null };
  const occasion = designOccasion && division.occasions.includes(designOccasion) ? designOccasion : null;
  return { division: division.slug, occasion };
}
