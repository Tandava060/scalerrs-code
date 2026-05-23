import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import type { ArticleMeta, ParsedArticle, QualityCheck } from "./types";

const AIIssueSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(40)
    .describe("kebab-case identifier, e.g. 'weak-cta', 'keyword-stuffing'"),
  label: z.string().min(1).max(40),
  // AI checks are advisory — the deterministic rules from the brief (image
  // count, Drive hosting, public sharing, product-link count, formatting) are
  // the only things allowed to block publishing. AI findings are pass or warn.
  severity: z.enum(["pass", "warn"]),
  message: z.string().min(1).max(160),
  // OpenAI strict-mode JSON schema requires every property to be required;
  // ask for an explicit empty string when there's no fix to suggest.
  detail: z.string().max(280).describe("Optional fix suggestion — empty string if not applicable."),
});

const AIResponseSchema = z.object({
  checks: z.array(AIIssueSchema).max(6),
});

const SYSTEM_PROMPT = `You are an SEO editor reviewing an ecommerce article that's about to be published. Find the issues a human reviewer would care about.

Topics to check (only report on ones that are genuinely an issue or genuinely strong):
- Structure: does the intro hook the reader? does the conclusion summarise + push to action? are sections logically ordered?
- Tone: is it consistent? appropriately confident for ecommerce?
- Keyword stuffing: any term repeated unnaturally?
- CTA: is there a clear call to action? is it placed well?
- Original value: does it say anything new or just rehash competitors?
- Trust signals: does it cite expertise / customer voices / specifics?

For each finding return:
- id: kebab-case slug
- label: ≤30 chars, Title Case
- severity: "pass" for genuine strengths, "warn" for concerns. Editorial findings are advisory and never block publishing.
- message: one sentence stating the finding (≤160 chars)
- detail: optional one-sentence suggested fix (≤280 chars)

Style: write plainly. Do NOT use em-dashes (—) or en-dashes (–) anywhere in your output. Use periods, commas, colons, or parentheses instead. A regular hyphen (-) inside words like "self-aware" is fine.

Return AT MOST 6 findings, focused on the highest-leverage ones. Do not return findings that just restate the deterministic checks (image count, link count, headings, word count). Reply with valid JSON matching the schema. No prose, no code fences.`;

// Replace em-dashes (—) and en-dashes (–) with safer punctuation. The prompt
// already forbids them, but models occasionally still emit them.
function stripDashes(s: string): string {
  return s
    .replace(/\s*—\s*/g, ". ")
    .replace(/\s*–\s*/g, ", ")
    .replace(/\s+\./g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export async function runAIQualityChecks(
  article: ParsedArticle,
  meta: ArticleMeta
): Promise<QualityCheck[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return [];

  const model = new ChatOpenAI({
    model: process.env.OPENAI_MODEL ?? "gpt-5.4",
    apiKey,
    temperature: 0.3,
    maxRetries: 2,
  }).withStructuredOutput(AIResponseSchema, { name: "editorial_checks" });

  // Token budget — body is the most useful signal but we cap it
  const body = article.plainText.slice(0, 6000);
  const headings = article.headings
    .map((h) => `${"#".repeat(h.level)} ${h.text}`)
    .join("\n");

  const userPrompt = `Article title: ${meta.articleTitle}
Meta title: ${meta.metaTitle}
Meta description: ${meta.metaDescription}

Outline:
${headings || "(no headings detected)"}

Body (truncated to ~6k chars):
${body}`;

  try {
    const result = await model.invoke([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ]);

    return result.checks.map((c) => ({
      id: `ai-${c.id}`,
      label: stripDashes(c.label),
      severity: c.severity,
      message: stripDashes(c.message),
      detail: c.detail?.trim() ? stripDashes(c.detail) : undefined,
      source: "ai" as const,
    }));
  } catch (err) {
    console.warn("[ai-checks] failed:", err instanceof Error ? err.message : err);
    return [];
  }
}
