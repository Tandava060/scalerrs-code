"use client";

import { useState } from "react";
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  CheckIcon,
  ExternalLinkIcon,
  Heading2Icon,
  PencilIcon,
  Trash2Icon,
  TriangleAlertIcon,
  OctagonXIcon,
  XIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  QualityAnchor,
  QualityCheck,
  QualityCheckSeverity,
  QualityFix,
  QualityReport,
} from "@/lib/types";

const severityIcon: Record<QualityCheckSeverity, typeof CheckCircle2Icon> = {
  pass: CheckCircle2Icon,
  warn: TriangleAlertIcon,
  fail: OctagonXIcon,
};

const severityRing: Record<QualityCheckSeverity, string> = {
  pass: "ring-emerald-500/20 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300",
  warn: "ring-amber-500/20 bg-amber-500/5 text-amber-700 dark:text-amber-300",
  fail: "ring-rose-500/20 bg-rose-500/5 text-rose-700 dark:text-rose-300",
};

const severityLabel: Record<QualityCheckSeverity, string> = {
  pass: "Looks good",
  warn: "Heads up",
  fail: "Needs fixing",
};

type Props = {
  quality: QualityReport;
  onJump?: (anchor: QualityAnchor) => void;
  onFix?: (fix: QualityFix) => void;
};

const SEVERITY_ORDER: Record<QualityCheckSeverity, number> = {
  fail: 0,
  warn: 1,
  pass: 2,
};

export function QualityPanel({ quality, onJump, onFix }: Props) {
  const sortedChecks = [...quality.checks].sort((a, b) => {
    const diff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (diff !== 0) return diff;
    const aIsAi = a.source === "ai" ? 1 : 0;
    const bIsAi = b.source === "ai" ? 1 : 0;
    return aIsAi - bIsAi;
  });

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            Quality report
          </h2>
          <p className="mt-1 text-lg font-semibold">
            {severityLabel[quality.overall]}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Stat label="fail" value={quality.failures} tone="fail" />
          <Stat label="warn" value={quality.warnings} tone="warn" />
          <Stat label="pass" value={quality.passes} tone="pass" />
        </div>
      </header>
      <ul className="flex flex-col gap-2">
        {sortedChecks.map((check) => (
          <CheckRow key={check.id} check={check} onJump={onJump} onFix={onFix} />
        ))}
      </ul>
    </section>
  );
}

function CheckRow({
  check,
  onJump,
  onFix,
}: {
  check: QualityCheck;
  onJump?: Props["onJump"];
  onFix?: Props["onFix"];
}) {
  const Icon = severityIcon[check.severity];
  const isJumpable =
    !!check.anchor && check.severity !== "pass" && typeof onJump === "function";
  const hasFixes = !!check.fixes?.length && typeof onFix === "function";

  function handleJumpClick() {
    if (isJumpable) onJump!(check.anchor!);
  }

  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-xl p-3 text-left ring-1",
        severityRing[check.severity],
        isJumpable && "hover:ring-2"
      )}
    >
      <div
        role={isJumpable ? "button" : undefined}
        tabIndex={isJumpable ? 0 : undefined}
        onClick={handleJumpClick}
        onKeyDown={(e) => {
          if (!isJumpable) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleJumpClick();
          }
        }}
        className={cn(
          "flex gap-3",
          isJumpable && "cursor-pointer rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        )}
      >
        <Icon className="size-5 shrink-0" />
        <div className="flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              {check.label}
              {check.source === "ai" && (
                <span
                  className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary"
                  aria-label="AI finding"
                >
                  AI
                </span>
              )}
            </p>
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide opacity-80">
              {severityLabel[check.severity]}
              {isJumpable && <ArrowRightIcon className="size-3" />}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-foreground/80">{check.message}</p>
          {check.detail && (
            <p className="mt-1 text-xs text-muted-foreground">{check.detail}</p>
          )}
        </div>
      </div>
      {hasFixes && <FixRow fixes={check.fixes!} onFix={onFix!} />}
    </li>
  );
}

type InlineEditState =
  | { kind: "none" }
  | { kind: "link"; href: string }
  | {
      kind: "image";
      driveFileId: string | null;
      imageIndex: number;
      currentSrc: string;
    };

function FixRow({
  fixes,
  onFix,
}: {
  fixes: QualityFix[];
  onFix: (f: QualityFix) => void;
}) {
  // When the writer clicks "Edit URL" we expand an inline input instead of
  // calling onFix immediately — onFix only fires once they've typed a new URL
  // and confirmed.
  const [editing, setEditing] = useState<InlineEditState>({ kind: "none" });

  if (editing.kind === "link") {
    return (
      <div className="ml-8" onClick={(e) => e.stopPropagation()}>
        <InlineUrlEditor
          initialUrl={editing.href}
          onCancel={() => setEditing({ kind: "none" })}
          onSave={(newUrl) => {
            onFix({ kind: "edit-link", href: editing.href, newHref: newUrl });
            setEditing({ kind: "none" });
          }}
        />
      </div>
    );
  }

  if (editing.kind === "image") {
    return (
      <div className="ml-8" onClick={(e) => e.stopPropagation()}>
        <InlineUrlEditor
          initialUrl={editing.currentSrc}
          onCancel={() => setEditing({ kind: "none" })}
          onSave={(newSrc) => {
            onFix({
              kind: "image-edit-url",
              driveFileId: editing.driveFileId,
              imageIndex: editing.imageIndex,
              currentSrc: editing.currentSrc,
              newSrc,
            });
            setEditing({ kind: "none" });
          }}
        />
      </div>
    );
  }

  return (
    <div className="ml-8 flex flex-wrap items-center gap-1.5">
      {fixes.map((fix, i) => (
        <FixButton
          key={i}
          fix={fix}
          onClick={() => {
            if (fix.kind === "edit-link") {
              setEditing({ kind: "link", href: fix.href });
              return;
            }
            if (fix.kind === "image-edit-url") {
              setEditing({
                kind: "image",
                driveFileId: fix.driveFileId,
                imageIndex: fix.imageIndex,
                currentSrc: fix.currentSrc,
              });
              return;
            }
            if (fix.kind === "image-open-drive") {
              window.open(
                `https://drive.google.com/file/d/${fix.driveFileId}/view`,
                "_blank",
                "noopener,noreferrer"
              );
              return;
            }
            onFix(fix);
          }}
        />
      ))}
    </div>
  );
}

function FixButton({
  fix,
  onClick,
}: {
  fix: QualityFix;
  onClick: () => void;
}) {
  const meta = fixMeta(fix);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-background/60 px-2 py-0.5 text-[11px] font-medium ring-1 ring-current transition-colors hover:bg-background",
        meta.tone
      )}
    >
      {meta.icon}
      {meta.label}
    </button>
  );
}

function InlineUrlEditor({
  initialUrl,
  onCancel,
  onSave,
}: {
  initialUrl: string;
  onCancel: () => void;
  onSave: (url: string) => void;
}) {
  const [value, setValue] = useState(initialUrl);
  const trimmed = value.trim();
  const isValid = isHttpUrl(trimmed) && trimmed !== initialUrl;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (isValid) onSave(trimmed);
      }}
      onClick={(e) => e.stopPropagation()}
      className="flex flex-col gap-1.5 rounded-md bg-background/60 p-2 ring-1 ring-current"
    >
      <Input
        type="url"
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
        placeholder="https://..."
        autoFocus
        className="h-7 text-xs"
      />
      <div className="flex items-center gap-1">
        <button
          type="submit"
          disabled={!isValid}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 transition-colors",
            isValid
              ? "bg-foreground text-background ring-foreground/20 hover:bg-foreground/90"
              : "cursor-not-allowed bg-muted text-muted-foreground ring-border"
          )}
        >
          <CheckIcon className="size-3" />
          Save
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground ring-1 ring-border hover:bg-background"
        >
          <XIcon className="size-3" />
          Cancel
        </button>
        {value && !isHttpUrl(value.trim()) && (
          <span className="text-[10px] text-rose-600">Must be a valid http(s) URL.</span>
        )}
      </div>
    </form>
  );
}

function isHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function fixMeta(fix: QualityFix): {
  label: string;
  icon: React.ReactNode;
  tone: string;
} {
  switch (fix.kind) {
    case "demote-h1":
      return {
        label: "Demote to H2",
        icon: <Heading2Icon className="size-3" />,
        tone: "text-foreground/80",
      };
    case "edit-link":
      return {
        label: "Edit URL",
        icon: <PencilIcon className="size-3" />,
        tone: "text-foreground/80",
      };
    case "remove-link":
      return {
        label: "Remove link",
        icon: <Trash2Icon className="size-3" />,
        tone: "text-rose-700 dark:text-rose-300",
      };
    case "image-open-drive":
      return {
        label: "Fix in Drive",
        icon: <ExternalLinkIcon className="size-3" />,
        tone: "text-foreground/80",
      };
    case "image-edit-url":
      return {
        label: "Edit URL",
        icon: <PencilIcon className="size-3" />,
        tone: "text-foreground/80",
      };
    case "image-remove":
      return {
        label: "Remove image",
        icon: <Trash2Icon className="size-3" />,
        tone: "text-rose-700 dark:text-rose-300",
      };
  }
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: QualityCheckSeverity;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1",
        severityRing[tone]
      )}
    >
      <span className="font-semibold">{value}</span>
      <span className="opacity-70">{label}</span>
    </span>
  );
}
