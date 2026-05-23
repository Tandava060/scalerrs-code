"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { CheckIcon, PencilIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ParsedArticle } from "@/lib/types";

export type ArticlePreviewHandle = {
  /** Get a live snapshot of the editable HTML (in case a keystroke hasn't fired yet). */
  getHtml: () => string;
  /** Scroll a CSS-selector target in the editor into view + flash it. */
  scrollToSelector: (selector: string) => boolean;
  /** Scroll the first/last element of the editor body into view. */
  scrollToEdge: (edge: "top" | "bottom") => void;
  /** Find a heading whose text starts with `prefix` and scroll to it. */
  scrollToHeadingByText: (prefix: string) => boolean;
  /** Focus the editor (no-op if not in edit mode). */
  focus: () => void;
};

type Props = {
  article: ParsedArticle;
  editedHtml: string;
  onEdit: (html: string) => void;
  onReset: () => void;
  isRechecking: boolean;
};

const STYLE_BLOCK_RE = /^(<style[^>]*>[\s\S]*?<\/style>\s*)?([\s\S]*)$/i;

function splitStyleAndBody(html: string): { styleBlock: string; body: string } {
  const m = html.match(STYLE_BLOCK_RE);
  if (!m) return { styleBlock: "", body: html };
  return { styleBlock: m[1] ?? "", body: m[2] ?? "" };
}

export const ArticlePreview = forwardRef<ArticlePreviewHandle, Props>(function ArticlePreview(
  {
    article,
    editedHtml,
    onEdit,
    onReset,
    isRechecking,
  },
  ref
) {
  const [editing, setEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<string>("rendered");
  const editorRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // HTML source tab edits just the body — the writer doesn't want to touch
  // Google Docs' scoped CSS. We split it out, edit the body, and re-attach.
  const { styleBlock, body: bodyHtmlOnly } = useMemo(
    () => splitStyleAndBody(editedHtml),
    [editedHtml]
  );

  function switchToEditableThen(action: () => void): void {
    setActiveTab("rendered");
    window.setTimeout(action, 80);
  }

  useImperativeHandle(
    ref,
    () => ({
      getHtml: () => editorRef.current?.innerHTML ?? editedHtml,
      scrollToSelector: (selector) => {
        let resolved = false;
        switchToEditableThen(() => {
          const root = editorRef.current;
          if (!root) return;
          try {
            const target = root.querySelector(selector) as HTMLElement | null;
            if (!target) return;
            flashElement(target);
            target.scrollIntoView({ behavior: "smooth", block: "center" });
            resolved = true;
          } catch {
            /* swallow */
          }
        });
        try {
          document.createDocumentFragment().querySelector(selector);
          return true;
        } catch {
          return resolved;
        }
      },
      scrollToEdge: (edge) => {
        switchToEditableThen(() => {
          const root = editorRef.current;
          if (!root) return;
          const targetEl =
            edge === "top" ? root.firstElementChild : root.lastElementChild;
          (targetEl as HTMLElement | null)?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        });
      },
      scrollToHeadingByText: (prefix) => {
        switchToEditableThen(() => {
          const root = editorRef.current;
          if (!root) return;
          const norm = prefix.trim().toLowerCase();
          const headings = root.querySelectorAll("h1, h2, h3, h4, h5, h6");
          for (const h of headings) {
            const text = (h.textContent ?? "").trim().toLowerCase();
            if (text.startsWith(norm) || text === norm) {
              flashElement(h as HTMLElement);
              (h as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
              return;
            }
          }
        });
        return true;
      },
      focus: () => {
        setActiveTab("rendered");
        requestAnimationFrame(() => editorRef.current?.focus());
      },
    }),
    [editedHtml]
  );

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== editedHtml) {
      editorRef.current.innerHTML = editedHtml;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.sourceUrl]);

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== editedHtml) {
      editorRef.current.innerHTML = editedHtml;
    }
  }, [editedHtml]);

  function handleToggleEdit() {
    if (editing && editorRef.current) {
      onEdit(editorRef.current.innerHTML);
    }
    setEditing((v) => !v);
    if (!editing) setActiveTab("rendered");
  }

  function handleReset() {
    onReset();
    if (editorRef.current) {
      editorRef.current.innerHTML = article.cleanHtml;
    }
  }

  function handleHtmlSourceEdit(nextBody: string) {
    onEdit(styleBlock + nextBody);
  }

  const isDirty = editedHtml !== article.cleanHtml;

  return (
    <section className="flex h-full flex-col rounded-2xl border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border p-4">
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            Article preview
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {article.wordCount.toLocaleString()} words • {article.headings.length} headings •{" "}
            {article.images.length} images
            {isRechecking && (
              <span className="ml-2 inline-flex items-center gap-1 text-primary">
                <span className="inline-block size-1.5 animate-pulse rounded-full bg-primary" />
                rechecking…
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {isDirty && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="gap-1.5 text-muted-foreground"
            >
              <RotateCcwIcon className="size-3.5" />
              Reset
            </Button>
          )}
          <Button
            variant={editing ? "default" : "outline"}
            size="sm"
            onClick={handleToggleEdit}
            className="gap-1.5"
          >
            {editing ? <CheckIcon className="size-3.5" /> : <PencilIcon className="size-3.5" />}
            {editing ? "Done" : "Edit"}
          </Button>
        </div>
      </header>
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as string)} className="flex-1 gap-0">
        <TabsList variant="line" className="self-start border-b border-border px-4">
          <TabsTrigger value="rendered">Editable</TabsTrigger>
          <TabsTrigger value="html">HTML source</TabsTrigger>
          <TabsTrigger value="raw">Output</TabsTrigger>
        </TabsList>
        <TabsContent value="rendered" className="overflow-y-auto p-6" ref={scrollContainerRef}>
          <div
            ref={editorRef}
            contentEditable={editing}
            suppressContentEditableWarning
            spellCheck={editing}
            onInput={(e) => onEdit((e.currentTarget as HTMLDivElement).innerHTML)}
            onBlur={(e) => onEdit((e.currentTarget as HTMLDivElement).innerHTML)}
            className={cn(
              isCarbonCopy(editedHtml) ? "article-doc-render" : "article-content",
              "min-h-32 rounded-md outline-none",
              editing &&
                "bg-amber-50/40 ring-2 ring-amber-300/60 focus:ring-amber-400 dark:bg-amber-500/5"
            )}
            dangerouslySetInnerHTML={{ __html: editedHtml }}
          />
        </TabsContent>
        <TabsContent value="html" className="flex flex-col overflow-hidden p-0">
          <div className="border-b border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
            Edit the article body markup directly. Use this to fix the H1, swap tags, or tidy up
            structure. Google Docs CSS (scoped) and meta tags are managed automatically and not
            shown here.
          </div>
          <Textarea
            value={bodyHtmlOnly}
            onChange={(e) => handleHtmlSourceEdit(e.currentTarget.value)}
            spellCheck={false}
            className="min-h-[60vh] flex-1 resize-none rounded-none border-0 bg-muted/20 font-mono text-[11px] leading-relaxed text-foreground/80 focus-visible:ring-0"
          />
        </TabsContent>
        <TabsContent value="raw" className="overflow-y-auto p-4">
          <div className="mb-2 text-[11px] text-muted-foreground">
            Exactly what the <strong>Copy HTML</strong> button copies and what the publish payload
            sends. Self-contained: scoped Google Docs CSS + body, with all the QA edits applied.
          </div>
          <pre className="whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-[11px] leading-relaxed text-foreground/70">
            {editedHtml}
          </pre>
        </TabsContent>
      </Tabs>
    </section>
  );
});

function isCarbonCopy(html: string): boolean {
  return html.trimStart().toLowerCase().startsWith("<style");
}

function flashElement(el: HTMLElement) {
  const previousOutline = el.style.outline;
  const previousTransition = el.style.transition;
  const previousBg = el.style.backgroundColor;
  el.style.transition = "outline 200ms ease, background-color 600ms ease";
  el.style.outline = "3px solid rgb(245 158 11)";
  el.style.backgroundColor = "rgba(254, 243, 199, 0.6)";
  window.setTimeout(() => {
    el.style.outline = previousOutline;
    el.style.backgroundColor = previousBg;
    window.setTimeout(() => {
      el.style.transition = previousTransition;
    }, 700);
  }, 1400);
}
