export type ArticleImage = {
  src: string;
  alt: string;
  isDriveHosted: boolean;
  driveFileId: string | null;
  isPubliclyAccessible: boolean | null;
  /** DOM id we attach in the cleanHtml so the editor can jump to this image. */
  anchorId?: string;
};

export type ArticleLink = {
  href: string;
  text: string;
  isProductLink: boolean;
  isExternal: boolean;
};

export type ArticleHeading = {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
};

export type ParsedArticle = {
  sourceUrl: string;
  rawHtml: string;
  cleanHtml: string;
  plainText: string;
  wordCount: number;
  headings: ArticleHeading[];
  images: ArticleImage[];
  links: ArticleLink[];
  productLinks: ArticleLink[];
  driveLinks: ArticleLink[];
};

export type QualityCheckSeverity = "pass" | "warn" | "fail";

export type QualityAnchor =
  | { kind: "selector"; selector: string }
  | { kind: "image"; driveFileId: string | null; index: number }
  | { kind: "asset-panel" }
  | { kind: "preview-bottom" }
  | { kind: "preview-top" }
  | { kind: "headingByText"; text: string }
  | { kind: "linkByHref"; href: string };

export type QualityFix =
  /** Change the Nth `<h1>` in document order to `<h2>` (0-based). */
  | { kind: "demote-h1"; h1Index: number; label: string }
  /** Rewrite the matching `<a>` href. The new href is collected inline in the
   *  QualityPanel and passed back on dispatch. */
  | { kind: "edit-link"; href: string; newHref?: string }
  /** Unwrap the matching `<a>`, keep its text content. */
  | { kind: "remove-link"; href: string }
  /** Open the Drive file in a new tab so the writer can fix sharing perms. */
  | { kind: "image-open-drive"; driveFileId: string }
  /** Inline-edit the image src (Drive URL or any other). */
  | { kind: "image-edit-url"; driveFileId: string | null; imageIndex: number; currentSrc: string; newSrc?: string }
  /** Remove the image from the body. */
  | { kind: "image-remove"; driveFileId: string | null; imageIndex: number };

export type QualityCheck = {
  id: string;
  label: string;
  severity: QualityCheckSeverity;
  message: string;
  detail?: string;
  /** Where to jump in the editor to act on this finding. */
  anchor?: QualityAnchor;
  /** "rule" = deterministic check, "ai" = LLM editorial finding. Defaults to "rule". */
  source?: "rule" | "ai";
  /** One-click corrections rendered as buttons inside the check row. */
  fixes?: QualityFix[];
};

export type QualityReport = {
  overall: QualityCheckSeverity;
  passes: number;
  warnings: number;
  failures: number;
  checks: QualityCheck[];
};

export type ArticleMeta = {
  metaTitle: string;
  metaDescription: string;
  articleTitle: string;
  source: "openai" | "heuristic" | "extracted";
};

/**
 * Meta hints found inline in the article body — the writing team's convention
 * is to put "Meta Title:" / "Meta Description:" lines at the top of the doc.
 * These get stripped from the body and seeded into the meta editor.
 */
export type EmbeddedMetaSeed = {
  metaTitle: string | null;
  metaDescription: string | null;
};

export type ParseResponse = {
  article: ParsedArticle;
  quality: QualityReport;
  meta: ArticleMeta;
};

export type PublishPlatform = "wordpress" | "shopify";

export type PublishPayload = {
  platform: PublishPlatform;
  metaTitle: string;
  metaDescription: string;
  articleTitle: string;
  articleHtml: string;
};

export type PublishResponse = {
  ok: boolean;
  platform: PublishPlatform;
  postId: string;
  publishedAt: string;
  previewUrl: string;
  echo: PublishPayload;
};
