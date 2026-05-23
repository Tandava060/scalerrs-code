import type { LinkProbeResult } from "./parser";
import type {
  ArticleHeading,
  ArticleImage,
  ParsedArticle,
  QualityCheck,
  QualityCheckSeverity,
  QualityFix,
  QualityReport,
} from "./types";

export type QualityRules = {
  minImages: number;
  maxImages: number;
  minProductLinks: number;
  maxProductLinks: number;
  minWords: number;
  minHeadings: number;
};

export const DEFAULT_RULES: QualityRules = {
  minImages: 3,
  maxImages: 15,
  minProductLinks: 2,
  maxProductLinks: 10,
  minWords: 500,
  minHeadings: 3,
};

export type LinkProbeMap = Map<string, LinkProbeResult>;

function worstOf(a: QualityCheckSeverity, b: QualityCheckSeverity): QualityCheckSeverity {
  const order: Record<QualityCheckSeverity, number> = { pass: 0, warn: 1, fail: 2 };
  return order[a] > order[b] ? a : b;
}

function describeImage(img: ArticleImage, idx: number): string {
  const alt = img.alt.trim();
  if (alt) return `"${alt}"`;
  return `Image #${idx + 1}`;
}

export function runQualityChecks(
  article: ParsedArticle,
  rules: QualityRules = DEFAULT_RULES,
  linkProbe?: LinkProbeMap
): QualityReport {
  const checks: QualityCheck[] = [];

  // 1. Image count
  const imageCount = article.images.length;
  if (imageCount < rules.minImages) {
    checks.push({
      id: "image-count",
      label: "Image count",
      severity: "fail",
      message: `Only ${imageCount} image${imageCount === 1 ? "" : "s"}. Needs at least ${rules.minImages}.`,
      detail: "Add more images to improve readability and SEO performance.",
      anchor: { kind: "asset-panel" },
    });
  } else if (imageCount > rules.maxImages) {
    checks.push({
      id: "image-count",
      label: "Image count",
      severity: "warn",
      message: `${imageCount} images, more than the recommended ${rules.maxImages}.`,
      detail: "Too many images can slow down the page and dilute the message.",
      anchor: { kind: "asset-panel" },
    });
  } else {
    checks.push({
      id: "image-count",
      label: "Image count",
      severity: "pass",
      message: `${imageCount} images, within the ${rules.minImages}-${rules.maxImages} range.`,
    });
  }

  // 2. Drive hosting
  const nonDrive = article.images.filter((i) => !i.isDriveHosted);
  if (article.images.length === 0) {
    checks.push({
      id: "image-hosting",
      label: "Drive hosting",
      severity: "warn",
      message: "No images to check.",
    });
  } else if (nonDrive.length > 0) {
    const first = nonDrive[0];
    const firstIndex = article.images.indexOf(first);
    checks.push({
      id: "image-hosting",
      label: "Drive hosting",
      severity: "fail",
      message: `${nonDrive.length} image${nonDrive.length === 1 ? "" : "s"} not hosted on Google Drive.`,
      detail: "Move these images to Google Drive so the team owns the asset library.",
      anchor: {
        kind: "image",
        driveFileId: first.driveFileId,
        index: firstIndex,
      },
    });
  } else {
    checks.push({
      id: "image-hosting",
      label: "Drive hosting",
      severity: "pass",
      message: "All images are hosted on Google Drive.",
    });
  }

  // 3. Public access — split into per-image rows when there are failures so
  //    each broken image has its own actionable check with click-to-jump.
  const probed = article.images.filter((i) => i.isPubliclyAccessible !== null);
  const inaccessible = probed.filter((i) => i.isPubliclyAccessible === false);
  if (article.images.length === 0) {
    // covered by image-count
  } else if (probed.length === 0) {
    checks.push({
      id: "image-access",
      label: "Public sharing",
      severity: "warn",
      message: "Public access could not be verified.",
      detail: "Drive probe was skipped or returned no result.",
    });
  } else if (inaccessible.length === 0) {
    checks.push({
      id: "image-access",
      label: "Public sharing",
      severity: "pass",
      message: "All Drive-hosted images are publicly accessible.",
    });
  } else {
    for (const img of inaccessible) {
      const idx = article.images.indexOf(img);
      const label = describeImage(img, idx);
      const fixes: QualityFix[] = [];
      if (img.driveFileId) {
        fixes.push({ kind: "image-open-drive", driveFileId: img.driveFileId });
      }
      fixes.push({
        kind: "image-edit-url",
        driveFileId: img.driveFileId,
        imageIndex: idx,
        currentSrc: img.driveFileId
          ? `https://drive.google.com/file/d/${img.driveFileId}/view`
          : img.src,
      });
      fixes.push({
        kind: "image-remove",
        driveFileId: img.driveFileId,
        imageIndex: idx,
      });
      checks.push({
        id: `image-access-${img.driveFileId ?? idx}`,
        label: "Image not publicly shared",
        severity: "fail",
        message: `${label}: Drive sharing isn't set to "Anyone with the link".`,
        detail: img.driveFileId
          ? `drive.google.com/file/d/${img.driveFileId}/view. Fix sharing permissions or re-upload.`
          : "Re-upload to a publicly-hosted location.",
        anchor: { kind: "image", driveFileId: img.driveFileId, index: idx },
        fixes,
      });
    }
  }

  // 4. Product link count
  const productCount = article.productLinks.length;
  if (productCount < rules.minProductLinks) {
    checks.push({
      id: "product-links",
      label: "Product links",
      severity: "fail",
      message: `Only ${productCount} product link${productCount === 1 ? "" : "s"}. Needs at least ${rules.minProductLinks}.`,
      detail: "Add more product callouts to support the article's commercial intent.",
      anchor: { kind: "preview-bottom" },
    });
  } else if (productCount > rules.maxProductLinks) {
    checks.push({
      id: "product-links",
      label: "Product links",
      severity: "warn",
      message: `${productCount} product links, more than the recommended ${rules.maxProductLinks}.`,
      detail: "Too many product links can come across as spammy.",
      anchor: { kind: "preview-top" },
    });
  } else {
    checks.push({
      id: "product-links",
      label: "Product links",
      severity: "pass",
      message: `${productCount} product links, within range.`,
    });
  }

  // 5. Word count
  if (article.wordCount < rules.minWords) {
    checks.push({
      id: "word-count",
      label: "Word count",
      severity: "warn",
      message: `${article.wordCount} words, under the recommended ${rules.minWords}.`,
      detail: "Short articles often underperform in search.",
      anchor: { kind: "preview-bottom" },
    });
  } else {
    checks.push({
      id: "word-count",
      label: "Word count",
      severity: "pass",
      message: `${article.wordCount.toLocaleString()} words.`,
    });
  }

  // 6. Heading structure (H1 count)
  const h1s = article.headings.filter((h) => h.level === 1);
  const total = article.headings.length;
  if (total < rules.minHeadings) {
    checks.push({
      id: "headings",
      label: "Heading structure",
      severity: "warn",
      message: `Only ${total} heading${total === 1 ? "" : "s"} detected.`,
      detail: "Use H2/H3 to break the article into scannable sections.",
      anchor: { kind: "preview-top" },
    });
  } else if (h1s.length > 1) {
    const offender = h1s[1].text.trim();
    const snippet =
      offender.length > 70 ? `${offender.slice(0, 67).trimEnd()}…` : offender;
    checks.push({
      id: "headings",
      label: "Heading structure",
      severity: "warn",
      message: `${h1s.length} H1 headings. Should be exactly one.`,
      detail: `Extra H1: "${snippet}". Demote to H2 or convert to a paragraph.`,
      anchor: { kind: "headingByText", text: offender.slice(0, 40) },
      // Quick-fix: demote the second h1 to h2. h1Index is zero-based among h1s.
      fixes: [{ kind: "demote-h1", h1Index: 1, label: snippet }],
    });
  } else {
    checks.push({
      id: "headings",
      label: "Heading structure",
      severity: "pass",
      message: `${total} headings (${h1s.length} H1).`,
    });
  }

  // 7. Heading hierarchy — catch level skips (h2 → h4) and out-of-order H1s
  type HierarchyIssue = {
    text: string;
    reason: string;
    offenderIsH1: boolean;
    /** Position among h1s in document order, 0-based. Only set when offender is an h1. */
    h1Index?: number;
  };
  const hierarchyIssues: HierarchyIssue[] = [];
  let h1Counter = 0;
  for (let i = 0; i < article.headings.length; i++) {
    const cur = article.headings[i];
    if (cur.level === 1) h1Counter += 1;
    const prev: ArticleHeading | undefined = article.headings[i - 1];
    if (prev) {
      if (cur.level === 1 && prev.level > 1) {
        hierarchyIssues.push({
          text: cur.text,
          reason: `h1 "${truncate(cur.text, 60)}" appears after h${prev.level}. h1 must be first.`,
          offenderIsH1: true,
          h1Index: h1Counter - 1,
        });
      } else if (cur.level > prev.level + 1) {
        hierarchyIssues.push({
          text: cur.text,
          reason: `h${prev.level} → h${cur.level} skips a level at "${truncate(cur.text, 60)}".`,
          offenderIsH1: false,
        });
      }
    }
  }
  if (article.headings.length > 0) {
    if (hierarchyIssues.length === 0) {
      checks.push({
        id: "heading-hierarchy",
        label: "Heading hierarchy",
        severity: "pass",
        message: "H1 → H2 → H3 outline is consistent.",
      });
    } else {
      const first = hierarchyIssues[0];
      checks.push({
        id: "heading-hierarchy",
        label: "Heading hierarchy",
        severity: "warn",
        message: first.reason,
        detail:
          hierarchyIssues.length > 1
            ? `${hierarchyIssues.length - 1} more hierarchy issue${
                hierarchyIssues.length === 2 ? "" : "s"
              } downstream. Google reads headings as a strict outline.`
            : "Google reads headings as a strict outline.",
        anchor: { kind: "headingByText", text: first.text.slice(0, 40) },
        fixes:
          first.offenderIsH1 && typeof first.h1Index === "number"
            ? [
                {
                  kind: "demote-h1",
                  h1Index: first.h1Index,
                  label: truncate(first.text, 50),
                },
              ]
            : undefined,
      });
    }
  }

  // 8. Alt text coverage
  const missingAlt = article.images.filter((i) => !i.alt.trim());
  if (article.images.length === 0) {
    // covered by image-count
  } else if (missingAlt.length > 0) {
    const first = missingAlt[0];
    const firstIndex = article.images.indexOf(first);
    checks.push({
      id: "alt-text",
      label: "Alt text",
      severity: "warn",
      message: `${missingAlt.length} image${missingAlt.length === 1 ? "" : "s"} missing alt text.`,
      detail: "Add descriptive alt text for accessibility and SEO.",
      anchor: {
        kind: "image",
        driveFileId: first.driveFileId,
        index: firstIndex,
      },
    });
  } else {
    checks.push({
      id: "alt-text",
      label: "Alt text",
      severity: "pass",
      message: "Every image has alt text.",
    });
  }

  // 9. Empty paragraph / formatting smell
  const emptyParagraphMatches = article.cleanHtml.match(/<p>\s*<\/p>/g);
  if (emptyParagraphMatches && emptyParagraphMatches.length > 0) {
    checks.push({
      id: "formatting",
      label: "Formatting",
      severity: "warn",
      message: `${emptyParagraphMatches.length} empty paragraph${emptyParagraphMatches.length === 1 ? "" : "s"}.`,
      detail: "Strip empty paragraphs before publishing.",
      anchor: { kind: "preview-top" },
    });
  } else {
    checks.push({
      id: "formatting",
      label: "Formatting",
      severity: "pass",
      message: "No obvious formatting issues.",
    });
  }

  // 10. Link reachability — only when we have probe results (the API route
  //     runs probes in parallel with image checks; absence means we skipped).
  if (linkProbe && linkProbe.size > 0) {
    const broken: Array<{ href: string; status: number | null; text: string }> = [];
    for (const link of article.links) {
      const r = linkProbe.get(link.href);
      if (r && !r.ok) {
        broken.push({ href: link.href, status: r.status, text: link.text });
      }
    }
    if (broken.length === 0) {
      checks.push({
        id: "link-reachability",
        label: "External links",
        severity: "pass",
        message: `All ${linkProbe.size} external link${linkProbe.size === 1 ? "" : "s"} reachable.`,
      });
    } else if (broken.length <= 8) {
      for (const b of broken) {
        const statusLabel = b.status ? `HTTP ${b.status}` : "unreachable";
        checks.push({
          id: `link-${b.href}`,
          label: "Broken link",
          severity: "warn",
          message: `${truncate(b.text || b.href, 70)}: ${statusLabel}.`,
          detail: `${b.href}. Update or remove this link.`,
          anchor: { kind: "linkByHref", href: b.href },
          fixes: [
            { kind: "edit-link", href: b.href },
            { kind: "remove-link", href: b.href },
          ],
        });
      }
    } else {
      checks.push({
        id: "link-reachability",
        label: "Broken links",
        severity: "warn",
        message: `${broken.length} external links unreachable.`,
        detail: broken
          .slice(0, 4)
          .map(
            (b) =>
              `${truncate(b.text || b.href, 40)} (${b.status ?? "?"})`
          )
          .join("; "),
        anchor: { kind: "linkByHref", href: broken[0].href },
      });
    }
  }

  const passes = checks.filter((c) => c.severity === "pass").length;
  const warnings = checks.filter((c) => c.severity === "warn").length;
  const failures = checks.filter((c) => c.severity === "fail").length;
  const overall = checks.reduce<QualityCheckSeverity>(
    (acc, c) => worstOf(acc, c.severity),
    "pass"
  );

  return { overall, passes, warnings, failures, checks };
}

function truncate(s: string, n: number): string {
  const trimmed = s.trim();
  return trimmed.length > n ? `${trimmed.slice(0, n - 1).trimEnd()}…` : trimmed;
}
