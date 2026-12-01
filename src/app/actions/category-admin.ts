"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import {
  changeSubcategoryAddress,
  createSubcategory,
  deleteSubcategory,
  moveCategoryDesigns,
  moveDivisionPosition,
  moveSubcategoryPosition,
  reviewMoveCategoryDesigns,
  updateDivision,
  updateSubcategory,
  type CategoryAdminDeps,
  type CategoryAdminResult,
} from "@/lib/catalog/categoryAdmin";
import { prismaCategoryAdminStore } from "@/lib/catalog/categoryAdminStore";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Category management for the shop (Catalog, Categories). Every action checks administrator
 * access first, then hands the form to the rules in `src/lib/catalog/categoryAdmin.ts`.
 * The result is shown through a `notice` or `error` query parameter on the Categories page.
 * Each action revalidates the whole layout, so the menu, the division pages, the custom
 * request form and the Studio all show the change at once.
 */

const PAGE = adminPath("/catalog/categories");

function finish(result: CategoryAdminResult): never {
  revalidatePath("/", "layout");
  redirect(`${PAGE}?${result.ok ? "notice" : "error"}=${encodeURIComponent(result.message)}`);
}

function depsFor(adminUserId: string): CategoryAdminDeps {
  return { store: prismaCategoryAdminStore, adminUserId };
}

/** Form text only: a file or a missing field reads as an empty string. */
function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.slice(0, 2000) : "";
}

async function run(work: () => Promise<CategoryAdminResult>): Promise<never> {
  let result: CategoryAdminResult;
  try {
    result = await work();
  } catch {
    // Nothing from the database is echoed to the page or the log.
    console.error("[catalog] A category change could not be saved.");
    result = { ok: false, message: "That could not be saved. Reload the page and try again." };
  }
  finish(result);
}

export async function createSubcategoryFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    createSubcategory(depsFor(admin.id), {
      division: text(formData, "division"),
      name: text(formData, "name"),
      description: text(formData, "description"),
      nameVi: text(formData, "nameVi"),
      descriptionVi: text(formData, "descriptionVi"),
      address: text(formData, "address"),
      active: formData.get("active") === "on",
      position: text(formData, "position"),
    })
  );
}

export async function updateSubcategoryFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    updateSubcategory(depsFor(admin.id), {
      id: text(formData, "categoryId"),
      version: text(formData, "version"),
      name: text(formData, "name"),
      description: text(formData, "description"),
      nameVi: text(formData, "nameVi"),
      descriptionVi: text(formData, "descriptionVi"),
      active: formData.get("active") === "on",
    })
  );
}

export async function changeSubcategoryAddressFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    changeSubcategoryAddress(depsFor(admin.id), {
      id: text(formData, "categoryId"),
      version: text(formData, "version"),
      address: text(formData, "address"),
      division: text(formData, "division"),
    })
  );
}

export async function moveSubcategoryPositionFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    moveSubcategoryPosition(depsFor(admin.id), {
      id: text(formData, "categoryId"),
      direction: text(formData, "direction"),
    })
  );
}

/**
 * Step one of "Move designs": changes nothing. It checks the two categories and sends the
 * admin back to the page, which then shows both names and the count and asks for a tick.
 */
export async function reviewMoveCategoryDesignsFormAction(formData: FormData) {
  const admin = await requireAdmin();
  let target: string;
  try {
    const review = await reviewMoveCategoryDesigns(depsFor(admin.id), {
      fromId: text(formData, "categoryId"),
      toId: text(formData, "targetId"),
    });
    target = review.ok
      ? `${PAGE}?moveFrom=${review.fromId}&moveTo=${review.toId}#confirm-move`
      : `${PAGE}?error=${encodeURIComponent(review.message)}`;
  } catch {
    console.error("[catalog] A category change could not be saved.");
    target = `${PAGE}?error=${encodeURIComponent("That could not be checked. Reload the page and try again.")}`;
  }
  redirect(target);
}

/** Step two: the move itself. Refused on the server without the confirmation tick. */
export async function moveCategoryDesignsFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    moveCategoryDesigns(depsFor(admin.id), {
      fromId: text(formData, "categoryId"),
      toId: text(formData, "targetId"),
      confirmed: formData.get("confirm") === "on",
    })
  );
}

export async function deleteSubcategoryFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    deleteSubcategory(depsFor(admin.id), {
      id: text(formData, "categoryId"),
      version: text(formData, "version"),
      confirmed: formData.get("confirm") === "on",
    })
  );
}

export async function updateDivisionFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    updateDivision(depsFor(admin.id), {
      id: text(formData, "categoryId"),
      version: text(formData, "version"),
      name: text(formData, "name"),
      description: text(formData, "description"),
      nameVi: text(formData, "nameVi"),
      descriptionVi: text(formData, "descriptionVi"),
      active: formData.get("active") === "on",
    })
  );
}

export async function moveDivisionPositionFormAction(formData: FormData) {
  const admin = await requireAdmin();
  await run(() =>
    moveDivisionPosition(depsFor(admin.id), {
      id: text(formData, "categoryId"),
      direction: text(formData, "direction"),
    })
  );
}
