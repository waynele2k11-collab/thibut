# Plan: design help for custom orders (AI background concepts, background removal, one-image export)

Date: 3 Dec 2026. Status: plan, nothing built. Source: the founder's decisions by voice on
3 Dec 2026 ("Thi Bút order automation: decisions from 3 Dec call").

## Rules that do not change

1. The founder sees everything first. Nothing reaches the customer until he attaches a proof
   and sends the design, as today. No new email, no status change, no automatic step.
2. Text is never made by AI. Wording comes from the calligraphy fonts in the Studio and editor.
3. The customer's real photo goes in the final piece. AI never redraws a face.
4. Every AI step starts with a button the founder presses. Nothing runs when a request arrives.
5. The manual route stays exactly as it is: design by hand, upload, attach.

## What is already in the code

| Piece | State |
|---|---|
| fal.ai image generation | `src/lib/ai/visual-provider.ts` calls fal's Flux model for text-free backgrounds, with a 15 s time limit and a "no text" prompt rule. It was written for the old public Studio. `FAL_KEY` is an optional setting. |
| Private storage | Customer photos live in the private Blob store and are read only through admin routes. |
| Request in the tools | The Studio and the editor open with the request loaded and can add its photos (CO-16). |
| Editor export | Separate layer files and a preview, made in the browser. No single print file, no white-ink file. |
| Consent record | Each request stores the language and a fingerprint of the consent sentences the customer ticked. Changing a sentence makes a new version automatically. |

## Three parts, in this order

### Part 1: one image for the UV printer (no AI, no cost, no customer data leaves the browser)

Built first because the print-shop test needs it.

| Export | What it gives |
|---|---|
| One image | Back, middle and front flattened into one PNG at print resolution |
| Back and front | Two PNGs: the back layer for the back face; middle and front together for the front face |
| White-ink file | For each of the above, a matching file showing where white goes under the colour |
| Mirror | The existing mirror setting applies to all of them; the file name says "mirrored" |

- Made in the browser like today's exports; nothing is uploaded.
- White-ink choices in the editor: under everything that prints, or under chosen blocks only
  (for example the portrait and lettering, leaving a background see-through).
- The file format of the white layer (separate black-on-clear PNG, or another form) is set
  after the print shop says what its software wants. Until then it is a separate PNG.
- Separate layer export stays as it is.

### Part 2: "Remove background" on a customer photo

- A button on each customer photo on the request page and in the request panel of the tools.
- Result shown beside the original. The founder keeps it, discards it, or uploads his own cutout.
- A kept cutout is stored with the request as a private file of its own kind ("Cutout"),
  never replaces the customer's photo, and can be added to the stage like a photo.
- The person is not changed: the tool only makes the surroundings transparent.

### Part 3: "Generate concepts" for a background

- A button on a custom request (not Personalized: see open questions).
- Three text-free background concepts per press, shown only to the founder on the request page.
- "Use in Studio" opens the Studio with the chosen concept as the back image; he adds the
  calligraphy and the photo or cutout, then attaches the proof as today.
- "Discard" removes a concept. Unused concepts are deleted with the request's other files.
- The prompt is built from fields, not free text pasted in: occasion and category, the size
  and shape of the piece, a short mood line the founder can edit before pressing, and a
  colour palette (see decision D1). The customer's name, email and wording are never sent.
- Concept images carry no label to the customer because the customer never sees them alone;
  the proof he attaches is already labelled a concept preview.

## Decisions for the founder

| # | Question | Recommendation |
|---|---|---|
| D1 | How the customer's photo informs the background. The call decided the AI "sees" the photo. Sending a portrait to an image generator and asking for a background tends to make it redraw the person, which rule 3 forbids, and it sends a face to a second service for little gain. | Take the colours from the photo on our own server (no AI) and send only that palette with the brief. The background then suits the photo without the photo leaving our storage for this step. If you still want the generator to receive the photo, it is possible, with the consent change in D3. |
| D2 | Background removal: where it runs. | fal.ai's portrait background-removal model, called from our server, with the photo sent inside the request (no public link is created). Alternative: a tool that runs inside your browser so the photo goes nowhere; it needs a new library whose licence and quality I must check first. |
| D3 | Consent wording. Background removal sends the customer's photo to an outside AI service. Today's sentence says photos are used "to design and make this order only". | Add one clause in both languages: photos may be processed by an image tool that removes the background, and are not used to train AI. Counsel should agree the sentence. Part 2 is not switched on for a request made under the old wording. |
| D4 | Daily limits, to cap cost and mistakes. | 10 concept runs (30 images) and 30 background removals a day, editable in Custom Orders, Settings. |
| D5 | Personalized requests. Only custom orders were discussed. | Part 2 (remove background) on both; Part 3 (concepts) on custom only, since a Personalized design is fixed. |

## Provider and cost (to confirm before Part 2)

- fal.ai is already in the code and has both an image generator and background-removal models,
  so one account and one key cover Parts 2 and 3.
- Prices seen on fal's own pages on 3 Dec 2026: background removal about 1 to 2 cents an image
  for the commercial models; the open portrait model is billed by compute time. Image
  generation price to be read from fal's pricing page when the model is chosen.
- fal's documentation says request inputs, outputs and generated files are stored on its
  platform by default and that callers can control retention. Before Part 2 is switched on:
  read fal's current terms on retention and on training, set the shortest retention the API
  allows on every call, and record what was found in this plan. If the terms do not allow
  "no training on customer photos", choose another provider or the in-browser tool.
- No key in the code or the repo. `FAL_KEY` goes into `.env.local` and Vercel by the founder.
  Without it the buttons are not drawn.

## How it will be built

| Area | Approach |
|---|---|
| Calls | Server-side only, behind the admin session, same-origin check, daily limits, one run at a time per request. A time limit and a plain "could not be made, try again" message. |
| Storage | Results are copied at once into our private Blob store as request files of kinds "Concept" and "Cutout"; fal's temporary link is not kept. Read only through the existing admin file route. Deleted by the existing retention rules with the request. |
| Record | Each run writes an event on the request: who, when, which tool, the prompt fields (no photo, no customer text). |
| Text check | The prompt forbids text and marks; the founder is the check. A "Generate again" press counts against the daily limit. |
| Customer pages | Unchanged. Concepts and cutouts are never served by any customer route. |
| Database | One small migration for the two new file kinds and the two settings, if the kinds are an enum. Applied before the code is deployed. |
| Money, checkout, workflow | Unchanged. |

## Order of work

| Phase | What | Needs from the founder |
|---|---|---|
| AU-1 | One-image, back-and-front and white-ink export in the editor | What the print shop wants for the white layer (can follow) |
| AU-2 | Remove background | D2, D3, a fal account and key, counsel's view of the consent clause |
| AU-3 | Generate concepts | D1, D4, D5 |

Each phase: DEV builds, an independent reviewer checks, the founder tests by hand.

## Risks

- AI backgrounds can contain marks that look like writing, or cultural motifs used wrongly
  (a wrong flower for a memorial, for example). The founder's eye is the only check.
- Cutouts are weakest at hair and at light backgrounds; some photos will need a cutout by hand.
- A flattened single image loses the depth of separate layers; "Back and front" keeps some.
- Outside services change prices and terms; the daily limits bound the cost.

## Not in this plan

- AI-written text, AI-chosen verses, AI redrawing or "improving" a customer's photo.
- Anything automatic on arrival of a request, and anything the customer sees without approval.
- Sending files to a print shop automatically.
