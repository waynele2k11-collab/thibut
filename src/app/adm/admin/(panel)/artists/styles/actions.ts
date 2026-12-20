"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { isArtListId, isArtListKind, parseArtListValueInput, type ArtListKind } from "@/lib/artists/artLists";
import {
  createArtListValue,
  deleteArtListValue,
  moveArtListValue,
  setArtListValueHidden,
  updateArtListValue,
  type ArtListWriteResult,
} from "@/lib/artists/artListStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Admin, Artists, Styles & specialties (stage A1 of the artist area, docs/PHASE2_PLAN.md).
 * Admin only: every action checks the administrator's session before it reads anything.
 * These lists name how a work is made and what it is for; nothing here touches an artist, a
 * design, a price or an order.
 */

const HERE = "/artists/styles";

function back(kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${adminPath(HERE)}?${kind}=${encodeURIComponent(message)}`);
}

function fieldsOf(form: FormData): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

const LIST_NAME: Record<ArtListKind, string> = { style: "styles", specialty: "specialties" };

function kindOf(form: FormData): ArtListKind {
  const kind = form.get("kind");
  if (!isArtListKind(kind)) back("error", "That form is out of date. Reload this page.");
  return kind;
}

function idOf(form: FormData): string {
  const id = form.get("id");
  if (!isArtListId(id)) back("error", "That form is out of date. Reload this page.");
  return id;
}

async function run(what: string, write: () => Promise<ArtListWriteResult>): Promise<ArtListWriteResult & { ok: true }> {
  let result: ArtListWriteResult;
  try {
    result = await write();
  } catch (error: unknown) {
    console.error(`[ArtLists] ${what} failed:`, error instanceof Error ? error.name : "UnknownError");
    back("error", "The list could not be changed. Nothing was saved. Try again.");
  }
  if (!result.ok) back("error", result.message);
  return result;
}

/** "Add": the value goes to the end of its list, shown. */
export async function createArtListValueFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const kind = kindOf(formData);
  const parsed = parseArtListValueInput(fieldsOf(formData));
  if (!parsed.ok) back("error", parsed.message);
  const result = await run("add", () => createArtListValue(kind, parsed.input));
  back("notice", `${result.name} was added to the ${LIST_NAME[kind]}.`);
}

/** "Save" on one value: both names, and the address word while nothing uses the value. */
export async function updateArtListValueFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const kind = kindOf(formData);
  const id = idOf(formData);
  const parsed = parseArtListValueInput(fieldsOf(formData));
  if (!parsed.ok) back("error", parsed.message);
  const result = await run("save", () => updateArtListValue(kind, id, parsed.input));
  back("notice", `${result.name} was saved.`);
}

/** "Hide" and "Show": a hidden value is on no public page and in no form; nothing that uses it changes. */
export async function setArtListValueHiddenFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const kind = kindOf(formData);
  const id = idOf(formData);
  const hidden = formData.get("hidden") === "1";
  const result = await run("hide or show", () => setArtListValueHidden(kind, id, hidden));
  back(
    "notice",
    hidden
      ? `${result.name} is now hidden: it is on no public page and in no form. Artists and works that have it keep it.`
      : `${result.name} is shown again.`
  );
}

/** "Up" and "Down": one place in its list. */
export async function moveArtListValueFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const kind = kindOf(formData);
  const id = idOf(formData);
  const direction = formData.get("direction") === "up" ? "up" : "down";
  const result = await run("move", () => moveArtListValue(kind, id, direction));
  back("notice", `${result.name} was moved ${direction}.`);
}

/** "Delete": only a value nobody uses; one in use is hidden instead. */
export async function deleteArtListValueFormAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const kind = kindOf(formData);
  const id = idOf(formData);
  const result = await run("delete", () => deleteArtListValue(kind, id));
  back("notice", `${result.name} was deleted from the ${LIST_NAME[kind]}.`);
}
