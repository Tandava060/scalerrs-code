"use client";

import { useState } from "react";
import {
  CheckCircle2Icon,
  ExternalLinkIcon,
  ImageIcon,
  LinkIcon,
  OctagonXIcon,
  PencilIcon,
  ShoppingBagIcon,
  Trash2Icon,
  XIcon,
  ZoomInIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ArticleImage, ArticleLink } from "@/lib/types";

type Props = {
  images: ArticleImage[];
  productLinks: ArticleLink[];
  allLinks: ArticleLink[];
  /** Highlight this image briefly (driven by click-to-jump from quality checks). */
  flashImageId?: string | null;
  /** Remove the image's <img> from the cleanHtml. */
  onRemoveImage: (image: ArticleImage) => void;
  /** Scroll the editor preview to this image and pulse it. */
  onLocateImage: (image: ArticleImage) => void;
  /** Replace the image's src/data-drive-id with a new URL. */
  onChangeImageUrl: (image: ArticleImage, newUrl: string) => void;
};

export function AssetPanel({
  images,
  productLinks,
  allLinks,
  flashImageId,
  onRemoveImage,
  onLocateImage,
  onChangeImageUrl,
}: Props) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
        Assets & links
      </h2>

      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <ImageIcon className="size-4" />
          Images ({images.length})
        </h3>
        {images.length === 0 ? (
          <EmptyHint>No images detected.</EmptyHint>
        ) : (
          <ul className="flex flex-col gap-2">
            {images.map((image, idx) => (
              <ImageRow
                key={image.anchorId || image.driveFileId || `${image.src}-${idx}`}
                image={image}
                index={idx + 1}
                flash={flashImageId === image.anchorId}
                onRemove={() => onRemoveImage(image)}
                onLocate={() => onLocateImage(image)}
                onChangeUrl={(url) => onChangeImageUrl(image, url)}
              />
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <ShoppingBagIcon className="size-4" />
          Product links ({productLinks.length})
        </h3>
        {productLinks.length === 0 ? (
          <EmptyHint>No product links detected.</EmptyHint>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {productLinks.map((link, idx) => (
              <LinkRow key={`${link.href}-${idx}`} link={link} />
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <LinkIcon className="size-4" />
          All external links ({allLinks.length})
        </h3>
        {allLinks.length === 0 ? (
          <EmptyHint>No external links.</EmptyHint>
        ) : (
          <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1">
            {allLinks.map((link, idx) => (
              <LinkRow key={`${link.href}-${idx}-all`} link={link} dim />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ImageRow({
  image,
  index,
  flash,
  onRemove,
  onLocate,
  onChangeUrl,
}: {
  image: ArticleImage;
  index: number;
  flash: boolean;
  onRemove: () => void;
  onLocate: () => void;
  onChangeUrl: (url: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const driveOpenUrl = image.driveFileId
    ? `https://drive.google.com/file/d/${image.driveFileId}/view`
    : image.src;
  const currentDisplay = image.driveFileId
    ? `https://drive.google.com/file/d/${image.driveFileId}/view`
    : image.src;

  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-lg border border-border bg-background p-3 text-xs transition-all",
        flash && "ring-2 ring-primary ring-offset-2"
      )}
    >
      <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
        {index}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1">
          <StatusBadge ok={image.isDriveHosted} okLabel="Drive" failLabel="Not Drive" />
          {image.driveFileId && (
            <StatusBadge
              ok={image.isPubliclyAccessible === true}
              warn={image.isPubliclyAccessible === null}
              okLabel="Public"
              failLabel="Private"
              warnLabel="Unverified"
            />
          )}
          {!image.alt && (
            <span className="rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300">
              No alt
            </span>
          )}
        </div>
        <a
          href={driveOpenUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 block truncate text-[11px] text-foreground/80 hover:text-primary hover:underline"
        >
          {image.driveFileId ? `drive.google.com/file/d/${image.driveFileId}` : image.src}
        </a>
        {image.alt && (
          <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
            alt: {image.alt}
          </p>
        )}
        {editing ? (
          <UrlEditor
            initialUrl={currentDisplay}
            onCancel={() => setEditing(false)}
            onSave={(url) => {
              onChangeUrl(url);
              setEditing(false);
            }}
          />
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <Button size="xs" variant="ghost" onClick={onLocate} className="h-6 gap-1 px-1.5">
              <ZoomInIcon className="size-3" />
              Locate
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setEditing(true)}
              className="h-6 gap-1 px-1.5"
            >
              <PencilIcon className="size-3" />
              Edit URL
            </Button>
            <a
              href={driveOpenUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-foreground/80 hover:bg-muted hover:text-foreground"
            >
              <ExternalLinkIcon className="size-3" />
              {image.isPubliclyAccessible === false ? "Fix in Drive" : "Open in Drive"}
            </a>
            <Button
              size="xs"
              variant="ghost"
              onClick={onRemove}
              className="h-6 gap-1 px-1.5 text-rose-600 hover:bg-rose-500/10 hover:text-rose-700"
            >
              <Trash2Icon className="size-3" />
              Remove
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

function UrlEditor({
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
      className="mt-2 flex flex-col gap-1.5"
    >
      <Input
        type="url"
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
        placeholder="https://drive.google.com/file/d/…/view or any image URL"
        autoFocus
        className="h-7 text-xs"
      />
      <p className="text-[10px] leading-tight text-muted-foreground">
        Paste a Drive share URL, a Drive thumbnail URL, or any direct image URL.
      </p>
      <div className="flex items-center gap-1">
        <Button
          size="xs"
          type="submit"
          disabled={!isValid}
          className="h-6 gap-1 px-2"
        >
          <CheckCircle2Icon className="size-3" />
          Save URL
        </Button>
        <Button
          size="xs"
          type="button"
          variant="ghost"
          onClick={onCancel}
          className="h-6 gap-1 px-2 text-muted-foreground"
        >
          <XIcon className="size-3" />
          Cancel
        </Button>
        {value && !isHttpUrl(value.trim()) && (
          <span className="text-[10px] text-rose-600">
            Must be a valid http(s) URL.
          </span>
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

function LinkRow({ link, dim }: { link: ArticleLink; dim?: boolean }) {
  return (
    <li
      className={cn(
        "flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs",
        dim && "border-transparent bg-transparent"
      )}
    >
      <div className="min-w-0">
        {link.text && (
          <p className="truncate font-medium text-foreground/90">{link.text}</p>
        )}
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="block truncate text-[11px] text-muted-foreground hover:text-primary hover:underline"
        >
          {link.href}
        </a>
      </div>
      {link.isProductLink && (
        <span className="shrink-0 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300">
          Product
        </span>
      )}
    </li>
  );
}

function StatusBadge({
  ok,
  warn,
  okLabel,
  failLabel,
  warnLabel,
}: {
  ok: boolean;
  warn?: boolean;
  okLabel: string;
  failLabel: string;
  warnLabel?: string;
}) {
  if (warn) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300">
        {warnLabel ?? failLabel}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1",
        ok
          ? "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-300"
          : "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300"
      )}
    >
      {ok ? <CheckCircle2Icon className="size-2.5" /> : <OctagonXIcon className="size-2.5" />}
      {ok ? okLabel : failLabel}
    </span>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
      {children}
    </p>
  );
}
