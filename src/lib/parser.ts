import { parse, HTMLElement } from "node-html-parser";
import type {
  ArticleHeading,
  ArticleImage,
  ArticleLink,
  EmbeddedMetaSeed,
  ParsedArticle,
} from "./types";

const DOC_ID_REGEX = /\/document\/d\/([a-zA-Z0-9_-]+)/;
const DRIVE_FILE_REGEX = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/;
const DRIVE_THUMBNAIL_REGEX = /drive\.google\.com\/thumbnail\?[^"']*id=([a-zA-Z0-9_-]+)/;
const META_TITLE_PATTERN = /^\s*meta\s*title\s*:\s*(.+)$/i;
const META_DESC_PATTERN = /^\s*meta\s*description\s*:\s*(.+)$/i;
const IMAGE_ANCHOR_PREFIX = "image-";

export function extractDocId(url: string): string | null {
  const match = url.match(DOC_ID_REGEX);
  return match ? match[1] : null;
}

export function buildExportUrl(docId: string): string {
  return `https://docs.google.com/document/d/${docId}/export?format=html`;
}

export function driveThumbnailUrl(driveFileId: string, size: number = 800): string {
  return `https://drive.google.com/thumbnail?id=${driveFileId}&sz=w${size}`;
}

export function driveImageAnchorId(index: number): string {
  return `${IMAGE_ANCHOR_PREFIX}${index}`;
}

export async function fetchDocHtml(url: string): Promise<string> {
  const docId = extractDocId(url);
  if (!docId) {
    throw new Error(
      "Could not find a Google Doc ID in that URL. Expected a link like https://docs.google.com/document/d/<id>/edit"
    );
  }

  const res = await fetch(buildExportUrl(docId), { redirect: "follow" });
  if (!res.ok) {
    throw new Error(
      `Google Docs returned ${res.status}. Make sure the document is shared with "Anyone with the link".`
    );
  }
  return res.text();
}

function unwrapGoogleRedirect(href: string): string {
  try {
    const url = new URL(href);
    if (url.hostname === "www.google.com" && url.pathname === "/url") {
      const target = url.searchParams.get("q");
      if (target) return target;
    }
    return href;
  } catch {
    return href;
  }
}

function isProductLink(href: string): boolean {
  try {
    const url = new URL(href);
    return /\/products?\//.test(url.pathname) || /\/collections\//.test(url.pathname);
  } catch {
    return false;
  }
}

function isDriveLink(href: string): boolean {
  try {
    const url = new URL(href);
    return url.hostname.endsWith("drive.google.com") || url.hostname.endsWith("docs.google.com");
  } catch {
    return false;
  }
}

function isExternal(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function extractDriveFileId(haystack: string): string | null {
  if (!haystack) return null;
  const fileMatch = haystack.match(DRIVE_FILE_REGEX);
  if (fileMatch) return fileMatch[1];
  const thumbMatch = haystack.match(DRIVE_THUMBNAIL_REGEX);
  if (thumbMatch) return thumbMatch[1];
  return null;
}

function findClosestImageContext(el: HTMLElement): string {
  let cur: HTMLElement | null = el.parentNode as HTMLElement | null;
  while (cur && cur.tagName !== "BODY") {
    const previous = cur.previousElementSibling as HTMLElement | null;
    if (previous && previous.text.trim().length > 0) {
      return previous.text.trim().slice(0, 200);
    }
    cur = cur.parentNode as HTMLElement | null;
  }
  return "";
}

/**
 * Find "Meta Title: …" / "Meta Description: …" paragraphs the writer added at
 * the top of the doc, return the parsed values, and mark the paragraphs for
 * removal from the published body.
 */
function extractEmbeddedMeta(body: HTMLElement): {
  seed: EmbeddedMetaSeed;
  strippedTexts: Set<string>;
} {
  let metaTitle: string | null = null;
  let metaDescription: string | null = null;
  const strippedTexts = new Set<string>();

  for (const node of body.childNodes) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.tagName?.toLowerCase() !== "p") continue;
    const text = node.text.trim();
    if (!text) continue;

    const titleMatch = text.match(META_TITLE_PATTERN);
    if (titleMatch && !metaTitle) {
      metaTitle = titleMatch[1].replace(/\s+/g, " ").trim();
      strippedTexts.add(text);
      continue;
    }

    const descMatch = text.match(META_DESC_PATTERN);
    if (descMatch && !metaDescription) {
      metaDescription = descMatch[1].replace(/\s+/g, " ").trim();
      strippedTexts.add(text);
      continue;
    }

    if (metaTitle && metaDescription) break;
  }

  return { seed: { metaTitle, metaDescription }, strippedTexts };
}

function extractImages(root: HTMLElement, links: ArticleLink[]): ArticleImage[] {
  const images: ArticleImage[] = [];

  // 1) <img> tags (our generated cleanHtml uses these for Drive embeds, with
  //    data-drive-id; some Docs exports also include native img elements).
  for (const img of root.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    const alt = img.getAttribute("alt") || img.getAttribute("title") || "";
    const dataDriveId = img.getAttribute("data-drive-id");
    const driveFileId = dataDriveId || extractDriveFileId(src);
    const isDriveHosted =
      Boolean(dataDriveId) ||
      src.includes("drive.google.com") ||
      src.includes("docs.google.com") ||
      src.includes("googleusercontent.com");
    const anchorId =
      img.getAttribute("id") || (driveFileId ? driveImageAnchorId(images.length + 1) : undefined);
    images.push({
      src,
      alt: alt.trim() || findClosestImageContext(img),
      isDriveHosted,
      driveFileId,
      isPubliclyAccessible: null,
      anchorId,
    });
  }

  // 2) Drive file links the writer pasted as plain links (legacy / source path).
  for (const link of links) {
    const driveFileId = extractDriveFileId(link.href);
    if (!driveFileId) continue;
    if (images.some((i) => i.driveFileId === driveFileId)) continue;
    images.push({
      src: link.href,
      alt: link.text,
      isDriveHosted: true,
      driveFileId,
      isPubliclyAccessible: null,
      anchorId: driveImageAnchorId(images.length + 1),
    });
  }

  return images;
}

function extractLinks(root: HTMLElement): ArticleLink[] {
  const out: ArticleLink[] = [];
  for (const a of root.querySelectorAll("a")) {
    const rawHref = a.getAttribute("href") || "";
    if (!rawHref) continue;
    const href = unwrapGoogleRedirect(rawHref);
    if (!isExternal(href)) continue;
    const text = a.text.trim();
    out.push({
      href,
      text,
      isProductLink: isProductLink(href),
      isExternal: true,
    });
  }
  return out;
}

function extractHeadings(root: HTMLElement): ArticleHeading[] {
  const out: ArticleHeading[] = [];
  // Query all heading levels at once so the result is in DOCUMENT order —
  // the heading-hierarchy check relies on this to detect h1 after h2.
  for (const h of root.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const tag = h.tagName?.toLowerCase() ?? "";
    const level = parseInt(tag.slice(1), 10);
    if (!level || level < 1 || level > 6) continue;
    const text = h.text.trim();
    if (text) out.push({ level: level as ArticleHeading["level"], text });
  }
  if (out.length === 0) {
    for (const p of root.querySelectorAll("p")) {
      const span = p.querySelector("span");
      if (!span) continue;
      const style = span.getAttribute("style") || "";
      if (/font-weight:\s*700/.test(style) && /font-size:\s*(1[6-9]|[2-9]\d)/.test(style)) {
        const text = p.text.trim();
        if (text) out.push({ level: 2, text });
      }
    }
  }
  return out;
}

function escapeAttr(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/**
 * Writers often follow an image link with a paragraph like:
 *   Alt tag: "leather case"
 * or
 *   . Alt tag: "leather case"
 *
 * Pair those with the preceding <img> — transfer the quoted text to alt,
 * drop the now-redundant paragraph.
 */
const ALT_TAG_REGEX = /^\s*\.?\s*Alt\s*tag\s*:\s*[“”"'`]?(.+?)[“”"'`]?\.?\s*$/i;

export function applyAltTagPattern(html: string): string {
  const dom = parse(html);
  // The cleanHtml fragment may or may not have <body>; walk whichever root we have.
  const root = dom.querySelector("body") ?? dom;
  const children = Array.from(root.childNodes).filter(
    (n): n is HTMLElement => n instanceof HTMLElement
  );

  for (let i = 0; i < children.length - 1; i++) {
    const current = children[i];
    const next = children[i + 1];

    // Locate an <img> in `current` — either current itself or wrapped in <p>.
    let img: HTMLElement | null = null;
    const curTag = current.tagName?.toLowerCase();
    if (curTag === "img") {
      img = current;
    } else if (curTag === "p") {
      const wrapped = current.querySelector("img");
      if (wrapped) img = wrapped;
    }
    if (!img) continue;

    if (next.tagName?.toLowerCase() !== "p") continue;
    const match = next.text.trim().match(ALT_TAG_REGEX);
    if (!match) continue;

    const altText = match[1].trim();
    if (!altText) continue;
    img.setAttribute("alt", altText);
    next.remove();
  }

  return (root.innerHTML ?? "").trim();
}

export type ArticleAnalysis = {
  images: ArticleImage[];
  links: ArticleLink[];
  productLinks: ArticleLink[];
  driveLinks: ArticleLink[];
  headings: ArticleHeading[];
  plainText: string;
  wordCount: number;
};

/**
 * Re-derive structural data from an HTML string without rewriting it.
 * Used after inline edits so the quality panel can update live.
 */
export function analyzeArticleHtml(rawHtml: string): ArticleAnalysis {
  // Fold the Alt tag: pattern before extracting so the image alt-text count is
  // accurate even on edited HTML the editor pasted.
  const normalised = applyAltTagPattern(rawHtml);
  const dom = parse(normalised, {
    blockTextElements: { script: false, noscript: false, style: false, pre: true },
  });
  const body = dom.querySelector("body") ?? dom;

  const links = extractLinks(body);
  const images = extractImages(body, links);
  const headings = extractHeadings(body);
  const plainText = body.text.replace(/\s+/g, " ").trim();
  const wordCount = plainText ? plainText.split(/\s+/).length : 0;

  return {
    images,
    links,
    headings,
    plainText,
    wordCount,
    productLinks: links.filter((l) => l.isProductLink),
    driveLinks: links.filter((l) => isDriveLink(l.href)),
  };
}

export type ParseGoogleDocResult = {
  article: ParsedArticle;
  seed: EmbeddedMetaSeed;
};

/**
 * Walk balanced `{...}` blocks and prefix every selector with `scope`.
 * Conservative — preserves @-rules unchanged, handles comma-separated selector
 * lists, replaces bare `body`/`html` selectors with the scope.
 */
function scopeCssToContainer(css: string, scope: string): string {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const blockStart = css.indexOf("{", i);
    if (blockStart === -1) {
      out += css.slice(i);
      break;
    }
    const selectorPart = css.slice(i, blockStart);
    // Find the matching close
    let depth = 1;
    let j = blockStart + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const bodyPart = css.slice(blockStart, j);
    const trimmed = selectorPart.trim();
    if (!trimmed || trimmed.startsWith("@")) {
      out += selectorPart + bodyPart;
    } else {
      const scoped = trimmed
        .split(",")
        .map((s) => {
          const sel = s.trim();
          if (!sel) return "";
          if (sel === "body" || sel === "html") return scope;
          return `${scope} ${sel}`;
        })
        .filter(Boolean)
        .join(", ");
      out += `${scoped}${bodyPart}`;
    }
    i = j;
  }
  return out;
}

/**
 * Carbon-copy extractor: takes the Google Docs HTML export and returns a
 * cleanHtml fragment that, when rendered inside `.article-doc-render`, looks
 * pixel-identical to the doc. Drops only the head wrapper; preserves every
 * class, color, alignment, font size, table layout. Applies in-place editorial
 * transformations:
 *   - strip "Meta Title:" / "Meta Description:" paragraphs
 *   - convert Drive file links to <img> tags with anchor ids
 *   - fold "Alt tag: …" paragraphs into the preceding image's alt
 */
function buildCarbonCopyFromSource(opts: {
  url: string;
  sourceHtml: string;
}): ParseGoogleDocResult {
  const dom = parse(opts.sourceHtml, {
    blockTextElements: { script: false, noscript: false, style: false, pre: true },
  });
  const body = dom.querySelector("body");
  if (!body) {
    // Source had no <body>; fall back to a minimal article.
    const empty: ParsedArticle = {
      sourceUrl: opts.url,
      rawHtml: opts.sourceHtml,
      cleanHtml: opts.sourceHtml,
      plainText: "",
      wordCount: 0,
      headings: [],
      images: [],
      links: [],
      productLinks: [],
      driveLinks: [],
    };
    return {
      article: empty,
      seed: { metaTitle: null, metaDescription: null },
    };
  }

  // 1. Pull the writer's "Meta Title:" / "Meta Description:" paragraphs into
  //    the meta seed and remove them from the body so they don't ship.
  const { seed, strippedTexts } = extractEmbeddedMeta(body);
  if (strippedTexts.size > 0) {
    for (const p of body.querySelectorAll("p")) {
      if (strippedTexts.has(p.text.trim())) p.remove();
    }
  }

  // 1a. Sweep leading empty <p> elements — Google Docs leaves blank-line
  //     spacers between the meta paragraphs, and we don't want the resulting
  //     dead space at the top of the published body.
  for (const node of Array.from(body.childNodes)) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.tagName?.toLowerCase() !== "p") break;
    if (node.text.trim()) break;
    node.remove();
  }

  // 1b. Unwrap Google's `www.google.com/url?q=…` redirect wrappers on every
  //     <a>. The wrappers don't survive publishing anyway (WP/Shopify hate
  //     them), and our quality probes + click-to-jump expect the real href.
  for (const a of body.querySelectorAll("a")) {
    const raw = a.getAttribute("href") ?? "";
    if (!raw) continue;
    const unwrapped = unwrapGoogleRedirect(raw);
    if (unwrapped !== raw) a.setAttribute("href", unwrapped);
  }

  // 2. Convert Drive file <a> links into proper <img> tags so the writer
  //    actually sees the image in the preview (and broken-image placeholders
  //    when sharing is wrong).
  let imageCounter = 0;
  for (const a of body.querySelectorAll("a")) {
    const rawHref = a.getAttribute("href") ?? "";
    const href = unwrapGoogleRedirect(rawHref);
    const driveId = extractDriveFileId(href);
    if (!driveId) continue;
    imageCounter += 1;
    const anchorId = driveImageAnchorId(imageCounter);
    const altText = a.text.trim() || `Image ${imageCounter}`;
    const imgHtml =
      `<img id="${anchorId}" data-drive-id="${escapeAttr(driveId)}" ` +
      `data-drive-href="${escapeAttr(href)}" ` +
      `src="${escapeAttr(driveThumbnailUrl(driveId))}" ` +
      `alt="${escapeAttr(altText)}" />`;
    a.replaceWith(imgHtml);
  }

  // 3. Gather every <style> block from the source and scope each rule to
  //    `.article-doc-render` so it can't leak out of the preview container.
  //    node-html-parser mangles CSS text inside <style> elements, so we
  //    extract them from the raw string with a regex.
  const styleBlocks: string[] = [];
  for (const match of opts.sourceHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    styleBlocks.push(match[1]);
  }
  const stylesRaw = styleBlocks.join("\n");
  const scopedStyles = scopeCssToContainer(stylesRaw, ".article-doc-render");

  // 4. Re-wrap the body content in a div that inherits the body's classes
  //    AND carries the `article-doc-render` scope class. Putting the scope
  //    class on the wrapper inside cleanHtml means the same markup renders
  //    identically anywhere — our app preview, WordPress, an exported file.
  //    Without it, the scoped CSS would only work when our React outer div
  //    happens to provide the scope.
  const bodyClass = body.getAttribute("class") ?? "";
  const wrapperClass = `article-doc-render ${bodyClass}`.trim();
  const inner = body.innerHTML.trim();
  let cleanHtml =
    `<style>${scopedStyles}</style>\n` +
    `<div class="${escapeAttr(wrapperClass)}">${inner}</div>`;

  // 5. Fold "Alt tag: …" paragraphs into the preceding <img>'s alt attribute.
  cleanHtml = applyAltTagPattern(cleanHtml);

  // 6. Re-derive structural data from the final cleanHtml so the quality
  //    checks and asset panel see the post-transform state.
  const cleanDom = parse(cleanHtml, {
    blockTextElements: { script: false, noscript: false, style: false, pre: true },
  });
  const cleanRoot = cleanDom.querySelector("body") ?? cleanDom;
  const links = extractLinks(cleanRoot);
  const images = extractImages(cleanRoot, links);
  const headings = extractHeadings(cleanRoot);
  const plainText = cleanRoot.text.replace(/\s+/g, " ").trim();
  const wordCount = plainText ? plainText.split(/\s+/).length : 0;

  const article: ParsedArticle = {
    sourceUrl: opts.url,
    rawHtml: opts.sourceHtml,
    cleanHtml,
    plainText,
    wordCount,
    headings,
    images,
    links,
    productLinks: links.filter((l) => l.isProductLink),
    driveLinks: links.filter((l) => isDriveLink(l.href)),
  };

  return { article, seed };
}

export async function parseGoogleDoc(url: string): Promise<ParseGoogleDocResult> {
  const rawHtml = await fetchDocHtml(url);
  return buildCarbonCopyFromSource({ url, sourceHtml: rawHtml });
}

export async function checkDriveImageAccess(driveFileId: string): Promise<boolean> {
  const thumb = driveThumbnailUrl(driveFileId, 200);
  try {
    const res = await fetch(thumb, { method: "GET", redirect: "follow" });
    if (!res.ok) return false;
    if (/accounts\.google\.com/.test(res.url)) return false;
    const contentType = res.headers.get("content-type") || "";
    return /image\//.test(contentType);
  } catch {
    return false;
  }
}

export type LinkProbeResult = { ok: boolean; status: number | null };

/**
 * HEAD-probe every external link to flag broken ones before publish.
 * Falls back to GET for servers that don't allow HEAD (some return 405).
 * Strict per-request timeout + overall budget so a slow site can't block the
 * whole parse.
 */
export async function probeLinkReachability(
  links: ArticleLink[],
  opts?: { perRequestTimeoutMs?: number; overallBudgetMs?: number }
): Promise<Map<string, LinkProbeResult>> {
  const perRequestTimeoutMs = opts?.perRequestTimeoutMs ?? 3000;
  const overallBudgetMs = opts?.overallBudgetMs ?? 8000;
  const results = new Map<string, LinkProbeResult>();
  const unique = Array.from(new Set(links.map((l) => l.href)));
  const start = Date.now();

  const probe = async (href: string): Promise<LinkProbeResult> => {
    const remaining = overallBudgetMs - (Date.now() - start);
    if (remaining <= 0) return { ok: false, status: null };
    const timeout = Math.min(perRequestTimeoutMs, remaining);
    const headers = {
      // A few well-behaved servers return 403 on no-UA — pretend to be a
      // commonplace browser so we don't false-positive.
      "user-agent":
        "Mozilla/5.0 (compatible; ArticleQABot/1.0; +https://scalerrs.com)",
      accept: "*/*",
    };
    const attempt = async (method: "HEAD" | "GET"): Promise<LinkProbeResult> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const res = await fetch(href, {
          method,
          headers,
          redirect: "follow",
          signal: controller.signal,
        });
        return { ok: res.status >= 200 && res.status < 400, status: res.status };
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      const head = await attempt("HEAD");
      // Some servers return 405 Method Not Allowed for HEAD but serve GET — retry.
      if (head.status === 405) return await attempt("GET");
      return head;
    } catch {
      return { ok: false, status: null };
    }
  };

  await Promise.all(
    unique.map(async (href) => {
      const r = await probe(href);
      results.set(href, r);
    })
  );

  return results;
}

export async function probeImageAccess(images: ArticleImage[]): Promise<ArticleImage[]> {
  return Promise.all(
    images.map(async (image) => {
      if (!image.driveFileId) {
        return { ...image, isPubliclyAccessible: null };
      }
      const ok = await checkDriveImageAccess(image.driveFileId);
      return { ...image, isPubliclyAccessible: ok };
    })
  );
}
