import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import type { ArticleMeta, EmbeddedMetaSeed, ParsedArticle } from "./types";

const META_TITLE_LIMIT = 60;
const META_DESCRIPTION_LIMIT = 155;
const MAX_VALIDATION_RETRIES = 2;

const MetaSchema = z.object({
  articleTitle: z
    .string()
    .min(1)
    .max(120)
    .describe("The H1 that will sit at the top of the article."),
  metaTitle: z
    .string()
    .min(1)
    .max(META_TITLE_LIMIT)
    .describe(`SEO title — must be <= ${META_TITLE_LIMIT} characters.`),
  metaDescription: z
    .string()
    .min(1)
    .max(META_DESCRIPTION_LIMIT)
    .describe(`SEO meta description — must be <= ${META_DESCRIPTION_LIMIT} characters.`),
});

const SYSTEM_PROMPT =
  "You are an SEO editor for an ecommerce content team. Given the body of an article, " +
  "return SEO-optimised metadata that follows the supplied schema exactly. " +
  `Hard limits: meta title <= ${META_TITLE_LIMIT} chars, meta description <= ${META_DESCRIPTION_LIMIT} chars. ` +
  "Prefer concrete keywords over vague phrases. Never exceed the limits. " +
  "Do NOT use em-dashes (—) or en-dashes (–) in any output. Use commas, colons, or periods instead.";

function heuristicMeta(article: ParsedArticle, seed: EmbeddedMetaSeed): ArticleMeta {
  const firstHeading =
    article.headings.find((h) => h.level === 1)?.text ??
    article.headings[0]?.text ??
    article.plainText.split(".")[0]?.trim() ??
    "Untitled article";

  const articleTitle = firstHeading.slice(0, 110);
  const metaTitleFromSeed = clampLength(seed.metaTitle, META_TITLE_LIMIT);
  const metaTitle =
    metaTitleFromSeed ??
    (articleTitle.length > META_TITLE_LIMIT
      ? `${articleTitle.slice(0, META_TITLE_LIMIT - 3).trimEnd()}...`
      : articleTitle);

  const metaDescriptionFromSeed = clampLength(seed.metaDescription, META_DESCRIPTION_LIMIT);
  const description = article.plainText.replace(firstHeading, "").trim().slice(0, 220);
  const metaDescription =
    metaDescriptionFromSeed ??
    (description.length > META_DESCRIPTION_LIMIT
      ? `${description.slice(0, META_DESCRIPTION_LIMIT - 3).trimEnd()}...`
      : description);

  return { metaTitle, metaDescription, articleTitle, source: "heuristic" };
}

// Replace em/en dashes with safer punctuation — they're stylistic noise the
// writing team explicitly doesn't want.
function stripDashes(s: string): string {
  return s
    .replace(/\s*—\s*/g, ", ")
    .replace(/\s*–\s*/g, ", ")
    .replace(/\s+,/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function clampLength(input: string | null, limit: number): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1).trimEnd()}…` : trimmed;
}

function lengthIssues(meta: z.infer<typeof MetaSchema>): string[] {
  const issues: string[] = [];
  if (meta.metaTitle.length > META_TITLE_LIMIT) {
    issues.push(
      `meta title was ${meta.metaTitle.length} chars (limit ${META_TITLE_LIMIT})`
    );
  }
  if (meta.metaDescription.length > META_DESCRIPTION_LIMIT) {
    issues.push(
      `meta description was ${meta.metaDescription.length} chars (limit ${META_DESCRIPTION_LIMIT})`
    );
  }
  return issues;
}

export async function extractMeta(
  article: ParsedArticle,
  seed: EmbeddedMetaSeed = { metaTitle: null, metaDescription: null }
): Promise<ArticleMeta> {
  // If the writer left valid meta seeds in the doc, honour them directly —
  // they know their brief better than any model does.
  const seededTitle = clampLength(seed.metaTitle, META_TITLE_LIMIT);
  const seededDescription = clampLength(seed.metaDescription, META_DESCRIPTION_LIMIT);
  if (seededTitle && seededDescription) {
    const articleTitle =
      article.headings.find((h) => h.level === 1)?.text?.slice(0, 110) ??
      article.headings[0]?.text?.slice(0, 110) ??
      seededTitle;
    return {
      metaTitle: seededTitle,
      metaDescription: seededDescription,
      articleTitle,
      source: "extracted",
    };
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return heuristicMeta(article, seed);

  const model = new ChatOpenAI({
    model: process.env.OPENAI_MODEL ?? "gpt-5.4",
    apiKey,
    temperature: 0.4,
    maxRetries: 2,
  }).withStructuredOutput(MetaSchema, { name: "article_meta" });

  const snippet = article.plainText.slice(0, 3000);
  const headings = article.headings
    .map((h) => `${"#".repeat(h.level)} ${h.text}`)
    .join("\n");

  const seedHint =
    seededTitle || seededDescription
      ? `\n\nThe writer left these starting points. Refine if helpful but stay faithful to their intent:\n` +
        (seededTitle ? `- Suggested meta title: ${seededTitle}\n` : "") +
        (seededDescription ? `- Suggested meta description: ${seededDescription}\n` : "")
      : "";

  const userPrompt = `Headings:\n${headings || "(none)"}${seedHint}\n\nBody:\n${snippet}`;

  let lastIssues: string[] = [];

  for (let attempt = 0; attempt <= MAX_VALIDATION_RETRIES; attempt++) {
    const correction =
      lastIssues.length > 0
        ? `\n\nYour previous attempt failed validation: ${lastIssues.join("; ")}. ` +
          "Regenerate strictly under the character limits."
        : "";

    try {
      const result = await model.invoke([
        { role: "system", content: SYSTEM_PROMPT + correction },
        { role: "user", content: userPrompt },
      ]);

      const issues = lengthIssues(result);
      if (issues.length === 0) {
        return {
          articleTitle: stripDashes(result.articleTitle),
          metaTitle: stripDashes(result.metaTitle),
          metaDescription: stripDashes(result.metaDescription),
          source: "openai",
        };
      }
      lastIssues = issues;
    } catch (err) {
      lastIssues = [err instanceof Error ? err.message : "validation error"];
    }
  }

  console.warn(
    "[openai] meta extraction failed validation after retries, falling back to heuristic:",
    lastIssues
  );
  return heuristicMeta(article, seed);
}
