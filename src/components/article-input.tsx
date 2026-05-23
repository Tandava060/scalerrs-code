"use client";

import { useState, FormEvent } from "react";
import { LinkIcon, Loader2Icon, PlayIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Props = {
  loading: boolean;
  defaultUrl?: string;
  onSubmit: (url: string) => void;
};

export function ArticleInput({ loading, defaultUrl = "", onSubmit }: Props) {
  const [url, setUrl] = useState(defaultUrl);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!url.trim() || loading) return;
    onSubmit(url.trim());
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center"
    >
      <div className="flex flex-1 items-center gap-2 rounded-lg border border-input bg-background pl-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <LinkIcon className="size-4 shrink-0 text-muted-foreground" />
        <Input
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value)}
          placeholder="Paste a public Google Doc URL, e.g. https://docs.google.com/document/d/…"
          className="h-10 border-0 px-2 text-sm focus-visible:border-0 focus-visible:ring-0"
          disabled={loading}
          autoFocus
        />
      </div>
      <Button
        type="submit"
        size="lg"
        disabled={loading || !url.trim()}
        className="h-10 gap-2 px-4"
      >
        {loading ? (
          <Loader2Icon className="size-4 animate-spin" />
        ) : (
          <PlayIcon className="size-4" />
        )}
        {loading ? "Analysing…" : "Run QA"}
      </Button>
    </form>
  );
}
