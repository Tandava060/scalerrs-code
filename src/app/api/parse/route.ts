import { NextRequest } from "next/server";
import { parseGoogleDoc, probeImageAccess, probeLinkReachability } from "@/lib/parser";
import { runQualityChecks } from "@/lib/quality-checks";
import { extractMeta } from "@/lib/openai";
import { runAIQualityChecks } from "@/lib/ai-checks";
import type { ParseResponse, QualityCheck, QualityCheckSeverity, QualityReport } from "@/lib/types";

function worstOf(a: QualityCheckSeverity, b: QualityCheckSeverity): QualityCheckSeverity {
  const order: Record<QualityCheckSeverity, number> = { pass: 0, warn: 1, fail: 2 };
  return order[a] > order[b] ? a : b;
}

function mergeQualityReports(
  baseline: QualityReport,
  aiChecks: QualityCheck[]
): QualityReport {
  if (aiChecks.length === 0) return baseline;
  const checks = [
    ...baseline.checks.map((c) => ({ ...c, source: c.source ?? "rule" as const })),
    ...aiChecks,
  ];
  const passes = checks.filter((c) => c.severity === "pass").length;
  const warnings = checks.filter((c) => c.severity === "warn").length;
  const failures = checks.filter((c) => c.severity === "fail").length;
  const overall = checks.reduce<QualityCheckSeverity>(
    (acc, c) => worstOf(acc, c.severity),
    "pass"
  );
  return { overall, passes, warnings, failures, checks };
}

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let url: string;
  try {
    const body = (await request.json()) as { url?: unknown };
    if (typeof body.url !== "string" || !body.url.trim()) {
      return Response.json({ error: "Missing 'url' in request body" }, { status: 400 });
    }
    url = body.url.trim();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const { article, seed } = await parseGoogleDoc(url);

    // Image and link probes run in parallel — they're both network-bound and
    // independent of each other.
    const [imagesWithAccess, linkProbe] = await Promise.all([
      probeImageAccess(article.images),
      probeLinkReachability(article.links),
    ]);
    const enriched = { ...article, images: imagesWithAccess };

    const baselineQuality = runQualityChecks(enriched, undefined, linkProbe);
    const meta = await extractMeta(enriched, seed);
    // AI checks need the meta in context — run them after meta is known
    const aiChecks = await runAIQualityChecks(enriched, meta);
    const quality = mergeQualityReports(baselineQuality, aiChecks);

    const response: ParseResponse = { article: enriched, quality, meta };
    return Response.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}
