-- The language of the address a custom or Personalized request was sent from
-- (docs/LANGUAGE_VERSIONS_PLAN.md, Batch B): "vi" for a form sent from /vi/..., "en"
-- otherwise. The private order page and the emails to the customer follow it.
--
-- Additive only: one new table. No existing table is altered and no row is changed. A
-- request without a row here is English, so every request made before this migration, and
-- every request made while the table did not exist yet, keeps working unchanged.
--
-- It is a table of its own (not a new column on "DesignRequest") on purpose: the custom
-- order pages, actions and the admin read "DesignRequest" rows whole, so a new column there
-- would break all of them on a database where this migration has not run yet.
--
-- This is the site's language, not "DesignRequest"."language" (the language of the words on
-- the piece), and it is not the customer's own text.

-- CreateTable
CREATE TABLE "DesignRequestLocale" (
    "requestId" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestLocale_pkey" PRIMARY KEY ("requestId"),
    CONSTRAINT "DesignRequestLocale_locale_check" CHECK ("locale" IN ('en', 'vi'))
);

-- AddForeignKey
ALTER TABLE "DesignRequestLocale" ADD CONSTRAINT "DesignRequestLocale_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
