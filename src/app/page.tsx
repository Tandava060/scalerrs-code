"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileTextIcon } from "lucide-react";
import { toast } from "sonner";
import { ArticleInput } from "@/components/article-input";
import { ArticlePreview, type ArticlePreviewHandle } from "@/components/article-preview";
import { QualityPanel } from "@/components/quality-panel";
import { MetaEditor } from "@/components/meta-editor";
import { AssetPanel } from "@/components/asset-panel";
import { PublishPanel } from "@/components/publish-panel";
import { analyzeArticleHtml } from "@/lib/parser";
import { runQualityChecks } from "@/lib/quality-checks";
import type {
  ArticleImage,
  ParseResponse,
  ParsedArticle,
  QualityAnchor,
  QualityCheck,
  QualityFix,
  QualityReport,
} from "@/lib/types";

const RECHECK_DEBOUNCE_MS = 500;
const FLASH_MS = 1600;

export default function Home() {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ParseResponse | null>(null);
  const [meta, setMeta] = useState<{
    articleTitle: string;
    metaTitle: string;
    metaDescription: string;
  } | null>(null);
  const [editedHtml, setEditedHtml] = useState<string>("");
  const [liveQuality, setLiveQuality] = useState<QualityReport | null>(null);
  const [liveArticle, setLiveArticle] = useState<ParsedArticle | null>(null);
  const [isRechecking, setIsRechecking] = useState(false);
  const [flashImageAnchor, setFlashImageAnchor] = useState<string | null>(null);
  const recheckTimer = useRef<number | null>(null);
  const flashTimer = useRef<number | null>(null);
  const previewRef = useRef<ArticlePreviewHandle | null>(null);
  const assetPanelRef = useRef<HTMLDivElement | null>(null);

  const probeIndex = useMemo(() => {
    const map = new Map<string, ArticleImage["isPubliclyAccessible"]>();
    for (const img of data?.article.images ?? []) {
      if (img.driveFileId) map.set(img.driveFileId, img.isPubliclyAccessible);
    }
    return map;
  }, [data]);

  async function handleParse(url: string) {
    setLoading(true);
    setData(null);
    setMeta(null);
    setEditedHtml("");
    setLiveQuality(null);
    setLiveArticle(null);
    setFlashImageAnchor(null);
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const json = (await res.json()) as ParseResponse | { error: string };
      if (!res.ok || "error" in json) {
        const errMsg = "error" in json ? json.error : "Failed to parse article";
        toast.error(errMsg);
        return;
      }
      setData(json);
      setEditedHtml(json.article.cleanHtml);
      setLiveArticle(json.article);
      setLiveQuality(json.quality);
      setMeta({
        articleTitle: json.meta.articleTitle,
        metaTitle: json.meta.metaTitle,
        metaDescription: json.meta.metaDescription,
      });
      const issues = json.quality.failures + json.quality.warnings;
      toast.success("Article parsed", {
        description:
          issues === 0
            ? "All checks passed."
            : `${json.quality.failures} fail${json.quality.failures === 1 ? "" : "s"}, ${json.quality.warnings} warn${json.quality.warnings === 1 ? "" : "s"}`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  const runLiveCheck = useCallback(
    (html: string) => {
      if (!data) return;
      const analysis = analyzeArticleHtml(html);
      const mergedImages: ArticleImage[] = analysis.images.map((img) => {
        if (!img.driveFileId) return img;
        const probed = probeIndex.get(img.driveFileId);
        return probed !== undefined ? { ...img, isPubliclyAccessible: probed } : img;
      });
      const nextArticle: ParsedArticle = {
        ...data.article,
        cleanHtml: html,
        plainText: analysis.plainText,
        wordCount: analysis.wordCount,
        headings: analysis.headings,
        images: mergedImages,
        links: analysis.links,
        productLinks: analysis.productLinks,
        driveLinks: analysis.driveLinks,
      };
      const recomputed = runQualityChecks(nextArticle);
      // Carry forward the AI checks from the initial parse — we don't re-run
      // the LLM on every keystroke. They may go stale; we'll mark them so the
      // editor knows to re-parse if they want fresh AI feedback.
      const aiChecks = data.quality.checks.filter((c) => c.source === "ai");
      const finalQuality = aiChecks.length
        ? mergeAiIntoBaseline(recomputed, aiChecks)
        : recomputed;
      setLiveArticle(nextArticle);
      setLiveQuality(finalQuality);
      setIsRechecking(false);
    },
    [data, probeIndex]
  );

  const scheduleRecheck = useCallback(
    (html: string) => {
      if (recheckTimer.current) window.clearTimeout(recheckTimer.current);
      setIsRechecking(true);
      recheckTimer.current = window.setTimeout(() => runLiveCheck(html), RECHECK_DEBOUNCE_MS);
    },
    [runLiveCheck]
  );

  const handleEdit = useCallback(
    (html: string) => {
      setEditedHtml(html);
      if (!data || html === data.article.cleanHtml) {
        if (data && html === data.article.cleanHtml) {
          setLiveArticle(data.article);
          setLiveQuality(data.quality);
        }
        return;
      }
      scheduleRecheck(html);
    },
    [data, scheduleRecheck]
  );

  const handleResetHtml = useCallback(() => {
    if (!data) return;
    if (recheckTimer.current) window.clearTimeout(recheckTimer.current);
    setEditedHtml(data.article.cleanHtml);
    setLiveArticle(data.article);
    setLiveQuality(data.quality);
    setIsRechecking(false);
  }, [data]);

  // ----- Click-to-jump from quality checks -----

  const triggerFlash = useCallback((anchorId: string) => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    setFlashImageAnchor(anchorId);
    flashTimer.current = window.setTimeout(() => setFlashImageAnchor(null), FLASH_MS);
  }, []);

  const handleJump = useCallback(
    (anchor: QualityAnchor) => {
      if (!previewRef.current) return;
      switch (anchor.kind) {
        case "selector": {
          const ok = previewRef.current.scrollToSelector(anchor.selector);
          if (!ok) toast.info("Couldn't locate that element in the preview.");
          break;
        }
        case "preview-top":
          previewRef.current.scrollToEdge("top");
          break;
        case "preview-bottom":
          previewRef.current.scrollToEdge("bottom");
          break;
        case "image": {
          const image = liveArticle?.images?.[anchor.index];
          // Try the editor preview first (we have data-drive-id + #anchor)
          let jumped = false;
          if (image?.anchorId) {
            jumped = previewRef.current.scrollToSelector(`#${cssEscape(image.anchorId)}`);
          }
          if (!jumped && image?.driveFileId) {
            jumped = previewRef.current.scrollToSelector(
              `[data-drive-id="${cssEscape(image.driveFileId)}"]`
            );
          }
          if (!jumped) {
            // Fall back to highlighting in the asset panel
            assetPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          if (image?.anchorId) triggerFlash(image.anchorId);
          break;
        }
        case "asset-panel":
          assetPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          break;
        case "headingByText": {
          previewRef.current.scrollToHeadingByText(anchor.text);
          break;
        }
        case "linkByHref": {
          previewRef.current.scrollToSelector(`a[href="${cssEscape(anchor.href)}"]`);
          break;
        }
      }
    },
    [liveArticle, triggerFlash]
  );

  // ----- Quick-fix actions wired up from the quality panel -----

  const handleFix = useCallback(
    (fix: QualityFix) => {
      if (!data) return;
      const current = previewRef.current?.getHtml() ?? editedHtml;

      if (fix.kind === "demote-h1") {
        const next = demoteNthH1(current, fix.h1Index);
        if (next === current) {
          toast.info("Couldn't find that H1 in the editable preview.");
          return;
        }
        setEditedHtml(next);
        scheduleRecheck(next);
        toast.success("H1 demoted to H2");
        return;
      }

      if (fix.kind === "remove-link") {
        const next = unwrapLinkInHtml(current, fix.href);
        if (next === current) {
          toast.info("Link wasn't found in the editable preview.");
          return;
        }
        setEditedHtml(next);
        scheduleRecheck(next);
        toast.success("Link removed");
        return;
      }

      if (fix.kind === "edit-link") {
        // newHref is collected inline by the quality panel — if it's missing
        // (or unchanged) there's nothing to do.
        const target = fix.newHref?.trim();
        if (!target || target === fix.href) return;
        const next = replaceLinkHrefInHtml(current, fix.href, target);
        if (next === current) {
          toast.info("Link wasn't found in the editable preview.");
          return;
        }
        setEditedHtml(next);
        scheduleRecheck(next);
        toast.success("Link URL updated");
        return;
      }

      // Image fix kinds — look the image up in the live article then run the
      // same HTML-mutation helpers the asset panel uses.
      if (fix.kind === "image-edit-url" || fix.kind === "image-remove") {
        const image = lookupImage(liveArticle ?? data.article, fix);
        if (!image) {
          toast.info("Image wasn't found in the article anymore.");
          return;
        }
        if (fix.kind === "image-edit-url") {
          const target = fix.newSrc?.trim();
          if (!target || target === fix.currentSrc) return;
          const next = replaceImageUrlInHtml(current, image, target);
          if (next === current) {
            toast.info("Couldn't find that image in the editable preview.");
            return;
          }
          setEditedHtml(next);
          scheduleRecheck(next);
          toast.success("Image URL updated");
          return;
        }
        // image-remove
        const next = removeImageFromHtml(current, image);
        if (next === current) {
          toast.info("Image wasn't found in the editable preview.");
          return;
        }
        setEditedHtml(next);
        scheduleRecheck(next);
        toast.success("Image removed from article");
        return;
      }
      // image-open-drive is handled inside QualityPanel (window.open) and
      // never reaches this dispatcher.
    },
    [data, liveArticle, editedHtml, scheduleRecheck]
  );

  // ----- Image actions -----

  const handleRemoveImage = useCallback(
    (image: ArticleImage) => {
      if (!data) return;
      const current = previewRef.current?.getHtml() ?? editedHtml;
      const next = removeImageFromHtml(current, image);
      if (next === current) {
        toast.info("Image wasn't found in the editable preview.");
        return;
      }
      setEditedHtml(next);
      scheduleRecheck(next);
      toast.success("Image removed from article");
    },
    [data, editedHtml, scheduleRecheck]
  );

  const handleLocateImage = useCallback(
    (image: ArticleImage) => {
      if (!previewRef.current) return;
      let jumped = false;
      if (image.anchorId) {
        jumped = previewRef.current.scrollToSelector(`#${cssEscape(image.anchorId)}`);
      }
      if (!jumped && image.driveFileId) {
        jumped = previewRef.current.scrollToSelector(
          `[data-drive-id="${cssEscape(image.driveFileId)}"]`
        );
      }
      if (!jumped) toast.info("Image isn't in the article body anymore.");
    },
    []
  );

  const handleChangeImageUrl = useCallback(
    (image: ArticleImage, newUrl: string) => {
      if (!data) return;
      const current = previewRef.current?.getHtml() ?? editedHtml;
      const next = replaceImageUrlInHtml(current, image, newUrl);
      if (next === current) {
        toast.info("Couldn't find that image in the editable preview.");
        return;
      }
      setEditedHtml(next);
      scheduleRecheck(next);
      toast.success("Image URL updated");
    },
    [data, editedHtml, scheduleRecheck]
  );

  useEffect(() => {
    return () => {
      if (recheckTimer.current) window.clearTimeout(recheckTimer.current);
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
    };
  }, []);

  const displayArticle = liveArticle ?? data?.article ?? null;
  const displayQuality = liveQuality ?? data?.quality ?? null;

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
        <ArticleInput loading={loading} onSubmit={handleParse} />

        {!data && !loading && <EmptyState />}

        {data && meta && displayArticle && displayQuality && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-4">
              <ArticlePreview
                ref={previewRef}
                article={data.article}
                editedHtml={editedHtml}
                onEdit={handleEdit}
                onReset={handleResetHtml}
                isRechecking={isRechecking}
              />
            </div>
            <div className="flex flex-col gap-4">
              <QualityPanel
                quality={displayQuality}
                onJump={handleJump}
                onFix={handleFix}
              />
              <MetaEditor
                {...meta}
                source={data.meta.source}
                onChange={setMeta}
              />
              <div ref={assetPanelRef}>
                <AssetPanel
                  images={displayArticle.images}
                  productLinks={displayArticle.productLinks}
                  allLinks={displayArticle.links}
                  flashImageId={flashImageAnchor}
                  onRemoveImage={handleRemoveImage}
                  onLocateImage={handleLocateImage}
                  onChangeImageUrl={handleChangeImageUrl}
                />
              </div>
              <PublishPanel
                quality={displayQuality}
                articleTitle={meta.articleTitle}
                metaTitle={meta.metaTitle}
                metaDescription={meta.metaDescription}
                articleHtml={editedHtml || data.article.cleanHtml}
              />
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

function lookupImage(
  article: ParsedArticle,
  ref: { driveFileId: string | null; imageIndex: number }
): ArticleImage | undefined {
  if (ref.driveFileId) {
    const byDrive = article.images.find((i) => i.driveFileId === ref.driveFileId);
    if (byDrive) return byDrive;
  }
  return article.images[ref.imageIndex];
}

// Rewrite the Nth <h1> (0-based, document order) into an <h2>. Preserves the
// element's children + attributes other than the tag name.
function demoteNthH1(html: string, index: number): string {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.querySelector("div");
  if (!root) return html;
  const h1s = root.querySelectorAll("h1");
  const target = h1s[index];
  if (!target) return html;
  const h2 = doc.createElement("h2");
  // Copy attributes
  for (const attr of Array.from(target.attributes)) {
    h2.setAttribute(attr.name, attr.value);
  }
  // Move children
  while (target.firstChild) h2.appendChild(target.firstChild);
  target.replaceWith(h2);
  return root.innerHTML;
}

function unwrapLinkInHtml(html: string, href: string): string {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.querySelector("div");
  if (!root) return html;
  const target = root.querySelector(`a[href="${cssEscape(href)}"]`);
  if (!target) return html;
  // Replace the <a> with its own children (unwrap, keep text/markup intact).
  const parent = target.parentNode;
  if (!parent) return html;
  while (target.firstChild) parent.insertBefore(target.firstChild, target);
  parent.removeChild(target);
  return root.innerHTML;
}

function replaceLinkHrefInHtml(html: string, oldHref: string, newHref: string): string {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.querySelector("div");
  if (!root) return html;
  const matches = root.querySelectorAll(`a[href="${cssEscape(oldHref)}"]`);
  if (matches.length === 0) return html;
  for (const a of matches) a.setAttribute("href", newHref);
  return root.innerHTML;
}

function mergeAiIntoBaseline(
  baseline: QualityReport,
  aiChecks: QualityCheck[]
): QualityReport {
  const checks: QualityCheck[] = [
    ...baseline.checks.map((c) => ({ ...c, source: c.source ?? ("rule" as const) })),
    ...aiChecks,
  ];
  const passes = checks.filter((c) => c.severity === "pass").length;
  const warnings = checks.filter((c) => c.severity === "warn").length;
  const failures = checks.filter((c) => c.severity === "fail").length;
  const order: Record<QualityCheck["severity"], number> = { pass: 0, warn: 1, fail: 2 };
  const overall = checks.reduce<QualityCheck["severity"]>(
    (acc, c) => (order[c.severity] > order[acc] ? c.severity : acc),
    "pass"
  );
  return { overall, passes, warnings, failures, checks };
}

function findImageNode(root: Element, image: ArticleImage): Element | null {
  if (image.anchorId) {
    const byId = root.querySelector(`#${cssEscape(image.anchorId)}`);
    if (byId) return byId;
  }
  if (image.driveFileId) {
    const byDrive = root.querySelector(`[data-drive-id="${cssEscape(image.driveFileId)}"]`);
    if (byDrive) return byDrive;
  }
  if (image.src) {
    const bySrc = root.querySelector(
      `img[src="${cssEscape(image.src)}"], a[href="${cssEscape(image.src)}"]`
    );
    if (bySrc) return bySrc;
  }
  return null;
}

function removeImageFromHtml(html: string, image: ArticleImage): string {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.querySelector("div");
  if (!root) return html;
  const target = findImageNode(root, image);
  if (!target) return html;
  const parent = target.parentElement;
  if (
    parent &&
    parent.tagName.toLowerCase() === "p" &&
    parent.textContent?.trim() === target.textContent?.trim()
  ) {
    parent.remove();
  } else {
    target.remove();
  }
  return root.innerHTML;
}

const DRIVE_FILE_RE = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/;
const DRIVE_ID_PARAM_RE = /[?&]id=([a-zA-Z0-9_-]+)/;
const GOOGLEUSERCONTENT_RE = /lh\d\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/;

function parseDriveId(url: string): string | null {
  const m =
    url.match(DRIVE_FILE_RE) ||
    url.match(DRIVE_ID_PARAM_RE) ||
    url.match(GOOGLEUSERCONTENT_RE);
  return m ? m[1] : null;
}

function replaceImageUrlInHtml(html: string, image: ArticleImage, newUrl: string): string {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.querySelector("div");
  if (!root) return html;
  const target = findImageNode(root, image);
  if (!target) return html;

  const driveId = parseDriveId(newUrl);
  // Always end up with an <img> in the body — even if the target was an <a>,
  // upgrade it so the editor renders the image.
  const img =
    target.tagName.toLowerCase() === "img"
      ? (target as HTMLImageElement)
      : (() => {
          const replacement = doc.createElement("img");
          target.replaceWith(replacement);
          return replacement;
        })();

  if (driveId) {
    img.setAttribute("data-drive-id", driveId);
    img.setAttribute("data-drive-href", `https://drive.google.com/file/d/${driveId}/view`);
    img.setAttribute("src", `https://drive.google.com/thumbnail?id=${driveId}&sz=w800`);
  } else {
    img.removeAttribute("data-drive-id");
    img.removeAttribute("data-drive-href");
    img.setAttribute("src", newUrl);
  }
  if (image.anchorId) {
    img.setAttribute("id", image.anchorId);
  }
  if (image.alt && !img.getAttribute("alt")) {
    img.setAttribute("alt", image.alt);
  }
  return root.innerHTML;
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function Header() {
  return (
    <header className="border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <FileTextIcon className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold">Article QA</p>
            <p className="text-[11px] text-muted-foreground">
              SEO content review for ecommerce writing teams
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border bg-background/60">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-3 text-xs text-muted-foreground sm:px-6">
        <span>Drop a public Google Doc URL above to begin.</span>
        <span className="font-mono text-[11px] uppercase tracking-wider">v0.1</span>
      </div>
    </footer>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 p-10 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
        <FileTextIcon className="size-5" />
      </div>
      <div>
        <p className="text-base font-medium">No article loaded yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Paste a public Google Doc URL above to begin.
        </p>
      </div>
    </div>
  );
}
