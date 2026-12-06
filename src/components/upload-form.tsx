"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const languages = [
  { value: "zh", label: "中文 (zh)" },
  { value: "en", label: "English (en)" },
  { value: "ja", label: "日本語 (ja)" },
];

/** Posts a new job to /api/jobs, then refreshes the server-rendered job list. */
export function UploadForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("zh");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noCredits, setNoCredits] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNoCredits(false);
    setLoading(true);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_source_url: url.trim(),
          topic: topic.trim() || null,
          language,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 402) {
        setNoCredits(true);
        return;
      }
      if (!res.ok) {
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setUrl("");
      setTopic("");
      toast.success("Job submitted — it will appear in the list above.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      <div className="space-y-2">
        <Label htmlFor="video-url">Video URL</Label>
        <Input
          id="video-url"
          type="url"
          required
          placeholder="Direct mp4 / mp3 URL (e.g. CloudFront, Vimeo, Internet Archive)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="h-11"
        />
        <p className="text-xs text-muted-foreground">
          YouTube links aren't supported yet — use a direct media link.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <div className="space-y-2">
          <Label htmlFor="topic">Topic (optional)</Label>
          <Input
            id="topic"
            placeholder="e.g. Tech podcast — useful context for the model"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="h-11"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="language">Language</Label>
          <select
            id="language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
          >
            {languages.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {noCredits && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          You don't have enough credits —{" "}
          <Link href="/credits" className="font-semibold underline">
            Buy credits
          </Link>
        </p>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <Button type="submit" variant="hero" size="lg" disabled={loading}>
        {loading && <Loader2 className="animate-spin" />}
        Transcribe
      </Button>
    </form>
  );
}
