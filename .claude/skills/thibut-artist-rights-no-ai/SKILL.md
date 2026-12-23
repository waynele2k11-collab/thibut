---
name: thibut-artist-rights-no-ai
description: Rules for artist profiles, applications, studio, works, proofs, agreements, translation and any AI call in Thi Bút. Use before touching src/lib/artists, artist pages, the studio, or any code that calls Google, OpenAI or fal.
---

# Artist rights and the no-AI rule

## What Thi Bút promises artists (docs/PHASE2_PLAN.md, sections 1, 12–15)

- Hand-made work only (drawing by hand on a tablet counts; AI-generated work never does).
- Non-exclusive: the artist keeps the original and the copyright and can leave at any time.
- **The artwork itself is never sent to an AI service**: image files, proof pictures,
  application samples, proposed profile pictures.
- Only **text** (a design's title and description, an artist's bio; never the name) may be sent
  to "Translate to Vietnamese", by one admin button press, as a draft the founder reads before
  saving. Nothing is translated automatically.

## Enforced by

- `artistWorkAiRefusal` and `ARTIST_WORK_AI_REFUSAL` in `src/lib/artists/artist.ts`.
- `tests/artist-work-no-ai.test.ts` lists every file that holds an AI client and every place
  that puts a picture into an AI request. **When it fails, you added an AI path: make it refuse
  an artist's work on the server first, then update the lists.** Never just update the lists.

## Publishing rules

- An artist is shown only with their recorded hand-made confirmation
  (`HAND_MADE_AGREEMENT_VERSION`). Unticking it hides the artist and every design of theirs on
  sale, in one transaction; a withdrawal recorded in `ArtistConfirmationWithdrawal` is not undone
  by the artist accepting the agreement again.
- An artist's design is published only with the confirmation, at least one style, and a private
  proof picture (`DesignProvenance`). Only artwork uploaded through Catalog, Buy Now can be given
  to an artist; a Studio sample or seeded design cannot (it may be AI-made).
- Artist edits (profile now, works later) wait for the founder's approval. Approvals act only on
  the exact revision the founder saw (`revision` checked inside the write).

## Wording that was agreed to

- Consent and agreement text is stored exactly as shown, with a version made of a date and a
  hash of the sentences (`src/lib/artists/applicationConsent.ts`,
  `src/lib/artists/studioAgreement.ts`). Changing a sentence fails a test until a new version is
  recorded. Never reuse a version.
- The agreement names no commission, date or payment method; those are confirmed in writing by
  the founder before any work is sold.

## Private files

Proofs, originals, samples and proposed pictures live in private storage with server-made names
and are served only through admin (or the owning artist's studio) routes. An artist's public
picture is one file in its own folder (`src/lib/artists/artistPicture.ts`), never a catalog image.
Public pages read only the public shape of an artist; tax and payout notes never leave admin.
