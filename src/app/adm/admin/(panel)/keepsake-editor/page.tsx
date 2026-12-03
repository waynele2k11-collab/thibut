import type { Metadata } from "next";
import { KeepsakeEditorLoader } from "@/components/keepsake-editor/KeepsakeEditorLoader";
import { loadToolRequestContext } from "@/lib/custom-orders/tool-context.server";
import { loadDesignHelpPanelInfo } from "@/lib/design-help/runtime.server";
import { getEligibleFonts } from "@/lib/keepsake-editor/eligible-fonts.server";
import { requireAdmin } from "@/utils/admin/auth";

export const metadata: Metadata = {
  title: "Keepsake Editor",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminKeepsakeEditorPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string | string[] }>;
}) {
  await requireAdmin();
  // Prepare Films on a custom order: the id is checked and read here, behind the guard.
  const { request } = await searchParams;
  const loaded = await loadToolRequestContext(request);
  // The Background panel: whether image generation is set up, today's limit, kept concepts.
  const designHelp = await loadDesignHelpPanelInfo(
    loaded.context ? { requestId: loaded.context.requestId, tier: loaded.context.tier } : null
  );
  const fonts = (await getEligibleFonts()).map(({ id, name, covered, note }) => ({
    id,
    name,
    covered,
    ...(note ? { note } : {}),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline-md text-headline-md text-on-background mb-2">Keepsake Editor</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Lay out a custom piece and download one print file for each clear film.
        </p>
      </div>
      <section
        aria-labelledby="ke-howto"
        className="bg-surface-container-lowest border border-surface-variant rounded-lg p-4"
      >
        <h2 id="ke-howto" className="font-headline-sm text-headline-sm text-on-background mb-2">
          How to use it
        </h2>
        <ol className="list-decimal pl-5 space-y-1 font-body-md text-body-md text-on-surface">
          <li>Pick the piece size, or type the width and height in millimetres.</li>
          <li>
            Add a hero word and a verse. Type the text yourself: it is drawn from the real font file, and
            a letter the font does not have is named and stops the export.
          </li>
          <li>Add the customer&apos;s photo and any artwork. The files stay on this computer.</li>
          <li>
            Optional: under Background, describe a mood and press &quot;Generate background&quot; for three
            text-free backgrounds. Only your mood line, the style, colours and the piece size are sent to
            the image service; no photo is sent.
          </li>
          <li>
            Give each block a film layer: Back, Middle or Front. Drag blocks in the preview to place them.
            Keep everything inside the dashed film edge; a block that runs off the film stops the export.
          </li>
          <li>
            Press &quot;Download all films&quot; so every film comes from the same state of the project and
            carries the same job code. Download the preview for the customer&apos;s proof, and save the
            project file to continue later.
          </li>
        </ol>
        <p className="mt-2 font-body-md text-sm text-on-surface-variant">
          Clear film has no white ink: light colours print faint, and the look must be checked on a real
          film. The project is not saved on the server; closing the page loses unsaved work. Generated
          backgrounds are kept only when the editor was opened from a Custom request.
        </p>
      </section>
      {loaded.notice && (
        <p role="status" className="rounded border border-surface-variant bg-surface-container-low px-4 py-3 font-body-md text-body-md text-on-background">
          {loaded.notice}
        </p>
      )}
      <KeepsakeEditorLoader fonts={fonts} request={loaded.context} designHelp={designHelp} />
    </div>
  );
}
