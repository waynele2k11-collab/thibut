# Plan: design help for custom orders (AI background concepts, background removal, one-image export)

Date: 3 Dec 2026. Status: AU-3 is built (see "As built: AU-3" at the end); AU-1 and AU-2 are not. Source: the founder's decisions by voice on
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

**Defaults taken for AU-3, not the founder's stated choices.** On 3 Dec 2026 the founder
asked for the generator to be put in the keepsake editor ("add button to regenerate
background") without answering this table. AU-3 was built with the recommendations for D1
(colours only; the photo is not sent), D4 (10 runs a day, editable) and D5 (concepts kept for
Custom requests only). Each can be changed. D2 and D3 are untouched: nothing that sends a
customer's photo anywhere has been built.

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

## As built: AU-3 (background generator in the editor)

Branch `feat/design-help`. Built 3 Dec 2026. Nothing here has been tried against the image
service (no key and no network where it was built) or seen in a browser: it is checked by the
type check, the lint and tests only.

The plan placed "Generate concepts" on the request page and opened the result in the Studio.
The founder then asked for it in the keepsake editor (Prepare Films), so that is where it is.

### What was built

| Part | What | Where |
|---|---|---|
| Panel | "Background" panel in the editor: a mood line, a style list (six fixed styles), "Match the colours of the photo in this design", and "Generate background" (reads "Regenerate background" once a set is shown). Three thumbnails a run; earlier sets of the visit stay in a strip (the last three). | `src/components/admin/BackgroundGenerator.tsx` |
| Use / Discard | "Use as background" puts the image on the Back layer, edge to edge (the Fill the film trim), behind everything. It replaces an earlier generated background and never a block added by hand; "Undo last change" brings back what was there. "Discard" drops a thumbnail (and deletes the kept concept, if it was kept). | `reducer.ts` action `setBackground`; `scene.ts` `isGeneratedBackground` (a Back-layer image whose file name starts `ai-background-`) |
| States | Generating; failed (one sentence, nothing counted); limit reached (the limit, and that it starts again at midnight Central); not set up (no key: an explanation and no button); migration missing (an explanation and no button). | the panel; `config.ts` |
| Server | One admin-only POST, `/api/admin/design-help/backgrounds`: admin session, same-site check, JSON only, body at most 4 KB, 4 presses a minute, one run at a time per admin, 45 s for the service, 60 s for the route. | `route.ts`, `generate.ts` |
| Prompt | Written on the server from the checked fields: the fixed sentence of the chosen style, the mood line, colour words (hex is turned into words such as "deep red"), "keep the centre calm", then the two rules: no text of any kind, and no people or faces. | `background-request.ts` |
| Storage | Opened from a Custom request: each image is stored privately (folder `custom-request-concepts`), recorded in its own table, and a line is written on the request's history (`BACKGROUND_CONCEPTS_MADE`: model, style, mood line, colours, piece size, counts; no image). The request page lists them under Design tools with "Open in Prepare Films" and "Discard". Opened without a request, or from a Personalized request: nothing is stored, and the panel says so. | `access.ts`, `runtime.server.ts`, request page |
| Limit | "Runs allowed per day" (default 10, 0 to 100, 0 switches it off) on Custom Orders, Settings, in its own small form. Counted for the whole site by calendar day in America/Chicago. A run that fails is not counted. The panel shows runs left. | `limits.ts`, settings page |
| Deleting | Concept files go with the request's other files: "Delete this request's files now" (closed requests), and "Delete expired files" by the same retention rule (30 days after closing without an order, 365 after delivery). | `actions.ts`, `runtime.server.ts` |
| Print check | The largest size is asked for first (1536 px on the long side, in the piece's shape), then the service's own preset if that is refused. Each thumbnail shows its pixel size, and says so when it is under 150 pixels per inch at this piece size. The block's own pixels-per-inch note appears once it is used. No AI enlarging. | `chooseImageSize`, `backgroundPpi` |

### Exactly what leaves the server for the image service on one run

One HTTPS POST to `https://fal.run/fal-ai/flux/schnell` with the key in a header and this body:
`prompt` (the sentence described above), `image_size` (a width and height, or a preset name),
`num_images: 3`, `output_format: "jpeg"`, `enable_safety_checker: true`, `sync_mode: true`.

Not sent: any picture or link, the customer's name, email, wording, names, dates or notes, the
request id or number. `sync_mode` asks the service to answer with the images themselves and, by
fal's documentation, not to keep the output in its request history; the server never fetches,
stores or passes on an address of the service.

The mood line is typed by the founder and is sent as typed (letters, digits and plain
punctuation only; an address or a file is refused). The panel asks him not to paste a
customer's wording there; the server cannot tell whose words they are.

"Match the colours" reads a small copy (48 by 48 px) of a picture already in the design, in
the browser tab, and sends up to six colours. The picture is not uploaded.

### Defaults taken (not the founder's stated choices)

| Decision | Taken | To change it |
|---|---|---|
| D1 | Colours only; the photo is never sent to the generator | A code change, and the consent sentence (D3) first |
| D4 | 10 runs a day (30 images) | Custom Orders, Settings |
| D5 | Concepts kept for Custom requests only | `keepsConcepts` in `generate.ts` |

### Database: migration 0013_design_help

Three new tables (`DesignHelpSettings`, `DesignHelpRun`, `DesignRequestConcept`); no existing
table is altered. Apply it before this code is deployed: `migrate deploy`, then
`prisma generate`, then restart.

A database without it is safe: every page works, the editor's panel shows "needs database
migration 0013" in place of the button, and the settings form says the limit could not be
saved. Generation is refused, because a run could not be counted against the limit.

Concepts have a table of their own, not a new kind of `DesignRequestFile`. The plan said "file
kinds"; this was changed on purpose. The customer's order page, the photo swap and the tools
read `DesignRequestFile` rows as the customer's photos and references (anything that is not a
reference is treated as a photo), so a concept stored there would have been shown as one. No
customer page, route or store reads the new table; a test holds that. Concepts are read
through their own admin-only route, `/api/admin/custom-orders/<id>/concepts/<conceptId>`,
not the existing file route, for the same reason.

### What the founder must do before it works

1. Create an account at fal.ai.
2. Read fal's current terms on how long request data is kept and on training. No customer
   photo is sent by this feature, but the mood line and the generated images are.
3. Create a key and put it in `.env.local` and in Vercel (Preview and Production) as
   `FAL_KEY`, yourself. Do not paste it into a chat. The placeholder in `.env.example` is
   treated as "no key".
4. Apply migration 0013 (above) and restart.

Cost: fal's page for this model listed $0.003 per megapixel on 3 Dec 2026, which is about
half a cent per image at the largest size asked for. Confirm on fal's pricing page; it is
not a figure this code enforces. The daily limit bounds it.

### Not built, and why

| Item | Why |
|---|---|
| A "Generate concepts" button on the request page itself | The founder asked for it in the editor. The request page lists what was made and links to the editor. |
| Opening a concept in the Studio (Design) | The same reason. A concept can be downloaded from the editor's preview, or used in Prepare Films. |
| Sending the customer's photo to the generator | D1 default, and the consent wording (D3) is not agreed. |
| Background removal (AU-2) and the one-image export (AU-1) | Not part of this work. |
| A check that an image really has no text | The prompt forbids it; the founder's eye is the check, as the plan says. |
| A lock across servers for "one run at a time" | One run at a time is held per server; across servers the 4-a-minute limit and the daily limit bound it. |

### Hand tests

1. Without `FAL_KEY`: open Prepare Films. The Background panel explains that image generation
   is not set up and shows no button.
2. With the key, before migration 0013: the panel says the migration is needed.
3. After the migration: type a mood, choose a style, press "Generate background". Three
   thumbnails appear with their pixel sizes; "9 of 10 runs left today".
4. Look at each image for anything that reads as writing, a seal or a person. Discard those.
5. Press "Use as background": it fills the film on the Back layer, behind the text and photo.
   Press it on another thumbnail: the first is replaced. "Undo last change" brings it back.
6. Add your own background by hand, then use a generated one: yours stays.
7. Add a photo, tick "Match the colours", generate again: the set follows the photo's colours.
   In the browser's network tab the request body holds colours and no picture.
8. Open Prepare Films from a Custom request and generate: the request page lists the three
   concepts under Design tools; the customer's private page shows nothing new. Discard one
   there; it is gone from the editor's list too.
9. Open it from a Personalized request, and with no request: the panel says nothing is kept.
10. Set the limit to 1 in Custom Orders, Settings; the second press says the limit is used.
    Set it to 0: the button is disabled and the panel says it is switched off.
11. Close a request that has concepts and press "Delete this request's files now": the count
    includes the concepts and they are gone from its page.
