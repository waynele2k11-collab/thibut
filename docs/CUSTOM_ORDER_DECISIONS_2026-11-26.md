# Custom order flow: founder decisions of 26 November 2026

Source: decisions the founder made by voice on 26 November 2026, recorded in the document "Thi Bút custom order flow: decisions from 26 Nov call". This file is the copy kept in the repository. `CUSTOM_ORDER_PLAN.md` is revised from it. Nothing here is built.

## Three ways to buy

| Tier | What the customer does | Price |
| --- | --- | --- |
| Buy Now | Buys a fixed design as shown | Fixed |
| Personalized | Picks a template and uploads their own photo; text, size and design stay the same | Fixed template price |
| Custom | Fills in the custom form; the founder designs it | Quoted by the founder |

- Every template page has two buttons: **Personalized** and **Custom**.
- Custom from a template opens the custom form with that template attached as the reference.
- A template is built in layers: text and background stay identical for every order; only the person layer is swapped.

## Custom request form

- Size: standard sizes as quick picks, plus **Other size** with width and height.
- Custom size limits: minimum 3 x 3 inches, maximum 8 x 10 inches. Both are admin settings. Starting numbers until the first test piece.
- The form notes that custom sizes cost more and take longer.
- References: the customer can attach a Buy Now design or template, or upload their own reference design.
- Uploaded references are **inspiration only**. Form wording: we create an original design inspired by your reference, not an exact copy.
- Tick box: the customer confirms they have the right to use what they upload; Thi Bút can decline.
- Up to 3 references per request (assistant's assumption; the founder did not object).
- The current "Start a custom order" button is an email link and does nothing on the founder's Mac. This form replaces it.

## Deposits and payment

- **Custom:** the customer submits, the founder sends a quote, the customer pays 10% of the quote, then design starts.
- **Personalized:** the customer uploads the photo and pays 10% of the fixed template price, then the founder makes the preview.
- Each change request on a custom design costs another 10% of the quoted price, paid before the redesign.
- Personalized: one free photo swap, then 10% for each swap after that.
- All deposits are credited toward the final price.
- Deposits are kept if the customer walks away. This must be stated on the payment screen before each deposit and in the refund policy.
- If a change makes the piece bigger or more complex, the founder can revise the quote. The customer agrees to the new price before paying the change deposit.
- The customer sees and approves the design before paying the balance at checkout.

## Statuses

- New step before design: **awaiting deposit**.
- **Design status** (the customer can see it): in progress, done.
- **Order status** (after approval and payment): paid, in production, shipped, delivered.
- One private link shows the customer both, from request to delivery.

## Admin

- Sidebar item **Custom Orders**; its main screen is the queue, newest first.
- Each row: customer name, size, date, status. Clicking opens the full request with photos, verse and references.
- **Edit** on each request: quote, size, verse text, statuses, private notes.
- **Design** button: opens the Admin Studio with the size, photos, verse and references already loaded.
- **Prepare Films** button (after payment): opens the keepsake editor to split the design into film layers.
- Proposed by the assistant, not confirmed: an email to the founder when a new request arrives.

## Admin Studio

- Add image upload (the founder says it is brush text only today).
- The founder will use it to build sample products with Vietnamese calligraphy.
- A finished sample is saved into a division he selects: Personal, Business or Living.
- Samples keep the current "Concept render, not an actual product" label.

## What this changes in the earlier plan

- Stripe is needed from the first phase, not Phase 2.
- The deposit was recorded as an admin setting, default off. The founder now wants 10% up front on Custom and Personalized. Whether the on/off setting stays is not confirmed.
- The plan said one revision round. It is now paid changes at 10% each.
- The Admin Studio hand-off moves up from Phase 3.
- Personalized is a new tier the plan does not cover.

## Open items

- Check in the code whether an Admin Studio design can carry into the keepsake editor without rebuilding it.
- Still needed from the founder: Vercel Blob store, Resend key, Stripe test keys, photo retention periods, real mold and sheet sizes.
- Policy wording to draft: photo consent, deposits and refunds, cancellation.
