-- An artist's profile picture is kept as a file of its own (review of step 2a-2, finding M2,
-- 19 December 2026).
--
-- Migration 0021 gave "ArtistDetail" a "picturePath". The first build stored an artist's
-- picture as a row of the catalog's picture table with no design, which the clean-up of
-- unused catalog pictures (in this code before the fix, and in every older version of the
-- code) removes after an hour. The picture is now one file in its own private folder, with
-- no row in the catalog's picture table at all, so that clean-up can never select it.
--
--   "picturePath"      (from 0021) the public address, "/artist-picture/<id>"
--   "pictureObjectKey" (new)       where the file is kept; read by the server only and
--                                  never selected by a public read
--
-- Additive only: one new nullable column on a table that 0021 created and that only the
-- artist code reads. No existing table is altered and no row is changed. With 0021 applied
-- and this one not, the artist code reads "not set up yet" and the shop shows no artist,
-- exactly as with neither.

-- AlterTable
ALTER TABLE "ArtistDetail" ADD COLUMN "pictureObjectKey" TEXT;
