"use client";

import { useState } from "react";
import { CheckIcon, ClipboardIcon, Loader2Icon, SendIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { PublishPayload, PublishResponse, QualityReport } from "@/lib/types";

type Props = {
  metaTitle: string;
  metaDescription: string;
  articleTitle: string;
  articleHtml: string;
  quality: QualityReport;
};

export function PublishPanel({
  metaTitle,
  metaDescription,
  articleTitle,
  articleHtml,
  quality,
}: Props) {
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);

  const blocked = quality.failures > 0;

  async function handlePublish() {
    setPublishing(true);
    const payload: PublishPayload = {
      platform: "wordpress",
      metaTitle,
      metaDescription,
      articleTitle,
      // The full self-contained carbon copy — what you see in Editable is
      // what ships. The body wrapper carries the `.article-doc-render` scope
      // class so the inline `<style>` block applies wherever it's rendered.
      articleHtml,
    };
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as PublishResponse | { error: string };
      if (!res.ok || !("ok" in json)) {
        const errMsg = "error" in json ? json.error : "Publish failed";
        toast.error(errMsg);
        return;
      }
      toast.success("Article uploaded to WordPress");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setPublishing(false);
    }
  }

  async function handleCopyHtml() {
    try {
      await navigator.clipboard.writeText(articleHtml);
      setCopied(true);
      toast.success("Article HTML copied to clipboard");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed. Your browser blocked clipboard access.");
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <header>
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          Publish
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Upload the article to WordPress, or copy the HTML to paste into the editor manually.
        </p>
      </header>

      {blocked && (
        <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3 text-xs text-rose-700 dark:text-rose-300">
          {quality.failures} failing check{quality.failures === 1 ? "" : "s"}. Fix them before publishing.
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          size="lg"
          onClick={handlePublish}
          disabled={publishing || blocked}
          className="h-10 flex-1 gap-2"
        >
          {publishing ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : (
            <SendIcon className="size-4" />
          )}
          {publishing ? "Uploading…" : "Publish to WordPress"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={handleCopyHtml}
          className="h-10 gap-2"
        >
          {copied ? <CheckIcon className="size-4" /> : <ClipboardIcon className="size-4" />}
          {copied ? "Copied" : "Copy HTML"}
        </Button>
      </div>
    </section>
  );
}
