"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
} from "lucide-react";
import { ensureStudioSessionAction } from "@/app/actions/composition";
import {
  generateInstantSvgString,
  safeBase64Encode,
} from "@/lib/calligraphy/ClientCalligraphyRenderer";
import {
  DEFAULT_SEAL_FONT_FAMILY,
  type ScriptCategory,
} from "@/lib/fonts/fontCatalog";
import type { DesignComposition } from "@/lib/print/types";
import {
  DEFAULT_STUDIO_FONT_OPTIONS,
  isSameStudioFont,
  resolveScriptLang,
  resolveTraditionFontPairing,
  type GalleryRemixContext,
  type StudioFontOption,
} from "@/lib/studio/fontPairing";
import { detectGarmentInkContrastIssue } from "@/lib/studio/garmentSwatches";
import { DEFAULT_INK_HEX, SEAL_VERMILION_HEX } from "@/lib/studio/inkPalette";
import { computeStudioLiveQuote } from "@/lib/studio/studioQuote";
import {
  createStudioStore,
  StudioStoreContext,
  useStudioStore,
  type StudioLayoutMode,
  type StudioStep,
  type WordTreatment,
} from "@/lib/studio/studioStore";
import { useStudioActions } from "@/lib/studio/useStudioActions";
import {
  useStudioAnalysis,
  type CulturalCandidate,
} from "@/lib/studio/useStudioAnalysis";
import { CulturalMeaningBar } from "./CulturalMeaningPanel";
import type {
  MainStageCanvasProps,
  MainStageCanvasRef,
} from "./MainStageCanvas";
import {
  ProductSelectionModal,
  type ProductMock,
} from "./ProductSelectionModal";
import type { SampleStageRef } from "./sample/SampleStage";
import type { SampleCatalog, SampleStudioProps } from "./sample/SampleStudio";
import type { ToolRequestContext } from "@/lib/custom-orders/tool-context";
import { StudioInspector } from "./StudioInspector";
import { StudioToolbar } from "./StudioToolbar";

const LazyMainStageCanvas = dynamic<MainStageCanvasProps>(
  () => import("./MainStageCanvas").then((mod) => mod.MainStageCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center p-4">
        <div className="w-64 sm:w-96 max-w-full aspect-square bg-surface-container border border-surface-variant rounded-lg animate-pulse motion-reduce:animate-none" />
      </div>
    ),
  }
);

// Admin only: the sample builder (piece-shaped stage, images, export, save into the shop).
// Loaded on demand, so the public Studio never downloads it.
const LazySampleStudio = dynamic<SampleStudioProps>(
  () => import("./sample/SampleStudio").then((mod) => mod.SampleStudio),
  { ssr: false }
);

/** `useSyncExternalStore` needs a subscribe function; nothing ever changes here. */
function subscribeToNothing(): () => void {
  return () => {};
}

export interface StudioWorkspaceProps {
  isAdmin?: boolean;
  /** Admin Studio only: divisions, subcategories and products for "Save as sample". */
  sampleCatalog?: SampleCatalog;
  /** Admin Studio only: the customer request it was opened from. */
  requestContext?: ToolRequestContext | null;
  products?: ProductMock[];
  availableFonts?: StudioFontOption[];
  galleryRemix?: GalleryRemixContext | null;
  initialCandidates?: CulturalCandidate[];
  shouldSyncSessionUrl?: boolean;
  sessionId?: string;
  initialText?: string;
  initialTradition?: ScriptCategory;
  initialTreatment?: WordTreatment;
  initialComposition?: DesignComposition | null;
  initialLocked?: boolean;
}

function StudioWorkspaceContainer({
  isAdmin,
  sampleCatalog,
  requestContext = null,
  products,
  availableFonts,
  galleryRemix,
  initialCandidates,
  shouldSyncSessionUrl,
  initialSessionId,
  initialTradition,
  resolvedStartingText,
  initialCalTransform,
  initialSealTransform,
}: {
  isAdmin: boolean;
  sampleCatalog?: SampleCatalog;
  /** Admin Studio only: the customer request it was opened from. */
  requestContext?: ToolRequestContext | null;
  products: ProductMock[];
  availableFonts: readonly StudioFontOption[];
  galleryRemix: GalleryRemixContext | null;
  initialCandidates?: CulturalCandidate[];
  shouldSyncSessionUrl: boolean;
  initialSessionId?: string;
  initialTradition: ScriptCategory;
  resolvedStartingText: string;
  initialCalTransform?: DesignComposition["transform"];
  initialSealTransform?: DesignComposition["transform"];
}) {
  const router = useRouter();
  const [state, setState] = useStudioStore();
  const [mobileCanvasExpanded, setMobileCanvasExpanded] = useState(false);
  const canvasRef = useRef<MainStageCanvasRef>(null);
  // The sample builder exists for administrators only; the public Studio never shows it.
  const sampleAvailable = isAdmin && sampleCatalog !== undefined;
  const [sampleMode, setSampleMode] = useState(sampleAvailable);
  const sampleActive = sampleAvailable && sampleMode;
  const sampleDirtyRef = useRef(false);
  const sampleStageRef = useRef<SampleStageRef | null>(null);

  const {
    renderedText,
    culturalInsight,
    candidates,
    selectedCandidate,
    isAnalyzing,
  } = useStudioAnalysis(state.inputText, state.tradition, state.treatment, {
    activeSessionId: state.activeSessionId,
    creationMode: state.creationMode,
    selectedInterpretationId: state.selectedInterpretationId,
    initialCandidates,
  });

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === state.selectedProductId) || products[0],
    [products, state.selectedProductId]
  );

  const effectiveVariant = useMemo(() => {
    const variants = selectedProduct?.variants;
    if (!variants || variants.length === 0) return undefined;
    if (state.selectedVariantId) {
      const matched = variants.find((v) => v.id === state.selectedVariantId);
      if (matched) return matched;
    }
    return variants[0];
  }, [selectedProduct, state.selectedVariantId]);

  const effectiveVariantId = effectiveVariant?.id;

  const activeFontOption = useMemo(
    () => availableFonts.find((f) => isSameStudioFont(state.fontFamily, f)),
    [availableFonts, state.fontFamily]
  );

  const contrastAdvice = useMemo(
    () =>
      state.fulfillmentFormat === "PHYSICAL" && selectedProduct
        ? detectGarmentInkContrastIssue(effectiveVariant?.color, state.inkColor)
        : null,
    [
      effectiveVariant?.color,
      selectedProduct,
      state.fulfillmentFormat,
      state.inkColor,
    ]
  );

  const liveQuote = useMemo(
    () =>
      computeStudioLiveQuote({
        fulfillmentFormat: state.fulfillmentFormat,
        selectedProduct,
        selectedVariant: effectiveVariant,
        placement: state.placement,
      }),
    [
      effectiveVariant,
      selectedProduct,
      state.fulfillmentFormat,
      state.placement,
    ]
  );

  const { handleSaveComposition, handleAddToCart } = useStudioActions({
    state,
    setState,
    canvasRef,
    renderedText,
    effectiveVariantId,
    selectedProductName: selectedProduct?.name,
  });

  useEffect(() => {
    let cancelled = false;
    ensureStudioSessionAction({
      ...(initialSessionId ? { sessionId: initialSessionId } : {}),
      // No phrase (opened from a customer request): the session is made without one.
      ...(resolvedStartingText.trim() ? { inputText: resolvedStartingText.slice(0, 200) } : {}),
      culturalStyle: initialTradition,
    })
      .then((res) => {
        if (cancelled || !res.ok || !res.sessionId) return;
        setState({ activeSessionId: res.sessionId, isLocked: res.locked });
        if (shouldSyncSessionUrl && typeof window !== "undefined") {
          const search = window.location.search || "";
          router.replace(`/create/${res.sessionId}${search}`, {
            scroll: false,
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    initialSessionId,
    initialTradition,
    resolvedStartingText,
    router,
    setState,
    shouldSyncSessionUrl,
  ]);

  const handleTraditionChange = useCallback(
    (nextTradition: ScriptCategory) => {
      const nextFontFamily = resolveTraditionFontPairing(
        nextTradition,
        state.fontFamily,
        availableFonts
      );
      setState({
        tradition: nextTradition,
        fontFamily: nextFontFamily,
        selectedInterpretationId: null,
      });
    },
    [availableFonts, setState, state.fontFamily]
  );

  const handleStepChange = useCallback(
    (nextStep: StudioStep) => {
      setState((prev) => ({
        activeStep: nextStep,
        ...(nextStep === "PRODUCT" &&
        prev.fulfillmentFormat === "PHYSICAL" &&
        products.length > 0
          ? { viewMode: "MOCKUP" as const }
          : {}),
      }));
      setMobileCanvasExpanded(nextStep === "PRODUCT");
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [products.length, setState]
  );

  // Strictly memoized calligraphy SVG for Fabric stage (TB-CALLI-005)
  const artworkSvgString = useMemo(
    () =>
      generateInstantSvgString({
        text: renderedText,
        tradition: state.tradition,
        fontFamily: state.fontFamily,
        layout: state.layoutMode,
        strokePreset: state.strokePreset,
        variationType: state.variationType,
        inkColor: DEFAULT_INK_HEX,
        hasSeal: false,
      }),
    [
      renderedText,
      state.tradition,
      state.fontFamily,
      state.layoutMode,
      state.strokePreset,
      state.variationType,
    ]
  );

  // The same brush text, in the chosen ink and with the seal, for the admin sample stage.
  // Built only for the admin sample builder (the public Studio does no extra work), and empty
  // when no text is typed: the builder then draws no lettering, not a placeholder.
  const sampleHasText = sampleActive && state.inputText.trim() !== "";
  const sampleArtworkSvg = useMemo(
    () =>
      !sampleHasText
        ? ""
        : generateInstantSvgString({
        text: renderedText,
        tradition: state.tradition,
        fontFamily: state.fontFamily,
        layout: state.layoutMode,
        strokePreset: state.strokePreset,
        variationType: state.variationType,
        inkColor: state.inkColor,
        hasSeal: state.hasSeal,
        sealText: state.sealText,
        sealFontFamily: state.sealFontFamily,
      }),
    [
      sampleHasText,
      renderedText,
      state.tradition,
      state.fontFamily,
      state.layoutMode,
      state.strokePreset,
      state.variationType,
      state.inkColor,
      state.hasSeal,
      state.sealText,
      state.sealFontFamily,
    ]
  );

  const artworkSvgDataUri = useMemo(
    () => `data:image/svg+xml;base64,${safeBase64Encode(artworkSvgString)}`,
    [artworkSvgString]
  );

  // The preview SVG embeds font addresses made absolute with the browser's origin, so the
  // server and the browser produce different text for it. Draw it in the browser only;
  // otherwise React reports a hydration mismatch on this image.
  const isBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );

  // Live lightweight preview SVG for the compact mobile preview ribbon (reflects real ink + seal)
  const mobilePreviewSvgUri = useMemo(() => {
    const svg = generateInstantSvgString({
      text: renderedText,
      tradition: state.tradition,
      fontFamily: state.fontFamily,
      layout: state.layoutMode,
      strokePreset: state.strokePreset,
      variationType: state.variationType,
      inkColor: state.inkColor,
      hasSeal: state.hasSeal,
      sealText: state.sealText,
      sealFontFamily: state.sealFontFamily,
    });
    return `data:image/svg+xml;base64,${safeBase64Encode(svg)}`;
  }, [
    renderedText,
    state.tradition,
    state.fontFamily,
    state.layoutMode,
    state.strokePreset,
    state.variationType,
    state.inkColor,
    state.hasSeal,
    state.sealText,
    state.sealFontFamily,
  ]);

  const mockupImage =
    effectiveVariant?.mockupImageUrl ||
    selectedProduct?.imageUrl ||
    "/mockups/blank_hoodie.jpg";

  const backgroundAssetUrl = state.backgroundAssetId
    ? `/api/uploads/background?assetId=${encodeURIComponent(state.backgroundAssetId)}`
    : undefined;

  const showFullStageOnMobile = mobileCanvasExpanded;
  const scriptLang = resolveScriptLang(state.tradition);

  return (
    <div
      className={
        isAdmin
          ? "flex flex-col lg:grid lg:grid-cols-[1fr_430px] min-h-dvh lg:h-dvh w-full bg-background font-body-md text-on-background lg:overflow-hidden"
          : "flex flex-col lg:grid lg:grid-cols-[1fr_430px] min-h-[calc(100dvh-57px)] lg:h-[calc(100dvh-73px)] lg:min-h-[560px] w-full bg-background font-body-md text-on-background lg:overflow-hidden"
      }
    >
      {/* Mobile Compact Live Preview Ribbon (Always accessible at top on mobile — prevents cramped scroll keyhole) */}
      <div
        role="region"
        aria-label="Live calligraphy preview"
        className="lg:hidden sticky top-[57px] z-20 bg-surface-container-lowest/95 backdrop-blur-md border-b border-surface-variant px-4 py-2 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-lg bg-background border border-surface-variant p-1 flex items-center justify-center shrink-0 overflow-hidden relative">
            {isBrowser ? (
              <Image
                src={mobilePreviewSvgUri}
                alt={renderedText}
                width={48}
                height={48}
                unoptimized
                className="w-full h-full object-contain"
              />
            ) : null}
          </div>
          <div className="min-w-0">
            <p
              lang={scriptLang}
              className="font-headline-sm text-base text-primary truncate leading-tight"
            >
              {culturalInsight.renderedText}
            </p>
            <p className="font-body-md text-xs text-on-surface-variant truncate mt-0.5">
              {culturalInsight.romanization ||
                culturalInsight.meaning ||
                culturalInsight.typeLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMobileCanvasExpanded((prev) => !prev)}
          aria-expanded={showFullStageOnMobile}
          className="shrink-0 min-h-11 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-low text-on-background font-label-caps text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
        >
          <span>{showFullStageOnMobile ? "Hide Stage" : "Canvas"}</span>
          {showFullStageOnMobile ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Main Interactive Stage (Always visible on Desktop; full unclipped square card on Mobile Step 3 or when expanded) */}
      <div
        className={`${
          showFullStageOnMobile || sampleActive ? "flex" : "hidden lg:flex"
        } relative flex-col bg-background w-full lg:h-full border-b lg:border-b-0 border-surface-variant shrink-0 lg:overflow-hidden`}
      >
        {sampleAvailable && (
          <div
            role="group"
            aria-label="Stage"
            className="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-surface-variant bg-surface-container-low"
          >
            <span className="font-label-caps text-[10px] uppercase tracking-wide text-on-surface-variant">
              Stage
            </span>
            <button
              type="button"
              aria-pressed={sampleMode}
              onClick={() => setSampleMode(true)}
              className={`min-h-11 px-3 rounded-lg border font-label-caps text-[10px] uppercase tracking-wide cursor-pointer ${
                sampleMode
                  ? "bg-primary text-on-primary border-primary"
                  : "bg-surface-container-lowest text-on-background border-outline-variant"
              }`}
            >
              Sample builder (images)
            </button>
            <button
              type="button"
              aria-pressed={!sampleMode}
              onClick={() => {
                // Leaving the builder takes its images off the stage: ask first.
                if (
                  sampleMode &&
                  sampleDirtyRef.current &&
                  !window.confirm(
                    "This sample has not been saved. Switching to the classic stage removes its images. Switch anyway?"
                  )
                ) {
                  return;
                }
                sampleDirtyRef.current = false;
                setSampleMode(false);
              }}
              className={`min-h-11 px-3 rounded-lg border font-label-caps text-[10px] uppercase tracking-wide cursor-pointer ${
                !sampleMode
                  ? "bg-primary text-on-primary border-primary"
                  : "bg-surface-container-lowest text-on-background border-outline-variant"
              }`}
            >
              Classic stage
            </button>
          </div>
        )}

        <StudioToolbar
          isLocked={state.isLocked}
          viewMode={state.viewMode}
          onChangeViewMode={(viewMode) => setState({ viewMode })}
          layoutMode={state.layoutMode}
          onChangeLayoutMode={(layoutMode: StudioLayoutMode) =>
            setState({ layoutMode })
          }
          onZoomIn={() =>
            sampleActive
              ? sampleStageRef.current?.scaleBy(1.14)
              : canvasRef.current?.nudgeArtworkScale(1.14)
          }
          onZoomOut={() =>
            sampleActive
              ? sampleStageRef.current?.scaleBy(0.88)
              : canvasRef.current?.nudgeArtworkScale(0.88)
          }
          onRotate={() =>
            sampleActive ? sampleStageRef.current?.rotateBy(90) : canvasRef.current?.rotateArtwork(90)
          }
          onResetTransform={() =>
            sampleActive ? sampleStageRef.current?.resetArtwork() : canvasRef.current?.resetTransforms()
          }
        />

        <div
          aria-live="polite"
          className="absolute top-14 left-3 right-3 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 z-20 flex flex-col gap-2 max-w-md pointer-events-none"
        >
          {state.isLocked && (
            <div className="pointer-events-auto bg-surface-container-lowest border border-surface-variant rounded-lg px-4 py-2.5 flex items-center gap-2 text-xs text-on-background">
              <Lock
                className="w-4 h-4 text-secondary shrink-0"
                aria-hidden="true"
              />
              <span>
                This composition is locked because an order has been created from this session.
              </span>
            </div>
          )}

          {state.statusBanner && (
            <div
              className={`pointer-events-auto px-4 py-2.5 rounded-lg border flex items-center justify-between gap-3 text-xs ${
                state.statusBanner.tone === "error"
                  ? "bg-error-container text-on-error-container border-error"
                  : "bg-surface-container-lowest text-on-background border-primary"
              }`}
            >
              <div className="flex items-center gap-2">
                {state.statusBanner.tone === "error" ? (
                  <AlertCircle
                    className="w-4 h-4 text-error shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="w-4 h-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>{state.statusBanner.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setState({ statusBanner: null })}
                className="underline font-label-caps uppercase text-[10px] cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {sampleActive && sampleCatalog ? (
          <div className="w-full min-h-[75vh] lg:min-h-0 lg:flex-1 overflow-hidden">
            <LazySampleStudio
              artworkSvg={sampleArtworkSvg}
              lettering={{
                text: sampleHasText ? renderedText : "",
                fontFamily: state.fontFamily,
                sealOn: state.hasSeal,
                sealText: state.sealText,
                sealFontFamily: state.sealFontFamily,
              }}
              onDirtyChange={(dirty) => {
                sampleDirtyRef.current = dirty;
              }}
              catalog={sampleCatalog}
              requestContext={isAdmin ? requestContext : null}
              onUseWording={(inputText) => setState({ inputText, selectedInterpretationId: null })}
              stageRef={sampleStageRef}
              onStartAnother={() => setState({ inputText: "", selectedInterpretationId: null })}
            />
          </div>
        ) : (
        <div className="w-full aspect-square max-h-[380px] lg:max-h-none lg:aspect-auto lg:flex-1 lg:min-h-0 overflow-hidden">
          <LazyMainStageCanvas
            stageRef={canvasRef}
            viewMode={state.viewMode}
            artworkSvgUrl={artworkSvgDataUri}
            fontFamily={state.fontFamily}
            inkColor={state.inkColor}
            productImageUrl={
              state.viewMode === "MOCKUP" ? mockupImage : undefined
            }
            backgroundAssetUrl={backgroundAssetUrl}
            backgroundFillMode={state.backgroundFillMode}
            hasSeal={state.hasSeal}
            sealStyle="IMPERIAL_RED"
            sealColor={SEAL_VERMILION_HEX}
            sealText={state.sealText}
            sealFontFamily={state.sealFontFamily}
            initialArtworkTransform={initialCalTransform}
            initialSealTransform={initialSealTransform}
            locked={state.isLocked}
          />
        </div>
        )}

        <div className="hidden lg:block">
          <CulturalMeaningBar
            insight={culturalInsight}
            tradition={state.tradition}
            isAnalyzing={isAnalyzing}
            activeStep={state.activeStep}
            onJumpToMeaning={() => handleStepChange("MEANING")}
          />
        </div>
      </div>

      {/* Unified Inspector + Sticky Quote Bar */}
      <div className="flex-1 lg:min-h-0 lg:h-full relative z-10 w-full">
        <StudioInspector
          isAdmin={isAdmin}
          locked={state.isLocked}
          activeStep={state.activeStep}
          onChangeStep={handleStepChange}
          galleryRemix={galleryRemix}
          creationMode={state.creationMode}
          onChangeCreationMode={(creationMode) => setState({ creationMode })}
          inputText={state.inputText}
          setInputText={(inputText) =>
            setState({ inputText, selectedInterpretationId: null })
          }
          renderedText={renderedText}
          tradition={state.tradition}
          setTradition={handleTraditionChange}
          treatment={state.treatment}
          setTreatment={(treatment) =>
            setState({ treatment, selectedInterpretationId: null })
          }
          candidates={candidates}
          selectedCandidate={selectedCandidate}
          onSelectCandidate={(selectedInterpretationId) =>
            setState({ selectedInterpretationId })
          }
          isAnalyzing={isAnalyzing}
          availableFonts={availableFonts}
          activeFontOption={activeFontOption}
          fontFamily={state.fontFamily}
          setFontFamily={(fontFamily) => setState({ fontFamily })}
          strokePreset={state.strokePreset}
          variationType={state.variationType}
          onSelectExpression={(strokePreset, variationType) =>
            setState({ strokePreset, variationType })
          }
          layoutMode={state.layoutMode}
          onChangeLayoutMode={(layoutMode) => setState({ layoutMode })}
          inkColor={state.inkColor}
          setInkColor={(inkColor) => setState({ inkColor })}
          contrastAdvice={contrastAdvice}
          hasSeal={state.hasSeal}
          setHasSeal={(hasSeal) => setState({ hasSeal })}
          sealText={state.sealText}
          setSealText={(sealText) => setState({ sealText })}
          sealFontFamily={state.sealFontFamily}
          setSealFontFamily={(sealFontFamily) => setState({ sealFontFamily })}
          backgroundAssetId={state.backgroundAssetId}
          backgroundFillMode={state.backgroundFillMode}
          onChangeBackgroundAsset={(backgroundAssetId) =>
            setState({ backgroundAssetId })
          }
          onChangeBackgroundFillMode={(backgroundFillMode) =>
            setState({ backgroundFillMode })
          }
          fulfillmentFormat={state.fulfillmentFormat}
          onChangeFulfillmentFormat={(fulfillmentFormat) =>
            setState((prev) => ({
              fulfillmentFormat,
              viewMode:
                fulfillmentFormat === "DIGITAL"
                  ? "RAW_ART"
                  : products.length > 0
                    ? "MOCKUP"
                    : prev.viewMode,
            }))
          }
          products={products}
          selectedProduct={selectedProduct}
          selectedVariantId={effectiveVariantId}
          onSelectProductId={(selectedProductId) => {
            const nextProd = products.find((p) => p.id === selectedProductId);
            setState({
              selectedProductId,
              selectedVariantId: nextProd?.variants?.[0]?.id,
              viewMode: "MOCKUP",
            });
          }}
          onSelectVariant={(selectedVariantId) =>
            setState({ selectedVariantId, viewMode: "MOCKUP" })
          }
          onSelectProduct={() => setState({ isProductModalOpen: true })}
          placement={state.placement}
          setPlacement={(placement) => setState({ placement })}
          quote={liveQuote}
          isSaving={state.isSaving}
          onSave={handleSaveComposition}
          isAddingToCart={state.isAddingToCart}
          onPrimaryPurchaseAction={handleAddToCart}
          cartConfirmation={state.cartConfirmation}
          onDismissCartConfirmation={() => setState({ cartConfirmation: null })}
          onApplyInspiration={(preset) => {
            const pairedFont = resolveTraditionFontPairing(
              preset.tradition,
              state.fontFamily,
              availableFonts
            );
            setState({
              inputText: preset.text,
              tradition: preset.tradition,
              treatment: preset.treatment,
              creationMode: preset.mode,
              fontFamily: pairedFont,
              selectedInterpretationId: null,
            });
          }}
        />
      </div>

      <ProductSelectionModal
        isOpen={state.isProductModalOpen}
        onClose={() => setState({ isProductModalOpen: false })}
        selectedProductId={state.selectedProductId}
        onSelect={(selectedProductId) => {
          const nextProd = products.find((p) => p.id === selectedProductId);
          setState({
            selectedProductId,
            selectedVariantId: nextProd?.variants?.[0]?.id,
            viewMode: "MOCKUP",
          });
        }}
        products={products}
      />
    </div>
  );
}

export function StudioWorkspace({
  isAdmin = false,
  sampleCatalog,
  requestContext = null,
  products = [],
  availableFonts,
  galleryRemix = null,
  initialCandidates,
  shouldSyncSessionUrl = false,
  sessionId: initialSessionId,
  initialText,
  initialTradition,
  initialTreatment = "KEEP_ORIGINAL",
  initialComposition = null,
  initialLocked = false,
}: StudioWorkspaceProps) {
  const effectiveFonts =
    availableFonts && availableFonts.length > 0
      ? availableFonts
      : DEFAULT_STUDIO_FONT_OPTIONS;

  const initialCalLayer = initialComposition?.layers.find(
    (l) => l.type === "calligraphy"
  );
  const initialSealLayer = initialComposition?.layers.find(
    (l) => l.type === "seal"
  );
  const initialBgAssetLayer = initialComposition?.layers.find(
    (l) => l.type === "asset"
  );

  const resolvedTradition: ScriptCategory =
    initialTradition ?? galleryRemix?.tradition ?? "VIETNAMESE_THU_PHAP";

  // Opened from a customer request (Admin Studio only): the phrase box starts empty. The
  // sample phrase must not pass for the customer's wording, and the customer's wording is
  // never typed in for the admin: a phrase in the box is sent to the text check, which stores
  // it outside the custom-order tables. The admin presses "Use this wording" himself.
  const openedFromRequest = isAdmin && requestContext !== null;
  const resolvedStartingText = openedFromRequest
    ? ""
    : initialCalLayer?.text ||
      initialText?.trim() ||
      galleryRemix?.sourceText ||
      "Có Chí Thì Nên";

  const resolvedInitialFont =
    initialCalLayer?.fontFamily ||
    resolveTraditionFontPairing(resolvedTradition, "", effectiveFonts);

  const initialMatchedProduct = initialComposition?.productVariantId
    ? products.find((p) =>
        p.variants?.some((v) => v.id === initialComposition.productVariantId)
      )
    : galleryRemix?.matchedProductId
      ? products.find((p) => p.id === galleryRemix.matchedProductId)
      : undefined;
  const firstProduct = initialMatchedProduct ?? products[0];

  const resolvedInitialVariantId =
    initialComposition?.productVariantId ??
    galleryRemix?.matchedVariantId ??
    firstProduct?.variants?.[0]?.id;

  const resolvedInitialLayout: StudioLayoutMode =
    initialCalLayer?.layout === "HORIZONTAL"
      ? "HORIZONTAL"
      : initialCalLayer?.layout === "EMBLEM"
        ? "EMBLEM"
        : "VERTICAL";

  const [store] = useState(() =>
    createStudioStore({
      activeSessionId: initialSessionId,
      isLocked: initialLocked,
      activeStep: "MEANING",
      creationMode: galleryRemix ? "CREATOR_ART" : "QUOTE",
      fulfillmentFormat: products.length === 0 && !isAdmin ? "DIGITAL" : "PHYSICAL",
      selectedInterpretationId: null,
      viewMode: galleryRemix ? "MOCKUP" : "RAW_ART",
      layoutMode: resolvedInitialLayout,
      inputText: resolvedStartingText,
      tradition: resolvedTradition,
      treatment: initialTreatment,
      strokePreset: "FLOWING_INK",
      variationType: "04_EXPRESSIVE",
      fontFamily: resolvedInitialFont,
      inkColor:
        initialCalLayer?.colorHex || initialComposition?.color || DEFAULT_INK_HEX,
      hasSeal: initialComposition ? Boolean(initialSealLayer) : true,
      sealText: initialSealLayer?.sealText || "印",
      sealFontFamily: initialSealLayer?.fontFamily || DEFAULT_SEAL_FONT_FAMILY,
      backgroundAssetId: initialBgAssetLayer?.assetId ?? null,
      backgroundFillMode: initialBgAssetLayer?.fillMode ?? "contain",
      placement: initialComposition?.placement || "front",
      selectedProductId: firstProduct?.id,
      selectedVariantId: resolvedInitialVariantId,
      isProductModalOpen: false,
      isSaving: false,
      isAddingToCart: false,
      statusBanner: null,
      cartConfirmation: null,
    })
  );

  return (
    <StudioStoreContext.Provider value={store}>
      <StudioWorkspaceContainer
        isAdmin={isAdmin}
        sampleCatalog={isAdmin ? sampleCatalog : undefined}
        requestContext={isAdmin ? requestContext : null}
        products={products}
        availableFonts={effectiveFonts}
        galleryRemix={galleryRemix}
        initialCandidates={initialCandidates}
        shouldSyncSessionUrl={shouldSyncSessionUrl}
        initialSessionId={initialSessionId}
        initialTradition={resolvedTradition}
        resolvedStartingText={resolvedStartingText}
        initialCalTransform={initialCalLayer?.transform}
        initialSealTransform={initialSealLayer?.transform}
      />
    </StudioStoreContext.Provider>
  );
}
