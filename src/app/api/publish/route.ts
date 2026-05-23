import { NextRequest } from "next/server";
import type { PublishPayload, PublishResponse } from "@/lib/types";

export const runtime = "nodejs";

function isPlatform(value: unknown): value is PublishPayload["platform"] {
  return value === "wordpress" || value === "shopify";
}

export async function POST(request: NextRequest) {
  let payload: PublishPayload;
  try {
    const body = (await request.json()) as Partial<PublishPayload>;
    if (
      !isPlatform(body.platform) ||
      typeof body.metaTitle !== "string" ||
      typeof body.metaDescription !== "string" ||
      typeof body.articleTitle !== "string" ||
      typeof body.articleHtml !== "string"
    ) {
      return Response.json(
        { error: "Missing or invalid fields. Need platform, metaTitle, metaDescription, articleTitle, articleHtml." },
        { status: 400 }
      );
    }
    payload = {
      platform: body.platform,
      metaTitle: body.metaTitle,
      metaDescription: body.metaDescription,
      articleTitle: body.articleTitle,
      articleHtml: body.articleHtml,
    };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Simulate the network round-trip a real CMS upload would make.
  await new Promise((resolve) => setTimeout(resolve, 600));

  const postId =
    payload.platform === "wordpress"
      ? `wp_${Date.now().toString(36)}`
      : `shop_${Date.now().toString(36)}`;
  const previewUrl =
    payload.platform === "wordpress"
      ? `https://example.com/blog/${slugify(payload.articleTitle)}`
      : `https://example.myshopify.com/blogs/news/${slugify(payload.articleTitle)}`;

  const response: PublishResponse = {
    ok: true,
    platform: payload.platform,
    postId,
    publishedAt: new Date().toISOString(),
    previewUrl,
    echo: payload,
  };

  return Response.json(response);
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60);
}
