# Plan: design help for custom orders (AI background concepts, background removal, one-image export)

Date: 3 Dec 2026. Status: AU-3 is built (see "As built: AU-3"), and Google's Nano Banana was added as its default image service (see "As built: AU-3b" at the end, with its "Fixes after review (AU-3b)"); AU-1 and AU-2 are not. Source: the founder's decisions by voice on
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
was built, and no key's value was read) **or seen in a browser.** It is checked by the
type check, the lint and tests only. The first real press is hand test B1.

An independent review (`docs/DESIGN_HELP_AU3B_REVIEW.md`) found three Medium and eleven Low
points. They are fixed in a second commit; "Fixes after review (AU-3b)" below lists each.
The text of this section is as the code is after those fixes.

### What was built

| Part | What |
|---|---|
| Two services, one at a time | `src/lib/design-help/providers.ts`. "Automatic" uses Google when `GEMINI_API_KEY` is a real key, else fal when `FAL_KEY` is, else "not set up". A service chosen by name is never swapped for the other: without its key the panel says "not set up for ..." and shows no button. |
| The admin sees which | The panel names the service, model and size before the press, and "Made by ..." after it. Custom Orders, Settings shows which keys are set (never a key), what is in use, and the two choices. |
| No fallback by itself | A run that fails on one service is never sent to the other in the same press (it would hide the failure and could charge twice). After a failure the panel offers "Try with fal Flux" (or the reverse) as the admin's next press: a run of its own. The choice travels as a seventh field of the request, `provider`, which is `"google"`, `"fal"` or absent. |
| Settings | "Image provider": Automatic / Google Nano Banana / fal Flux. "Image size (Google only)": 1K / 2K, default 2K (4K is switched off, see "4K" below). Saved by `saveImageServiceAction`, behind the admin check. The saved provider is a default, and the page says so: "used unless you press 'Try with ...' after a failed run". To switch a service off for certain, remove its key. |
| Google's call | Model `gemini-nano-banana-2.1`, written once (`GOOGLE_IMAGE_MODEL`). One image per call, so a run is three calls, side by side (at most three at a time), all inside the run's one time limit: the 36 seconds of AU3-M3. What finishes is used; the rest is reported in one sentence each. No retry. |
| Shape | The accepted shape nearest the piece's (`nearestGoogleAspect`: 4 x 6 in gives 2:3, 6 x 8 gives 3:4, 8 x 10 gives 4:5), then the existing fill-the-film trim. |
| Thinking | `thinking_level: "minimal"`, to keep the billed thinking as small as the service allows. |
| Counting | The run is counted when at least one call was accepted, was cut off by our time limit after it was sent, or failed in a way that may have followed sending (a dropped connection, an answer that could not be read). Any of these may be charged. It is given back only when every call was refused with a status of 400 or more, or could not have been sent (no address, no connection, no trusted certificate). |
| What a run used | Each counted run writes the service, model, size, calls accepted, calls timed out and images made (`DesignHelpRunDetail`). A Custom request's history line carries the same. |
| Refusals in plain words | A refused call shows the status class, Google's error code and its sentence ("4xx, INVALID_ARGUMENT: ..."), cleaned of anything shaped like a key or an address, never the whole answer. An accepted call with no image says so, with the status Google reported. |
| Prompt | One wording for both services: "An abstract or natural decorative background: (style).", the mood line, the colour words, "The middle of the image is calm, plain and empty." and one short negative line: "No writing of any kind, no symbols, no people or figures, no logos, no frames." Nothing in it names a portrait, lettering to come, scripts, seals, scrolls or banners. |
| Where the images go | No picture travels in the run's answer. Every image is written once to private storage and the answer lists ids, pixel sizes and byte sizes; the browser reads each image by its own GET from an admin-only address. For a Custom request they are its concepts, as in AU-3. Otherwise they are temporary images (see "Temporary images" below). |
| What is stored | The picture the service made, at its full pixel size. The service's own bytes are stored untouched when they are a JPEG or PNG of at most 4,000,000 bytes. A larger one gets ONE JPEG encode at quality 88 at the same pixel size, inside the run's time limit. If that is still over 4,000,000 bytes the image is not stored and the panel says "too large to show ... choose a smaller image size". Nothing is tried a second time and no picture is made smaller. (The cap is there because each image is read back whole through a route, and the host answers at most about 4.5 MB.) |
| Trim note | When the piece's shape would keep less than 80% of each image after "Fill the film", the panel says how much will be trimmed, before the press. |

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

So the code calls `ai.interactions.create(params, { maxRetries: 0, fetchOptions: { signal, cache: "no-store", redirect: "error" } })`
through the SDK (`src/lib/design-help/google-client.ts`, wired in
`src/lib/design-help/runtime.server.ts`), and the type check passes against those
declarations. The SDK's source shows it posts to `/{api_version}/interactions` with the key
in the `x-goog-api-key` header, and that by default it retries; retries are switched off
here. No `timeout` option is passed: the SDK's source skips its own timeout when a signal is
given, so the abort signal is the one time limit inside the SDK, and this site's own clock is
a second one outside it. Aborting stops our wait; it does not tell Google to stop.

The client is built with `vertexai: false`, the API version `v1beta` and the address
`https://generativelanguage.googleapis.com` written out, because the SDK's constructor would
otherwise take them from environment variables (`GOOGLE_GENAI_USE_VERTEXAI`,
`GOOGLE_GEMINI_BASE_URL`, `GOOGLE_GENAI_API_VERSION`). With `GOOGLE_GENAI_DEBUG` set, the SDK
prints every request's headers to the console, the key included. This site therefore refuses
to call Google while that variable is set, and says so by name.

**Verified from the installed SDK's types and source** (read on disk; no call was made): the
request and answer shapes; that `maxRetries: 0` switches the retry off; that a signal passed
in `fetchOptions` replaces the SDK's own timeout; that explicit client options win over the
environment variables above; and that `GOOGLE_GENAI_DEBUG` switches on console printing.

**UNVERIFIED** (no call could be made):

1. That the service accepts the model code `gemini-nano-banana-2.1`. It is the code on
   Google's model page on 4 Dec 2026; the installed SDK's own list of model names predates
   it (it accepts any string). A wrong code costs nothing: every call is refused and the run
   is given back.
2. That the service accepts every field sent, in particular `store: false`,
   `delivery: "inline"` and `thinking_level: "minimal"` for this model. If one is refused, the
   panel shows Google's sentence naming it (hand test B1), and the fix is one line in
   `googleInteractionParams`.
3. That the model accepts each shape sent (1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9,
   21:9) and each size (1K, 2K; and 4K, which is switched off).
4. The real pixel sizes. "About 1024 px" and "about 2048 px on the long side" are what is
   expected, not measured; the settings page says "expected". The panel shows the real size
   under each image.
5. That the image comes back inside the answer as JPEG or PNG, and how many bytes a 2K image
   is. A link is never fetched: it is counted and reported as "not supported". WebP would be
   reported as unreadable.
6. Whether an inline 4K image fits Google's own limits on one answer, and this site's
   8,000,000-byte limit on one image from Google.
7. How long a 2K image takes. Three calls run together inside 36 seconds; a slow one is
   reported as not finished and the run is still counted.
8. Whether a call that this site stopped waiting for is billed, and for how much. It is
   counted as a run here either way.
9. What a refused prompt looks like (an error, or an answer with no image). Both are handled
   in words; neither has been seen.
10. What `store: false` means for how long Google keeps a request and for training. The SDK
    describes it only as whether the request and answer are "stored for later retrieval".
    What Google keeps otherwise is governed by its terms, which the founder must read.
11. Whether the host's build renames the SDK's error classes. The code no longer depends on
    it: this site's own clock decides a time-out.

Not bounded: the size of Google's whole answer cannot be limited through the SDK, which
reads the body itself. The image string's length is checked before any work is done on it,
and one image over 8,000,000 bytes is refused.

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
he ticked the box), the calm-middle sentence and the one negative line. No picture, file,
link, reference image, tool, earlier conversation, request id, token or customer field.
`store: false` is, in the SDK's own words, whether the request and answer are stored "for
later retrieval"; it is sent as false. It is not a promise about what Google keeps for other
purposes: that is governed by Google's terms, which the founder must read (step 4 below). A
test holds the body to exactly these keys, and another runs the call against a stand-in SDK
client and holds the options to exactly `maxRetries` and the three fetch settings. fal is
sent the same prompt wording; nothing else about fal's call changed.

### Cost

Listed on Google's pricing page on 4 Dec 2026, to be checked there: about $0.0336 for a 1K
image, $0.0504 for 2K, $0.113 for 4K, paid tier only, with thinking billed on top (kept to
"minimal" here). One run = three calls, so about **$0.15 at 2K** (3 x $0.0504) and $0.10 at
1K, plus thinking. The daily limit counts runs, not money, so the settings page joins the
two: "up to about $X a day at this size and limit, as listed by Google on 4 Dec 2026; check
Google's pricing page". At 2K and the default limit of 10 that is about $1.51 a day; at 2K
and a limit of 100, about $15.12. A call cut off by the time limit may still be charged.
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

### 4K

Offered sizes are 1K and 2K. 4K is kept in the code behind one constant,
`GOOGLE_4K_ENABLED = false` (`src/lib/design-help/providers.ts`): it is not shown, cannot be
saved, and a 4K left in the database reads as 2K. **It is enabled after a real 2K run has
been timed and its file sizes seen** (hand tests B2 and B3), because a 4K image may not fit
the 4,000,000-byte cap on one stored image or the 36 seconds.

### Temporary images (migration 0015_design_help_temp_images)

A run without a Custom request (the editor opened with no request, or from a Personalized
one) used to send its images back inside the answer. Now each is stored once in a private
folder of its own (`design-help-temp`) and written down in a table of its own,
`DesignHelpTempImage`: the file, its type and sizes, the admin who made it and the run. No
request id, no customer, no relation to any other table.

- **Who can read one:** only the admin who made it, signed in, through
  `GET /api/admin/design-help/images/<id>`. Anyone else, a deleted image, or a visitor gets
  the same 404. The answer is `private, no-store`, `nosniff`, not indexed: the same headers
  as the concept route.
- **When it is deleted:** on Discard (`DELETE` on the same address, same-site only); when the
  same admin's next set is stored (the earlier set's stored copies go; the pictures already
  read into the open tab stay usable until he leaves); and by "Delete expired files" in
  Custom Orders, Settings once older than 24 hours. Nothing is scheduled.
- **Deviation, for the CTO:** the brief said "when another set replaces them and they were
  not used". There is no "used" mark. Using a background copies the file into the design in
  the browser, so the stored copy is not needed afterwards, and tracking "used" would mean
  one more write from the editor, which is held to exactly its listed sends. Every earlier
  temporary image of that admin is therefore deleted when his next set is stored.
- **Additive:** one new table, three indexes, no change to any existing table or row.
  **Without 0015:** a run with no Custom request is refused before the image service is
  called, with "Making backgrounds without a Custom request needs database migration 0015
  ... Nothing was sent or counted", and the panel shows that sentence in place of the
  button. It never falls back to sending bytes in the answer. Runs for a Custom request work
  as before, since concepts have had their table since 0013.
- If storage is down, an image that cannot be stored cannot be shown. The run stays counted
  (the service was paid) and the panel says so.

### What the founder must do

The keys live in `.env` on the founder's Mac. The CTO confirmed the variable NAMES there and
whether each line was empty, without printing any value; that is how the duplicate empty
`FAL_KEY` line was found. No value was read by anyone building this.

1. **Rotate the Gemini key.** The one in the 4 Dec screenshot was shown in full in a chat.
   In Google AI Studio delete it, create a new one, and put the new value on the
   `GEMINI_API_KEY=` line of `.env` yourself.
2. For the preview site, add `GEMINI_API_KEY` (and `FAL_KEY` if you want the fallback) in
   Vercel, Environment Variables, Preview, yourself.
3. In `.env`, remove the empty `FAL_KEY=` line (there are two; keep the one with a value).
4. **Never set `GOOGLE_GENAI_DEBUG`**, in `.env` or in Vercel. With it, Google's software
   prints every request's headers into the logs, the key included. This site refuses to call
   Google while it is set. Also: turn on billing for the Google project (the image model has
   no free tier), and read Google's terms for the paid Gemini API on how long requests are
   kept and on training. Only a text prompt is sent by this feature.
5. Apply migrations 0013, 0014 and 0015:
   `node --env-file=.env node_modules/prisma/build/index.js migrate deploy`
6. `npx prisma generate`
7. `rm -rf .next`
8. Restart: `npm run dev`.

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
B6. Without a request: three images appear, each at the full pixel size (the same figures as
    B2), and the panel says they are held privately for you for up to a day. Discard one,
    reload the editor: nothing of it is left. Press Generate again: the new set shows, and
    the earlier one stays usable in "Earlier sets from this visit" until you leave.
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
B12. On a database without 0015, with no Custom request: the panel shows "needs database
     migration 0015" and no button. From a Custom request the button works.
B13. Open the editor for a long narrow piece (for example 50 x 200 mm): before the press the
     panel says about how much of each image will be trimmed away.
B14. Custom Orders, Settings: only 1K and 2K are offered; the page shows "up to about $... a
     day at this size and limit"; "Delete expired files" also counts temporary images older
     than a day.
B15. In the browser's network view, the answer of the Generate press is a few hundred bytes
     of JSON, followed by three image reads. No picture is inside the JSON.

### Fixes after review (AU-3b)

Review: `docs/DESIGN_HELP_AU3B_REVIEW.md`. One commit on `feat/design-help` after `f91c5e5`.

| Finding | What was wrong | What was done |
|---|---|---|
| M1 | Re-writing images for the answer had no time limit and could run past the route's 60 seconds | The re-writing is gone. One encode at most per image, raced against the time left to the run's 52-second mark; none is started after 44 seconds. `fitForAnswer` and its loop are removed. |
| M2 | A kept concept could be larger than the host can answer with | One stored image is at most 4,000,000 bytes. Over that: one JPEG encode at quality 88 at full pixel size, else "too large to show; choose a smaller image size". Concepts are now stored as the service's own JPEG or PNG, not re-written as WebP. |
| M3 | Outside a Custom request a 2K image was paid for and then shrunk to share 3 MB | No picture travels in the answer and nothing is shrunk. Each image is stored once and read by its own GET, at the pixel size the service made. See "Temporary images". |
| Q4 | 4K | Not offered. Behind `GOOGLE_4K_ENABLED`, off, until a real 2K run has been timed and its file sizes seen. |
| L1 | The SDK client took its target from the environment, and its debug variable prints the key | Client built with `vertexai: false`, the public Gemini address and API version pinned. Google is not called while `GOOGLE_GENAI_DEBUG` is set; the panel and settings page name the variable. Warning added to the founder's steps. |
| L2 | Any failed read of the provider setting meant "Automatic" | Only "the table is not there" (0014 not applied) means Automatic at 2K. Any other failure refuses the run: "The image service settings could not be read just now, so nothing was sent. Try again. Nothing was counted." |
| L3 | Calls that Google may have accepted were given back | A status under 400 with an unusable body counts as accepted. A failure with no status counts unless its cause shows nothing could be sent. A time-out is decided by this site's own clock, not by the error's class name. |
| L4 | `timeout` did nothing beside the signal | Dropped, with the reason in a comment and here. The UNVERIFIED item on retries and abort is now "verified from source". |
| L5 | Google's answer was not measured before being worked on | The image string's length is checked before any string work. The whole answer's size cannot be bounded through the SDK; said above. |
| L6 | The prompt named what it forbade | Rewritten (see "Prompt" above); the same for both services. Pinned prompt tests updated on purpose. |
| L7, Q5 | The saved provider read as a lock | The settings page says it is a default and how to switch a service off for certain. Behaviour unchanged. |
| L8 | A narrow piece lost most of the image with no warning | Under 80% kept: the panel says how much will be trimmed, before the press. The long strips (1:4, 4:1) are not added, since whether the model accepts them is unknown. |
| L9 | The daily limit was not joined to money | The settings page shows the day's ceiling at the chosen size and limit, dated, with where to check. Pixel figures are marked "expected". |
| L10 | The real call and the real encode were never run by a test | `makeGoogleCreate` is run against a stand-in SDK client and its params and options are held exactly. The rule for getting an image ready (`prepareForStore`) is tested with a stand-in encoder. The real encoder (`encodeJpegOnce`, sharp) has a test that runs where sharp loads and is reported as skipped where it does not. |
| L11 | Doc and comments against the code | Corrected here: what is stored, `store: false` in the SDK's own words only, the deadline claim, the fuller UNVERIFIED list, and one file name (`.env`) in the steps. |
| Q10 | How the duplicate `FAL_KEY` line was found | The keys live in `.env` on the founder's Mac. The CTO confirmed the variable NAMES there and whether each line was empty, without printing any value; that is how the duplicate empty `FAL_KEY` line was found. |

**Accepted for now** (not changed):

- **Q6, the mood line.** It is typed by the admin and sent as written after cleaning (web
  addresses and files refuse it; emails and long numbers are removed). The panel warns "Do
  not type customer names or details here". No stronger check is added for now.
- **Q7, refusal sentences.** Google's own sentence is shown to the signed-in admin only,
  cleaned of anything shaped like a key or an address, and is never logged or stored.

**Tests changed on purpose** (none weakened; each change is marked in the test file):

- The prompt pins, for the new wording (L6).
- "storage down" and the AU3-M3 timing test: they held that images came back as bytes in the
  answer. No picture travels in the answer now, so they hold that nothing is shown, the run
  is counted, and no file is left without a row.
- "large images ... re-written to share one answer": replaced by tests of one-encode-at-most
  and of temporary images.
- 4K accepted as a size: now refused (Q4). Any failed settings read meaning Automatic: now
  only a missing table (L2). `ECONNRESET` and a 2xx with a bad body giving the run back: now
  counted (L3).
- The editor's send list: the DELETE is one helper given an address; the two addresses it
  can be given are pinned, and the temporary-image address is added to the list.

**Not verified:** no call to Google or fal; nothing seen in a browser; no real database or
Blob store (migration 0015 is checked against the schema by a test, not applied); and the
real JPEG encode did not run where this was built, because sharp does not load there (its
test is reported as skipped). On the founder's Mac `npm test` runs it.


## As built: AU-3c (upscale)

The founder asked for "an option for upscale" on AI backgrounds. Built on `feat/design-help`
on top of AU-3b. Nothing here has been run against fal, a real database, Blob storage or a
browser, and the real resampling could not run in the build VM (sharp does not load there).
It is checked by type check, lint and tests. An independent review of the first commit
(`6987c25`) is in `docs/DESIGN_HELP_AU3C_REVIEW.md`: approve with fixes. Its findings are fixed
in the commit after it; see "Fixes after review" below. The fixes themselves have not been
reviewed again.

Nothing customer-facing changed: no customer page, email, checkout, price or workflow step.

### What was built

| Part | What it does | Where |
|---|---|---|
| "Upscale…" under each generated background | Opens a small area with the pixels per inch now and at twice the size, and two buttons | `src/components/admin/BackgroundUpscale.tsx`, drawn by the Background panel |
| "Enlarge 2x (free)" | Plain Lanczos resampling to exactly twice the size and one JPEG encode (quality 88), on this server. No outside service. Never counted | `src/lib/design-help/enlarge.server.ts` |
| "Upscale 2x with AI (fal)" | Sends that one AI-made background to fal's `fal-ai/esrgan` and stores what comes back. Counted against its own daily limit | `src/lib/design-help/upscale.ts` (`upscaleBackground`, `sendToFal`); `runtime.server.ts` only reads the key |
| The route | `POST /api/admin/design-help/upscale`: admin session first, same-site check, JSON only, 512-byte body, 6 presses a minute, one upscale at a time per admin on one server | `src/app/api/admin/design-help/upscale/route.ts` |
| "Use upscaled version" | Offered only when the background in the design is the very image the upscaled version was made from (the block carries that stored image's id). It then takes that block's place: same position, size in mm, crop and layer; it stays a generated background; one step of undo. Refused if the shape differs by more than 0.5%. In every other case the button reads "Use as background" and does exactly that | reducer action `swapBackground`, `storedId` on the image block, `KeepsakeEditor.tsx` |
| Daily limit | "AI upscales allowed per day" (default 5 until the cost of one upscale is known, 0 to 100, 0 switches AI off) in Custom Orders, Settings. Chicago calendar day, as for runs | settings page, `saveUpscaleSettingsAction` |
| Request history | An AI upscale of a Custom request's concept writes one event, `BACKGROUND_UPSCALED`: service, model, factor, source and result pixel sizes. No picture. A free enlargement writes none | `upscaleEventDetail` |

### The two modes, and when each makes sense

- 2K from Google is 2048 px on the long side: about 340 pixels per inch on a 4 × 6 inch piece
  and about 205 on an 8 × 10. Upscaling matters mainly for the largest piece, or after a
  heavy crop.
- **Enlarge 2x (free)** adds pixels, not detail. It is enough for a soft background, costs
  nothing and sends nothing anywhere.
- **Upscale 2x with AI** is for when the enlarged image looks soft. `fal-ai/esrgan` is a
  faithful upscaler: it sharpens what is there and is not asked to invent anything. The
  generative upscalers on fal (clarity, creative and the like) are not used.
- Both are refused, with the reason, when the image already has 300 pixels per inch or more
  at this piece size, or when twice its size would pass 8192 px on a side or 40 million
  pixels in all (the most the encoder reads; one constant, `IMAGE_ENCODER_MAX_PIXELS`).
- The result is one stored image of at most 4 MB (the host's limit on one response is about
  4.5 MB).
- **Nothing is paid for that would be thrown away.** Before an AI upscale is sent, this
  server makes the plain enlargement of the same image itself and looks at its size as a JPEG
  at quality 88. That stands for what fal's result will weigh. If it is over 4 MB the upscale
  is refused before anything is sent or counted: "The upscale is too large for this picture
  ... Crop it or use a smaller piece size." If the check itself cannot be made, nothing is
  sent either. The same is said beside the AI button before the press.
- fal is asked for a JPEG (`output_format: "jpeg"`), not its default PNG. Its own bytes are
  kept when they are under 4 MB. Otherwise ONE JPEG encode at quality 88, the same pixel size;
  and, for a paid result only, ONE more at quality 80 if that is still over. After that the
  admin is told it could not be kept. The free mode never gets a second pass. Nothing is made
  smaller in pixels.

### What can be upscaled, and how that is enforced

Only an image the background generator made and still holds:

- a concept of an **open Custom** request, looked up inside that request, or
- a temporary image of the **admin who asks**.

The browser sends an id; the server reads the bytes from private storage itself. The request
body is exactly `source` ("concept" or "temp"), `id`, `requestId` (for a concept), `mode`
("free" or "ai"), `filmWmm`, `filmHmm`. Any other field refuses it, and so does any value that
is not a UUID, one of those words or a number, so a picture, a data address or a link cannot
be carried in. The lookup reads two tables only (`DesignRequestConcept`, `DesignHelpTempImage`):
a customer's photo, a cutout or a proof can never be a source. As a second lock, the storage
key of the row that was found must lie directly inside the folder generated images of its
kind are written to (`custom-request-concepts/` for a concept, `design-help-temp/` for a
temporary image) or the file is not read.

Deviation from the directive, kept deliberately small: the buttons are under every generated
thumbnail that still has a stored copy (used in the design or not) and under the kept concepts
of a request, not only under the one that is in the design. What matters is held either way:
only generated images, by id. Since the review fixes the block in the design does carry the id
of the stored image it was placed from (`storedId`, saved in the project file; an id only),
which is what ties "Use upscaled version" to its own background. A project file saved before
that has no such id: its background is never swapped, only replaced the usual way.

Not offered: earlier sets whose stored temporary copies were replaced by a newer set; older
concepts stored as WebP (before the AU-3b fixes); anything for a closed request.

### Exactly what leaves the server for fal on one AI upscale

One POST to `https://fal.run/fal-ai/esrgan`, the key in the `Authorization` header, no
redirect followed, with this body and nothing else:

```
{ "image_url": "data:image/jpeg;base64,<the stored bytes of that one generated background>", "scale": 2, "output_format": "jpeg" }
```

- The image is an AI-made background. No customer photo, no customer text, no request id, no
  file name and no address of ours is sent.
- No public or signed address to our private store is made. fal's upload-to-storage call is
  not used, so no extra copy is left in fal's storage by us.
- A source over 4 MB is not sent.
- The key is never logged or returned. A refusal is shown as its status class and fal's own
  cleaned sentence (addresses and long key-like runs removed, 200 characters at most).

### The one place a returned link is fetched

The background generator still never follows a link in a provider's answer. The upscaler is
the one, narrow exception, because fal returns upscaled images as links unless told otherwise:

- A `data:` address in fal's answer is used as it is.
- A link is fetched only when its host is exactly one of `fal.media`, `v2.fal.media`,
  `v3.fal.media`, `v3b.fal.media` (`FAL_MEDIA_HOSTS` in `upscale.ts`), over https, with no user
  name, no port and the host written exactly so (no trailing dot, no look-alike).
- The fetch sends nothing of ours (no cookie, no key), follows no redirect at all, accepts only
  `image/jpeg` or `image/png` whose bytes match, stops reading at 40 MB, and runs inside the
  upscale's time limit.
- The image must be twice the source's pixel size (to within a pixel) or it is not kept.
- A link on any other host is not fetched; the panel names the host so the list can be
  corrected. The upscale stays counted, because fal did the work.
- Said plainly: when fal answers with a link, the upscaled image sits at a fal media address
  for as long as fal keeps it, and whoever has that link may be able to read it (fal's
  retention and whether such links are public are UNVERIFIED). We do not store or show the
  link. The image is an AI-made background with no customer content.

### Counting and time limits

- An AI upscale takes one of the day's places before fal is called. The place is given back
  only when fal **refused with a 4xx answer**, was **never connected to**, or was **not called
  at all** (the size check refused it, or there was no time left). Everything else stays
  counted, whatever could be used: a 200 answer, a 5xx or 504 answer, our own time limit after
  the call went out, and a connection that broke after the image was sent. fal may have
  started the work in all of those. The panel says which it was.
- One clock per upscale, counted from its start: the size check before an AI upscale must be
  done by 8 s; fal must answer by 38 s; a linked result must be read by 44 s; enlarging (free
  mode) or re-encoding must be done by 50 s; a write to storage still going at 54 s is given
  up. The route may run for 60 s (also set in `vercel.json`, with 1024 MB, like the other
  image routes there).
- What "given up" means for each step, exactly:
  - The call to fal and the read of a linked result are really cancelled at their limit.
  - Enlarging and encoding are no longer waited for at their limit; sharp is also given its
    own limit of 12 s (`.timeout`), after which it stops working by itself.
  - A write to storage cannot be cancelled. At 54 s it is no longer waited for as a result;
    it is then waited for until 57 s only so that a file landing late can be removed before
    the answer goes out. If it is later still, the removal is handed to the host to run after
    the answer (`after()` from Next). A removal that fails is written to the list of abandoned
    files, which "Delete expired files" tries again.
  - If the time for a step has already passed when it is reached, it is not started, and the
    message says so ("There was no time left to call fal, so nothing was sent").
- Not covered: if the host ends the function in the middle of a storage write, or does not
  run the after-answer step, a file with no row can remain, as for generated images.

### Database: migration `0016_design_help_upscale`

Two new tables; no existing table is altered and no row is changed.

- `DesignHelpUpscaleSettings`: one row, the daily limit on AI upscales (column default 5).
- `DesignHelpUpscale`: one row per upscale: who, the Chicago day, the mode, the source (kind,
  id, pixel size), the result (kind, id, pixel size) and the model. It is the day's count of AI
  upscales and the link from a result to its source. Ids are not foreign keys; no picture, no
  storage key and nothing about a customer is in it.

Amended in place with the review fixes (the column default went from 10 to 5; nothing else
changed). That is safe only because 0016 had not been applied to any database: it was written
in the commit under review and the founder had not yet been given steps for it. Had it been
applied anywhere, a new migration would have been the right way.

Kept tidy: "Delete expired files" removes upscale rows older than 90 days (ids and sizes
only; today's count never needs them that long), and when a request's concept files are
deleted, by that button or by "Delete this request's files now", the rows of its upscales stop
naming the request.

If the limit cannot be read (the database did not answer) no AI upscale is made and the panel
says so; a failed read never falls back to the default. A stored 0 means off. Only "no row
yet" and "table not there yet" give the default.

The result itself is an ordinary concept or temporary image (same tables, same routes, same
retention as any generated image), so nothing else needed a new column.

On a database without 0016 the Upscale area shows "needs database migration 0016" in place of
the buttons, the route refuses before anything is sent or counted, the settings form says the
limit could not be saved, and everything else works as before.

### Cost

fal bills `fal-ai/esrgan` by processing time: $0.00111 per compute second, as listed on fal's
page for the model on 4 Dec 2026, to be checked on fal's pricing page. That is a rate, not a
price per image; what one upscale of a 2K image costs is unknown until one is run (hand test
C1). The daily limit bounds the number of calls, not the seconds; it starts at 5 a day for
that reason and the settings page says so.

### UNVERIFIED (nothing was run against fal)

1. That `fal-ai/esrgan` accepts the image inline as a `data:` address in `image_url`. Other fal
   upscalers document "the URL or data URI"; this model's page does not say.
2. That `scale` is the name of the factor and that 2 is accepted.
3. That `output_format: "jpeg"` is accepted and gives a JPEG. It is in the model's input as
   the fal client on disk describes it (`node_modules/@fal-ai/client`, types only); no call
   was made. If fal refuses the field the panel shows fal's sentence and nothing is counted.
4. The shape of the answer (`image.url`) and whether it is a link or a data address.
5. The hosts fal serves results from. The list is from memory of fal's addresses.
6. The content type the media host sends. Only `image/jpeg` and `image/png` are accepted; a
   generic type such as `application/octet-stream` would make every linked result be counted
   and lost until that is widened.
7. The result's real file size. The size check before the call is an estimate from our own
   enlargement, not fal's result; a sharper result can weigh more, which is what the second
   encode at quality 80 is for.
8. How long an upscale of a 2K image takes, including a cold start, against the 38 s limit.
9. What fal charges for one, and whether fal bills a call that ends in a 5xx or that we cut
   off at the time limit. We count both, to be safe.
10. How long fal keeps the input and the result, and whether a result link can be read by
    anyone who has it.
11. fal's request size limit for a body of about 5.4 MB (a 4 MB image as base64).
12. Real redirect behaviour in production. A redirect is refused in tests against a stand-in
    server on the test machine; fal's own hosts were never asked.
13. That the host gives `after()` the time to remove a file that landed late.
14. The real resampling, its file sizes and sharp's own time limit: sharp does not load in the
    build VM. `npm test` on the founder's Mac runs those tests; in the VM they are visibly
    skipped.
15. The address shape of the private store. A source's key is checked by its folder (the first
    part of the path), not by the store's host name.

### Fixes after review

Review: `docs/DESIGN_HELP_AU3C_REVIEW.md` (of commit `6987c25`). All in one commit.

| Finding | What changed |
|---|---|
| M1 paid result thrown away | Size check on our own server before the call (the free enlargement at quality 88 is the estimate): over 4 MB, or not checkable, refuses before anything is sent or counted. fal is asked for a JPEG. A paid result still over the cap gets one more encode at quality 80, then an honest message. Said beside the AI button |
| M2 5xx given back | Only a 4xx, "never connected" and "not called" give the place back. 5xx, 504, our time limit and a connection lost after sending stay counted. The call moved to `sendToFal` (pure) so each case is tested |
| L1 two pixel limits | One constant, `IMAGE_ENCODER_MAX_PIXELS` (40 million), used by the encoder, the enlarger and the eligibility check; a test ties them |
| L2 limit defaults on error | A read failure that is not "table missing" gives no AI upscale ("limit could not be read"); a stored 0 means off |
| L3 storage key not checked | The source's key must lie in the folder of its own kind before it is read |
| L4 detached clean-up | The removal of a late file is awaited inside the clean-up time, else run after the answer; a failed removal is written down for "Delete expired files". The plan says exactly what is and is not cancelled |
| L5 swap into the wrong background | The block carries the stored image's id; "Use upscaled version" only for the matching block, "Use as background" otherwise; a different shape is refused |
| L6 accessible names | Names start with the visible label, each button's sentence is its description, focus returns to "Upscale…" after a press |
| L7 sharp and the host | sharp's own 12 s limit on enlarging and encoding; the route is in `vercel.json` with 60 s and 1024 MB (the file sets memory for the other routes, so it is set here too) |
| L8 time-out wording | Corrected above; a deadline that had already passed has its own message |
| L9 plan corrections | The fal-hosted result link is stated plainly; fuller UNVERIFIED list; the size check is described |
| L10 tests | The reviewer's hostile addresses, a real redirect against a stand-in server on the test machine, 4xx / 5xx / time-out, and the pixel-limit tie |
| L11 log rows kept for good | Pruned after 90 days by "Delete expired files"; the request id is cleared when a request's concept files are deleted |
| Q9 default limit | 5 a day until the cost is known; the settings page says so |
| Q7 | Answered by L5 |
| Q1 to Q6 | Still open: they are the first hand tests below |

Tests changed in existing cases (none weakened): the body sent to fal now includes
`output_format`; the default limit is 5; "counted, because fal may have started the work"
replaces "because fal accepted it"; `checkUpscale(4096, 3000)` is now refused by the pixel
limit; the source-text checks of the fal call follow it to `sendToFal`; the swap tests name
the source image and the shapes.

### What the founder must do

In this order:

1. `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy`. It applies
   every migration not yet applied: 0016, and 0013 to 0015 if they are still waiting.
2. `npx prisma generate`
3. `rm -rf .next`
4. `npm test` once on the Mac. The image tests that cannot run in the build VM run there (the
   real enlargement and the real encoder). Tell the developer if either fails.
5. Restart `npm run dev`.

Nothing new to set up: `FAL_KEY` is already in his `.env` (remove the empty duplicate line if
it is still there). For the preview site the key must also be in Vercel.

### Hand tests

First run: these answer the reviewer's open questions Q1 to Q6. Watch for each on the very
first AI upscale and write down what you see.

- Q1. On an 8 × 10 inch piece, generate a set, open "Upscale…" under one image and press
  "Upscale 2x with AI (fal)". Did fal accept the inline image, the factor and the JPEG wish? If
  the panel says fal refused, send the developer the whole sentence (nothing is counted then).
- Q2. Did a result come back? If the panel names a host that is not on the list, or says the
  file was not a JPEG or PNG, send the developer that sentence: every AI upscale would be
  counted and lost until the list is corrected, so stop pressing.
- Q3. Did the result fit? Note the size shown under "Upscaled versions", and whether a note
  says it was re-written at quality 88 or 80. If the AI button answered "too large for this
  picture" instead, note the image's pixel size.
- Q4. How long did it take from the press to the result (a first call can be slow)? The limit
  is 38 seconds; a time-out is counted.
- Q5. On fal's dashboard: what was billed for that one call, in seconds and dollars? If a call
  ever ends with "an error of its own" or "took too long", check whether fal billed it.
- Q6. In fal's dashboard or documentation: how long fal keeps the request and the result, and
  whether a result link can be opened by anyone. Say if that is not acceptable for AI-made
  backgrounds.

Then:

- C1. "AI upscales allowed per day" in Custom Orders, Settings shows 5 on a fresh database.
  Raise it once Q5 is known.
- C2. The result appears under "Upscaled versions" at twice the pixel size, and the status
  line gives the pixels per inch before and after. "AI upscales left today" went down by one.
- C3. Press "Use as background" on the original, move and crop it, then upscale that same
  image and press "Use upscaled version": the background stays in the same place, size and
  crop. "Undo last change" brings back the earlier file.
- C3b. Upscale image A, then put image B in the design with "Use as background". The button
  under A's upscaled version now reads "Use as background" (not "Use upscaled version") and
  places it edge to edge like any background.
- C4. "Enlarge 2x (free)" on another image: a result appears, nothing is counted, and fal's
  dashboard shows no call.
- C5. On a 4 × 6 inch piece with a 2K image, "Upscale…" says the image already has about 340
  pixels per inch and offers no button.
- C6. From a Custom request: the upscaled image is listed with the request's concepts, and the
  request's history has a "background upscaled" line for the AI one only.
- C7. Set "AI upscales allowed per day" to 0: the AI button is disabled with the reason; the
  free one still works.
- C8. Generate a new set without a request, then try "Upscale…" on an image of the earlier
  set: it has no Upscale button (its stored copy was replaced).
- C9. Signed out, POST to `/api/admin/design-help/upscale`: Not found.
- C10. Discard an upscaled version: it goes from the list, and from the request's concepts.
- C11. With a screen reader or the keyboard: each of the three buttons is announced starting
  with the words on it, the sentence under a disabled AI button is read as its description, and
  after a press focus is back on "Upscale…".
- C12. Press "Delete expired files" on the Custom Orders queue: it finishes as before (it now
  also removes upscale notes older than 90 days).


## As built: Show on block and sample wording (7 Dec 2026)

Branch `feat/design-help`. Nothing here was seen in a browser: it is checked by type check,
lint and tests only. No migration, no new dependency, nothing sent anywhere.

### Why (the founder, 7 Dec 2026)

- Catalog pictures are samples: "most of our products require the customer's input, so it is
  not exactly the product image".
- "After Thi Bút designs and the customer approves, they can expect the same product."
- Pictures must be "as realistic as we can".

The old AI product pictures showed glow, sparkle and crystal light that a real clear block
cannot have. So the product picture is now drawn by our own code from the real artwork, and the
words on the site say "sample design" for the catalog and "your design" for a proof.

### What was built

As it stands after the review fixes below.

| Part | What | Where |
|---|---|---|
| Show on block | A panel in Prepare Films, above "3. Print files". It draws the design (all three layers, un-mirrored, by the same drawing code as the films) on a plain clear block seen from the front: a light surface, a soft shadow where the block stands, the front face, an edge band along the top and right, thin edge lines. No glow, sparkle, flare, reflection or decoration, and no image generator. The artwork is the last thing painted on the face; no line or highlight is drawn over it. | `src/components/keepsake-editor/BlockPicturePanel.tsx`, `block-picture.ts`; rules in `src/lib/keepsake-editor/block-view.ts` |
| Thickness | 25 mm unless changed (3 to 50 mm), kept in the project file once changed. The edge band is drawn at half its real depth: a drawing convention, not a measurement. The face and the artwork are at one scale and are never stretched. | `blockThicknessMm` in `scene.ts`, `setBlockThickness` in `reducer.ts` |
| Surfaces | Warm white, light grey, pale wood. Drawn, never photographs. | `BLOCK_BACKDROPS` |
| Real size | In the band at the head of the picture, under the caption: "4 × 6 in (10 × 15 cm), 1 in (2.5 cm) thick. Edge not to scale.", with a thin ruler the width of the face under the block. Width and height come from the shop's own size formatter, so the picture and the size list on the site show the same numbers. On unless switched off, for a sample and for a proof. | `sizeLineText` (uses `dimensionsText` from `src/lib/catalog/sizeLabel.ts`) |
| Download sample picture | For the shop. Always 3:2 (the shape the shop shows its pictures in, so nothing is cut off there), 2000 px wide, PNG. The band is at the head and the foot is left empty, clear of the shop's badge in the bottom left corner. Fixed line, chosen in the panel by "This sample is for": "Sample design. Yours is made with your own photo." (a design the customer personalizes) or "Sample design. Made to order." (a ready-made design). English unless Vietnamese is chosen in the panel; never taken from a request. | `exportBlockPicturePng` in `export.ts`, `SAMPLE_CAPTIONS` |
| Download proof picture | For one customer. 3:2 for a wide piece, 4:5 otherwise; tighter margins so the artwork fills most of the frame; the request number in the file name when the editor was opened from a request. Fixed line: "Your design. Your piece is made with the same photo, wording and layout." In Vietnamese when the request's customer reads Vietnamese. | same, `PROOF_CAPTIONS` |
| White ink | A tick box, "White ink is printed behind the artwork", off by default, saved with the project. The picture paints every colour solid and does not simulate transparency. While the box is off and the design carries the editor's faint-colour warning, "Download proof picture" is refused, with the reason and what to do (tick the box if the piece is made that way, or darken the colour). "Download anyway" does not lift this for the proof picture: it accepts the warning for the films only. | `whiteInkBehind` in `scene.ts`, `setWhiteInkBehind`, `proofPictureRefusal`, `faintColourCount` |
| Job code | The block's thickness and the white-ink tick are not part of the films' job code: the films are the same whatever they say. | `sceneHash` in `filenames.ts` |
| Checks | The same gate as the films: nothing downloads while a block stops export, while warnings are unread, or while a brush font has not loaded. The panel says which, and each disabled button points at its reason. | `blockPictureRefusal`, `runExport` |
| Attaching | Unchanged: the editor sends nothing. "Download, then attach it on the request page." | |
| Shop pictures | Not built: there is no "Upload sample picture". Catalog has no upload for a design's pictures; they are files in the site's public folder, named on the design in Catalog, Designs. The panel says so. Adding an upload needs its own store, checks and admin page and is not a contained change. | `BLOCK_PICTURE_SHOP_NOTE` |
| Private page | Under each proof picture, a link "Open at full size" to the same private file route as the picture. No new route. | `src/app/r/[token]/page.tsx`, `privatePage.openFullSize` |
| Wording | See the table below. | `src/i18n/en.ts`, `src/i18n/vi.ts`, `customer-text.ts`, `customer-text.vi.ts` |

The film exports are unchanged. The flat preview keeps its own band, which now reads "Design
preview. Not a photograph of the finished piece." The Export panel calls it "Flat preview" and
points to "Download proof picture" for a customer's proof.

### The promise, and what backs it

The founder's promise is about content: after Thi Bút designs and the customer approves, the
piece has the same photo, wording and layout. No sentence claims more than every proof can
back, whichever tool made it.

- A proof can be attached from three places: "Download proof picture" (Show on block), the
  flat preview, or the Admin Studio. The Admin Studio attaches its stage picture as a proof
  directly, and its "Download proof PNG" carries no line of its own. The note on the private
  page is therefore the one place every proof is explained, and it is true of all three.
- Requests already waiting for approval need no special handling: the new note is true of the
  proofs already attached.
- Material is not settled. The shop text says resin with a printed film; a UV-printed acrylic
  block is being tested. Customer text and the words on pictures say "block" or nothing about
  material, never "acrylic" or "printed" as fact. Admin notes may name both.

### What is recorded

No migration; existing records only.

| When | Record | Holds |
|---|---|---|
| A proof is attached | the proof row (as before) | the stored file's SHA-256 content hash, side, version |
| A proof is attached | event `PROOF_ATTACHED`, detail | `side`, and now `sha256` (the same hash) |
| The customer approves | the approval (as before) | the proof id and the customer's e-mail |
| The customer approves | event `DESIGN_APPROVED`, detail | `proofVersion`, and now `proofIds`: the ids of every picture of the approved version (front, and back if any), joined by commas |

The hash is of the file as stored, after the upload check. Nothing verifies where a proof came
from, and the sentence the customer was shown is not stored with the approval (a question for
counsel, at the top of `LANGUAGE_VERSIONS_B_TEXT.md`).

### Wording changed (English and Vietnamese together)

| Where the customer reads it | Before 7 Dec | Now |
|---|---|---|
| Label on catalog pictures (home, lists, design page) | Concept render | Sample design / Mẫu tham khảo |
| Under the pictures on a design page with Personalize, or with a template being updated | Concept render, not a photo of a finished piece. Each piece is cast by hand, so yours will vary. | Sample design. Yours is made with your own photo, and you approve it before we make it. |
| Under the pictures on any other design page (Buy Now, quote by e-mail) | the same old sentence | Sample design. This piece is made to order. |
| Under the customer's proof on the private page | Concept preview. It shows the layout and wording; it is not a photo of the finished piece, and the engraved result will look different on the material. | This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through. |
| Captions and spoken names of the proof pictures | Concept preview: front, version 2 / Earlier concept previews | Your design: front, version 2 / Earlier versions of your design |
| "Design ready" e-mail, middle sentence | It is a concept preview, not a photograph of the finished piece. | It shows the design we will make for you. |
| Personalized request: heading over the proof, approve note, accept button, headline when the design is ready | Your Preview / …the photo and the preview are right. We make the piece from the approved preview. / Accept and Start My Preview / Your preview is ready to review. | Your Design / …the photo and the design are right. We make the piece from the approved design. / Accept and Start My Design / Your design is ready to review. |
| How It Works | You receive a flat proof and a simulated product preview. / …prepares a realistic preview. | You receive a picture of your design. / …prepares a picture of your design. |

Left as they are: "Approving means the names, dates and wording are right. We make the piece
from the approved design."; the stored value `CONCEPT_RENDER`; the other Personalized sentences
that say "preview" for the step (several are in the consent fingerprint). None of the changed
sentences is in the consent fingerprint, so the recorded consent versions did not change. The
Vietnamese `request` section stays held.

### Fixes after review (7 Dec 2026)

The independent review is `docs/SHOW_ON_BLOCK_REVIEW.md`: approve with fixes, two High.

| Finding | Fix |
|---|---|
| SB-H1, SB-H2 "exactly this" claimed more than a picture, or a proof from another tool, can back | The private-page note, the e-mail sentence and the proof caption now promise the same photo, wording and layout, and say it is a picture of the design. "Exactly" is gone in both languages. The flat preview's band says "Design preview." White-ink tick box and the proof refusal added. `sha256` and `proofIds` added to the event records. |
| SB-M1 size | The size line uses the shop's formatter ("10 × 15 cm"), is on by default for the proof too, and says "Edge not to scale". The front view and edge band are kept. |
| SB-M2 "and words" | The catalog note and the sample caption promise the photo only; the caption is chosen by what the sample is for. |
| SB-M3 cropping and the badge | A sample is always 3:2; band at the head; foot left clear. The panel's instruction says what Catalog really supports. Upload not built. |
| SB-M4, SB-L9 admin sentences | Request page, Catalog designs, Sample Studio (two places), the preview's spoken label and the editor's help line now say what the customer sees. |
| SB-M5 full size | "Open at full size" on the private page; tighter margins on the proof picture. |
| SB-M6 one name per thing | "Sample design" for catalog pictures, "your design" for a proof, on custom and Personalized pages and in How It Works. |
| SB-L1 comment | The "never rounded up" comment is corrected. |
| SB-L2 job code | Thickness and white ink left out of the job code. |
| SB-L3 lines over artwork | The face line is drawn before the artwork; edges are clipped off the face. A test records the drawing calls and checks the order. |
| SB-L4 Vietnamese label | "Mẫu tham khảo" (founder to confirm; alternative "Thiết kế mẫu"). "Bản thiết kế" stays for the customer's own design. |
| SB-L5 accessibility | The picture's words are given as text under it, each in one language; disabled buttons are tied to their reason. |
| SB-L6 sample language | English unless Vietnamese is chosen in the panel. |
| SB-L7 tests | The old-words scan now reads sentences built by functions, the status words, every customer e-mail in both languages and the words on pictures, for "concept", "engraved", "simulated", "exactly this". |
| SB-L8 this plan | Studio attach path, in-flight requests and material wording corrected above. |

### What the picture does not model

- White ink: where white sits behind the colour, and how see-through the colours are without it.
- The real tint of the block (cast resin or acrylic) and how the artwork looks through 25 mm
  of it (the artwork is shown flat on the front face).
- The polish of the edges, reflections of the room, and how light passes through the edges.
- Colour on the piece against colour on a screen.
- Depth: the edge band is at half depth and says "Edge not to scale"; the size line gives the
  real thickness.

### Where a customer can still read "concept"

- A proof image attached before this change with the "Flat preview" button carries the line
  "Concept preview. Not a photograph of the finished piece." inside the picture.
- Catalog images made earlier by AI still show their glow; only the label beside them changed.

### Hand tests

1. Prepare Films, a design with a background, a photo and a verse. Press "Show on block".
   Look first at this: does it read as a plain clear block, and is anything exaggerated
   (shine, depth, colour)? Compare it with a real block when there is one.
2. Change the thickness to 12 and to 40: only the edge changes; the artwork does not move or
   stretch. Save the project, open it again: the thickness is kept. The job code on the films
   does not change.
3. Try the three surfaces. On pale wood the clear parts of the design show the wood through.
4. "Download sample picture": 3:2, the caption and the size line in the band at the head, the
   foot empty. Switch "This sample is for" and the caption's language and download again.
   Place it on a design in the shop: nothing is cut off, and the badge covers no words.
5. Give a text block a pale colour. The editor warns as before. Tick "Download anyway": the
   sample downloads; "Download proof picture" stays refused and says why. Tick "White ink is
   printed behind the artwork": it downloads. Save and reopen: the tick is kept.
6. Open the editor from a request (English, then Vietnamese). "Download proof picture": the
   proof's line in the customer's language, the size line, the request number in the file
   name. Attach it on the request page and open the customer's link: the note under it reads
   "This is your design. Your piece is made with the same photo, wording and layout…", and
   "Open at full size" opens the picture alone.
7. Move a block off the film: both buttons are disabled and the panel says why.
8. Shop: a design page with Buy Now shows "Sample design. This piece is made to order."; one
   with Personalize shows the sentence that promises approval. The badge reads "Sample design"
   ("Mẫu tham khảo" in Vietnamese).
9. A Personalized request at review: the heading reads "Your Design".

## The one exception to "AI makes no text": Translate to Vietnamese (17 Dec 2026)

Until now every rule in this plan said the AI service makes no text: backgrounds are asked for
with no text and no people, and no customer photo or customer wording is sent. The founder
changed that for one case on 17 December 2026. Everything else above stands.

| The exception | Exactly |
|---|---|
| Where | Admin only: the "Translate to Vietnamese" button in the catalog forms (Catalog, Buy Now and Catalog, Designs). The action asks for the admin session first |
| What is sent | The English title and description typed in that form, as two short fields (title 3 to 140 characters, description up to 1,000), with a fixed instruction. No picture, no link, nothing of a customer, nothing from a request or an order |
| When | One press, one request. Never on save, on upload or in the background. A failed press is not tried again by itself |
| What comes back | A draft, put into the form's two Vietnamese fields and marked "Draft translation: read it before saving." The founder edits it |
| What is stored | Nothing, until he presses the form's own Save. Then it is stored like Vietnamese he typed himself. Nothing reaches a customer before that |
| Service | Google, the key already set up for design help (`GEMINI_API_KEY`), the same client (no retry, no redirect, `store: false`) and the same `GOOGLE_GENAI_DEBUG` guard. Text model `gemini-flash-latest`, written once in `src/lib/design-help/translate.ts` |
| Limits | 6 presses a minute and 40 in any 24 hours, counted from the usage log. If the log cannot be read, nothing is sent |
| Log | Each press that may have been charged is one row in `DesignHelpRunDetail` (provider, model, counts; never the text). It does not use up one of the day's background runs |

Rules: `src/lib/design-help/translate.ts`. Action: `src/app/adm/admin/(panel)/catalog/translate-actions.ts`.
Button: `src/components/admin/TranslateToVietnamese.tsx`. Tests: `tests/buy-now-tab.test.ts`.

