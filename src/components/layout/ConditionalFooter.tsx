"use client";

import { adminPath } from "@/lib/admin-path";
import { usePathname } from "next/navigation";
import { stripLocale } from "@/i18n/locale";

export function ConditionalFooter({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = stripLocale(usePathname() ?? "/").path;
  const isDedicatedStudioRoute =
    pathname === "/create" ||
    pathname.startsWith("/create/") ||
    pathname.startsWith(adminPath("/studio"));

  if (isDedicatedStudioRoute) {
    return null;
  }

  return <>{children}</>;
}
