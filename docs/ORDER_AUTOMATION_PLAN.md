# Plan: design help for custom orders (AI background concepts, background removal, one-image export)

Date: 3 Dec 2026. Status: AU-3 is built (see "As built: AU-3"), and Google's Nano Banana was added as its default image service (see "As built: AU-3b" at the end); AU-1 and AU-2 are not. Source: the founder's decisions by voice on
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

Branch `feat/design-help`. Built 3 Dec 2026, then changed after an independent review
(`docs/DESIGN_HELP_AU3_REVIEW.md`); this section describes the code after those fixes, and
the table "Fixes after review" at its end lists them. Nothing here has been tried against the
image service (no key and no network where it was built) or seen in a browser: it is checked
by the type check, the lint and tests only.

The plan placed "Generate concepts" on the request page and opened the result in the Studio.
The founder then asked for it in the keepsake editor (Prepare Films), so that is where it is.

### What was built

| Part | What | Where |
|---|---|---|
| Panel | "Background" panel in the editor: a mood line, a style list (six fixed styles), "Match the colours of the photo in this design", and "Generate background" (reads "Regenerate background" once a set is shown). Three thumbnails a run; earlier sets of the visit stay in a strip (the last three). | `src/components/admin/BackgroundGenerator.tsx` |
| Use / Discard | "Use as background" puts the image on the Back layer, edge to edge (the Fill the film trim), behind everything. It replaces an earlier generated background and never a block added by hand; "Undo last change" brings back what was there. "Discard" drops a thumbnail (and deletes the kept concept, if it was kept). | `reducer.ts` action `setBackground`; `scene.ts` `isGeneratedBackground`: the block carries a `generated` flag that only this action sets. The flag is kept through undo and in the project file, and is dropped when you attach a file of your own to the block. A file name decides nothing. |
| States | Generating (also read out by screen readers); not reached or refused (one sentence, not counted); counted but nothing usable (says it was counted and why: safety check, size, links, unexpected answer, time limit); limit reached (the limit, and that it starts again at midnight Central); not set up (no key: an explanation and no button); migration missing; request closed (an explanation and no button). | the panel; `config.ts`; `outcome.ts` |
| Server | One admin-only POST, `/api/admin/design-help/backgrounds`: admin session, same-site check, JSON only, body at most 4 KB, 4 presses a minute, one run at a time per admin (per server). One time limit for the whole run: see "Time limits". | `route.ts`, `generate.ts` |
| Prompt | Written on the server from the checked fields: the fixed sentence of the chosen style, the mood line, colour words (hex is turned into words such as "deep red"), "keep the centre calm", then the two rules: no text of any kind, and no people or faces. | `background-request.ts` |
| Storage | Opened from an open Custom request: each image is stored privately (folder `custom-request-concepts`), recorded in its own table, and a line is written on the request's history (`BACKGROUND_CONCEPTS_MADE`: model, style, mood line, colours, piece size, counts; no image). The request page lists them under Design tools with "Open in Prepare Films" and "Discard". Opened without a request, or from a Personalized request: nothing is stored, and the panel says so. Opened from a closed request (cancelled, declined, expired or delivered): nothing is made or kept, and the panel says why; concepts made earlier stay listed until that request's files are deleted. Kept concepts are stored as WebP by the site's upload service, so a kept copy is a second lossy copy of what the service made; file names end in what the file is. | `access.ts`, `runtime.server.ts`, request page |
| Limit | "Runs allowed per day" (default 10, 0 to 100, 0 switches it off) on Custom Orders, Settings, in its own small form. Counted for the whole site by calendar day in America/Chicago. A run is counted whenever the image service accepted the call (it has probably charged), whatever could be used from its answer; it is given back only when the call never reached the service or was refused with an error status. The panel shows runs left, and says when a counted run produced nothing. | `limits.ts`, `generate.ts`, settings page |
| Deleting | Concept files go with the request's other files: "Delete this request's files now" (closed requests), and "Delete expired files" by the same retention rule (30 days after closing without an order, 365 after delivery). Both are buttons you press; **nothing deletes concepts on a schedule**. The expired sweep selects what is due in its query and works through up to 500 files a press; the notice says when more remain. "Discard" marks the concept first and then deletes its file; a file that will not delete is written down and tried again by "Delete expired files". | `actions.ts`, `concept-retention.ts`, `runtime.server.ts` |
| Print check | The largest size is asked for first (1536 px on the long side, in the piece's shape), then the service's own preset if that is refused. Each thumbnail shows its pixel size, and says so when it is under 150 pixels per inch at this piece size. The block's own pixels-per-inch note appears once it is used. No AI enlarging. | `chooseImageSize`, `backgroundPpi` |

### Time limits

The route may run for 60 seconds. One clock starts with the press:

| By | What |
|---|---|
| 36 s | The image service's answer must be in. A second try (the service's preset size, after a refused size) is made only if at least 15 s of that are left. |
| 44 s | Keeping an image with the request may still start. |
| 52 s | A storage write still going is given up. The image still comes back to the editor, with a note that it was not kept. |

What this guarantees, and what it does not:

- A run that hits the limit is reported as such and is counted (the service may have charged).
- A stored file never stays without its row in the cases the code can see: if the row cannot be
  written the file is removed, and a write that lands after it was given up is removed when it
  lands. A file that cannot be removed is written down and tried again by "Delete expired files".
- Not covered: if the hosting platform ends the function during a storage write (it should not,
  with 8 seconds to spare), a stored file with no row can remain. Nothing lists the store to
  find such a file.

### Exactly what leaves the server for the image service on one run

One HTTPS POST to `https://fal.run/fal-ai/flux/schnell` with the key in a header and this body:
`prompt` (the sentence described above), `image_size` (a width and height, or a preset name),
`num_images: 3`, `output_format: "jpeg"`, `enable_safety_checker: true`, `sync_mode: true`.

Not sent: any picture or link, the customer's name, email, wording, names, dates or notes, the
request id or number. `sync_mode` asks the service to answer with the images themselves and, by
fal's documentation, not to keep the output in its request history; the server never fetches,
stores or passes on an address of the service. If the service answers with links instead of
the images themselves, the links are not fetched: the run is counted and the panel says "the
provider returned links, not the images themselves; that is not supported".

The mood line is typed by the founder. The server keeps letters, short numbers and plain
punctuation; removes email-shaped words and runs of four or more digits (a year, a phone or
an order number); cuts it at 120 characters; and refuses a web address or a file. Under the
field the panel says "Do not type customer names or details here." The server cannot tell
whose words they are. The cleaned line is also written in the request's history, which
retention does not delete.

"Match the colours" is off until ticked. It reads a small copy (48 by 48 px) of a picture
already in the design, in the browser tab, and sends up to six colours, which the server turns
into colour names such as "warm gold, deep red". The picture is not uploaded. The panel shows
the names that will be sent before the press. **Awaiting the founder's confirmation:** the
names are derived from the customer's photo; whether that is within his "no customer photo"
rule is his call (review question 4).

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

Cost: no price is stated here as checked. Read the price per megapixel for this model on
fal's pricing page, then: megapixels per image × that rate × 3 images a run. The largest image
asked for is 1536 × 1536 px (2.36 megapixels) for a square piece and 1024 × 1536 px (1.57)
for a 4 × 6. As an example of the arithmetic only: at a rate of $0.003 per megapixel, a square
set of three would be about 2 cents and ten runs about 21 cents. A refused first size that is
tried again with the preset may be charged as two calls; that is not known (hand test A2).
The daily limit bounds the number of counted runs.

### Not built, and why

| Item | Why |
|---|---|
| A "Generate concepts" button on the request page itself | The founder asked for it in the editor. The request page lists what was made and links to the editor. |
| Opening a concept in the Studio (Design) | The same reason. A concept can be used in Prepare Films. There is no download button for a single concept. |
| Sending the customer's photo to the generator | D1 default, and the consent wording (D3) is not agreed. |
| Background removal (AU-2) and the one-image export (AU-1) | Not part of this work. |
| A check that an image really has no text | The prompt forbids it; the founder's eye is the check, as the plan says. |
| A lock across servers for "one run at a time" | One run at a time is held per server; across servers the 4-a-minute limit and the daily limit bound it. Two presses that arrive together when one run is left can both be refused (the limit is never passed); press again. |
| Storing kept concepts without a second lossy copy | The upload service re-writes every stored image as WebP. Changing that for concepts is a separate decision. |
| Deleting concepts on a schedule | Retention for every custom-order file is a button today; concepts follow it. |

### Hand tests

First, with a real key, three things nobody has observed yet (review questions 1 to 3). Watch
the server log and fal's dashboard while pressing once:

- **A1.** Does the run return three images? If the panel says "the provider returned links",
  fal is not honouring `sync_mode` for this model and the feature cannot work as built.
- **A2.** Is the largest size accepted? The log line "first size refused, 4xx" means every run
  makes two calls. Check on fal's dashboard whether the refused call was charged.
- **A3.** In fal's request history, is the output of the run absent (as `sync_mode` promises)?
  And is a run whose images were all flagged charged?

Then:

1. Without `FAL_KEY`: open Prepare Films. The Background panel explains that image generation
   is not set up and shows no button.
2. With the key, before migration 0013: the panel says the migration is needed.
3. After the migration: type a mood, choose a style, press "Generate background". Three
   thumbnails appear with their pixel sizes; "9 of 10 runs left today".
4. Look at each image for anything that reads as writing, a seal or a person. Discard those
   (the Discard button under the thumbnail in the panel).
5. Press "Use as background": it fills the film on the Back layer, behind the text and photo.
   Press it on another thumbnail: the first is replaced. "Undo last change" brings it back.
6. Add your own background by hand, then use a generated one: yours stays, whatever its name.
   Save the project, open it again, use another generated one: it replaces the generated one.
7. Add a photo, tick "Match the colours": the panel lists the colour names it will send.
   Generate. In the browser's network tab the request body holds colours and no picture.
8. Type a Vietnamese mood line ("sen vàng dịu, ấm áp"): the request body shows it kept. Add
   a phone number: it is gone from the body. Add an email address: the panel refuses the
   line (a web address is not allowed), or the address is gone from the body.
9. Open Prepare Films from a Custom request and generate: the request page lists the three
   concepts under Design tools; the customer's private page shows nothing new. Discard one on
   the request page; after reloading the editor it is gone from its list too.
10. Open it from a Personalized request, and with no request: the panel says nothing is kept.
11. Cancel a request, open Prepare Films from it: the panel says the request is closed and
    shows no button.
12. Put a wrong key in `.env.local` and press: "could not be reached, or refused... not
    counted", and the runs left do not move. The log says "refused, 4xx".
13. A slow run with a Custom request: if the panel says images were not kept because the
    time ran out, they are still usable in the tab and the run is counted once.
14. Sign out in another tab, then press Generate: the panel says you may be signed out.
15. Two tabs, press in both at once: one runs; the other says a set is still being made, or
    that it was too quick.
16. Set the limit to 1 in Custom Orders, Settings; the second press says the limit is used.
    Set it to 0: the button is disabled and the panel says it is switched off.
17. Close a request that has concepts and press "Delete this request's files now": the count
    includes the concepts and they are gone from its page.
18. "Delete expired files" on Custom Orders: concepts of requests past their retention date
    are counted in the notice. (To try it, a request closed more than 30 days ago is needed.)

### Fixes after review (`docs/DESIGN_HELP_AU3_REVIEW.md`)

| Finding | What changed |
|---|---|
| AU3-M1 | A run is counted whenever the service accepted the call; only "never reached" or a refusal gives it back. A counted run with nothing usable says so and why. |
| AU3-M2 | The expired sweep selects by status and date in the query and pages (100 a page, 5 pages a press), stepping past files that will not delete. |
| AU3-M3 | One time limit for the run (36 s service, 44 s to start keeping, 52 s to finish), inside the route's 60 s. At most one retry, only with time left. A late or failed write leaves no file without a row in the cases the code can see; the remaining case is stated under "Time limits". |
| AU3-L1 | The cost note states no checked price; it gives the formula and an example marked as one. |
| AU3-L2 | The download claim is removed. |
| AU3-L3 | Noted under "Not built": two presses together can both be refused. |
| AU3-L4 | A generated background is known by a flag on the block, kept through undo and project files, never by its file name. |
| AU3-L5 | File names end in the stored format (WebP for kept concepts). The second lossy copy is noted, not changed. |
| AU3-L6 | Nothing is made or kept for a closed request; the panel says why. |
| AU3-L7 | Discard marks the row first, then deletes the file; a failed deletion is retried by the retention button. |
| AU3-L8 | Images left out (safety check, size, links, unreadable) and images not kept are each said in one sentence; an empty palette is said. |
| AU3-L9 | The log line carries the status class ("4xx", "5xx"), never a body; unread answers are released. |
| AU3-L10 | A status line read out by screen readers, a busy state, distinct names on every Use and Discard button, and the error shown in every state of the panel. |
| AU3-L11 | The panel's imports are pinned; the customer-side scan covers every public page and API folder; no query may pull concepts in through the request. |
| AU3-L12 | The schema comment is back on `DesignRequestLocale`. |
| AU3-L13 | Hand tests extended (above). |
| Q4 | Colour matching stays, off by default, with the exact words shown; awaiting the founder's confirmation. |
| Q5 | Email-shaped words and runs of four or more digits are removed from the mood line; the field says what not to type. |
| Q6 | Answered by AU3-L6. |
| Q7 | Checked without printing the value: the `FAL_KEY` line in `.env.example` is treated as "no key". |
| Q8 | Stated above: concept retention runs with the existing button and is not automatic. |
| Q1 to Q3 | Still open; they are hand tests A1 to A3. |

## As built: AU-3b (Google Nano Banana provider)

Branch `feat/design-help`, 4 Dec 2026. The founder asked for Google's "Nano Banana" as the
default image service of "Generate background", with fal as the fallback. Everything in
"As built: AU-3" and its "Fixes after review" still holds for both services; this section
says what changed. **Nothing here has been tried against Google or fal** (no network where it
was built, and the keys were not looked at) **or seen in a browser.** It is checked by the
type check, the lint and tests only. The first real press is hand test B1.

### What was built

| Part | What |
|---|---|
| Two services, one at a time | `src/lib/design-help/providers.ts`. "Automatic" uses Google when `GEMINI_API_KEY` is a real key, else fal when `FAL_KEY` is, else "not set up". A service chosen by name is never swapped for the other: without its key the panel says "not set up for ..." and shows no button. |
| The admin sees which | The panel names the service, model and size before the press, and "Made by ..." after it. Custom Orders, Settings shows which keys are set (never a key), what is in use, and the two choices. |
| No fallback by itself | A run that fails on one service is never sent to the other in the same press (it would hide the failure and could charge twice). After a failure the panel offers "Try with fal Flux" (or the reverse) as the admin's next press: a run of its own. The choice travels as a seventh field of the request, `provider`, which is `"google"`, `"fal"` or absent. |
| Settings | "Image provider": Automatic / Google Nano Banana / fal Flux. "Image size (Google only)": 1K / 2K / 4K, default 2K. Saved by `saveImageServiceAction`, behind the admin check. |
| Google's call | Model `gemini-nano-banana-2.1`, written once (`GOOGLE_IMAGE_MODEL`). One image per call, so a run is three calls, side by side (at most three at a time), all inside the run's one time limit: the 36 seconds of AU3-M3. What finishes is used; the rest is reported in one sentence each. No retry. |
| Shape | The accepted shape nearest the piece's (`nearestGoogleAspect`: 4 x 6 in gives 2:3, 6 x 8 gives 3:4, 8 x 10 gives 4:5), then the existing fill-the-film trim. |
| Thinking | `thinking_level: "minimal"`, to keep the billed thinking as small as the service allows. |
| Counting | The run is counted when at least one call was accepted, or was cut off by our time limit after it was sent (either may be charged). It is given back only when every call was refused or never got there. |
| What a run used | Each counted run writes the service, model, size, calls accepted, calls timed out and images made (`DesignHelpRunDetail`). A Custom request's history line carries the same. |
| Refusals in plain words | A refused call shows the status class, Google's error code and its sentence ("4xx, INVALID_ARGUMENT: ..."), cleaned of anything shaped like a key or an address, never the whole answer. An accepted call with no image says so, with the status Google reported. |
| Prompt for Google | The same server-written prompt as for fal, plus one rule: "No lettering of any script (...), no calligraphy, no seals or stamps with characters, no borders, banners, scrolls or plaques with writing." fal's prompt is unchanged. |
| Large images in the answer | Images that are not kept with a request travel in one answer of about 3 MB. A 2K or 4K image is larger than its share, so it is re-written as a smaller JPEG file first, and as a smaller picture only if that is not enough; the panel says how many were compressed and shows the real pixel size. Kept concepts (Custom requests) are stored whole, as before. |

### Which Google call the code uses, and how that was established

The installed SDK is `@google/genai` 2.17.1. Its type file on disk
(`node_modules/@google/genai/dist/genai.d.ts`) declares:

- `get interactions(): GeminiNextGenInteractions` on the client, with
  `create(params: CreateModelInteractionParamsNonStreaming, options?: GoogleGenAIRequestOptions): Promise<GoogleGenAIInteraction>`;
- `CreateModelInteraction` with `model`, `input`, `store`, `response_format`, `generation_config`;
- `ImageResponseFormat_2 = { aspect_ratio?, delivery?, image_size?, mime_type?, type: "image" }`,
  with `image_size` of `"512" | "1K" | "2K" | "4K"`, `mime_type` of `"image/jpeg"`,
  `delivery` of `"inline" | "uri"`, and the aspect ratios used here;
- `thinking_level?: "minimal" | "low" | "medium" | "high"` in the generation config;
- `output_image?: ImageContent` on the answer, where `ImageContent` has `data`, `uri`, `mime_type`.

So the code calls `ai.interactions.create(params, { timeout, maxRetries: 0, fetchOptions })`
through the SDK (in `src/lib/design-help/runtime.server.ts`), and the type check passes
against those declarations. The SDK's source shows it posts to `/{api_version}/interactions`
with the key in the `x-goog-api-key` header, and that by default it retries; retries are
switched off here.

**Verified:** the request and answer shapes against the installed SDK's types.
**UNVERIFIED** (no call could be made):

1. That the service accepts the model code `gemini-nano-banana-2.1`. It is the code on
   Google's model page on 4 Dec 2026; the installed SDK's own list of model names predates
   it (it accepts any string).
2. That the service accepts every field sent, in particular `store: false`,
   `delivery: "inline"` and `thinking_level: "minimal"` for this model. If one is refused, the
   panel shows Google's sentence naming it (hand test B1), and the fix is one line in
   `googleInteractionParams`.
3. That the image comes back inside the answer as JPEG or PNG. A link is never fetched: it is
   counted and reported as "not supported". WebP would be reported as unreadable.
4. How long a 2K image takes. Three calls run together inside 36 seconds; a slow one is
   reported as not finished and the run is still counted.
5. What a refused prompt looks like (an error, or an answer with no image). Both are handled
   in words; neither has been seen.
6. That `maxRetries: 0` and the abort signal behave as the SDK's source suggests.

### Exactly what leaves the server for Google on one run

Three calls, each a POST to the SDK's interactions address (`/{api_version}/interactions` on
`generativelanguage.googleapis.com`, with the SDK's default API version) with the key in the
`x-goog-api-key` header and this body, and nothing else:

```
{
  "model": "gemini-nano-banana-2.1",
  "input": "<the prompt this server wrote>",
  "store": false,
  "response_format": { "type": "image", "mime_type": "image/jpeg", "aspect_ratio": "2:3", "image_size": "2K", "delivery": "inline" },
  "generation_config": { "thinking_level": "minimal" }
}
```

The prompt is the fixed style sentence, the admin's cleaned mood line, colour words (only if
he ticked the box), "keep the centre calm", and the three rules (no text, no lettering, no
people). No picture, file, link, reference image, tool, earlier conversation, request id,
token or customer field. `store: false` asks Google not to keep the request for later
retrieval. A test holds the body to exactly these keys. For fal nothing changed.

### Cost

Listed on Google's pricing page on 4 Dec 2026, to be checked there: about $0.0336 for a 1K
image, $0.0504 for 2K, $0.113 for 4K, paid tier only, with thinking billed on top (kept to
"minimal" here). One run = three calls, so about **$0.15 at 2K** (3 x $0.0504), $0.10 at 1K,
$0.34 at 4K, plus thinking. Ten runs a day at 2K is about $1.50. A call cut off by the time
limit may still be charged. The settings page prints the same sum for the chosen size.
fal's price is still to be read from fal's pricing page (see AU-3).

### SynthID

Google says every image its model generates carries an invisible SynthID watermark. A
background used in a piece therefore carries it. It is not visible and is not removed here.

### Database: migration 0014_design_help_provider

Two new tables, `DesignHelpImageSettings` (one row: provider, image size) and
`DesignHelpRunDetail` (what each counted run used). No existing table is altered; 0013 was
not edited, because it may already be applied. **A database without 0014 is safe:**
generation works as Automatic at 2K, the provider form says it could not be saved and why,
and runs are counted without their detail. Nothing here is read or written inside another
write's transaction. Apply it before or after deploying; before is tidier.

### What the founder must do

1. **Replace the Gemini key.** The one in the 4 Dec screenshot was shown in full in a chat.
   In Google AI Studio delete it, create a new one, and put the new value on the
   `GEMINI_API_KEY=` line of `.env` (or `.env.local`) yourself.
2. Turn on billing for that Google project: the image model has no free tier.
3. Read Google's terms for the paid Gemini API on how long requests are kept and on training.
   Only a text prompt is sent by this feature.
4. In `.env`, delete the empty `FAL_KEY=` line (there are two; keep the one with a value).
5. For the preview site, add `GEMINI_API_KEY` (and `FAL_KEY` if you want the fallback) in
   Vercel, Environment Variables, Preview, yourself.
6. Apply the migrations and restart:
   `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy`,
   `npx prisma generate`, `rm -rf .next`, `npm run dev`.

### Hand tests (the first real run comes first)

B1. Open Prepare Films with a 4 x 6 in piece. The Background panel says "Image service:
    Google Nano Banana, model gemini-nano-banana-2.1, size 2K". Press Generate background.
    Does an image arrive? If the panel shows "Google Nano Banana refused the call (4xx, ...)",
    copy that sentence (it holds no key) and send it: it names what to fix.
B2. Under each thumbnail, read the pixel size. At 2K a 2:3 image should be about
    1365 x 2048 px, roughly 340 pixels per inch on a 4 x 6.
B3. Time the press with a watch. If the panel says images "were not finished at the time
    limit", note how many came back.
B4. In Google's console (AI Studio, usage or billing), see what the run was billed: three
    image outputs, and how much thinking.
B5. Look closely at each image for anything like writing, a seal with characters, or a figure.
B6. Without a request, the panel should say images "were compressed to travel in the answer";
    check that the picture still looks clean when used as the background.
B7. From a Custom request: three concepts are kept; the request page lists them; its history
    line names Google, 2K and the calls accepted.
B8. Custom Orders, Settings: choose fal Flux, save, reopen the editor: the panel names fal.
    Choose Google, set size 1K, save: the panel says 1K and the thumbnails are about 1024 px.
B9. Make Google fail on purpose (choose Google, put a wrong value in `GEMINI_API_KEY`,
    restart): the press says Google refused, the runs left do not move, and "Try with fal
    Flux" appears. Press it: fal makes the set, as a run of its own.
B10. Remove `GEMINI_API_KEY` with "Image provider" set to Google: the panel says image
     generation is not set up for Google Nano Banana and shows no button. Set it to
     Automatic: fal is used and named.
B11. On a database without 0014, saving the provider says the migration may not be applied;
     generation still works as Automatic at 2K.

