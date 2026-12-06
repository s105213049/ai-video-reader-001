/**
 * Server-only OpenAI helper for transcript summaries (Chat Completions over fetch —
 * no SDK needed for one call). Reads OPENAI_API_KEY from Vercel env.
 */

// Cheapest current tier; override with OPENAI_SUMMARY_MODEL without a code change.
const DEFAULT_MODEL = "gpt-6-luna";

// Keep very long transcripts within a sane prompt size (~2 h of speech).
const MAX_TRANSCRIPT_CHARS = 120_000;

const LANGUAGE_INSTRUCTIONS: Record<string, string> = {
  zh: "Write the summary in Traditional Chinese (繁體中文, Taiwan usage).",
  en: "Write the summary in English.",
  ja: "Write the summary in Japanese.",
};

export async function summarizeTranscript(transcript: string, language: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not set (server-only env var in Vercel).");
  }

  const text =
    transcript.length > MAX_TRANSCRIPT_CHARS
      ? `${transcript.slice(0, MAX_TRANSCRIPT_CHARS)}\n…[transcript truncated]`
      : transcript;

  const system = [
    "You summarize video transcripts so a viewer can grasp the content in 30 seconds.",
    "The transcript comes from speech recognition and may contain mis-heard words; infer the intended meaning (e.g. product or tool names) from context.",
    LANGUAGE_INSTRUCTIONS[language] ?? "Write the summary in the transcript's language.",
    "Output plain text in exactly this shape, no markdown headings or bold:",
    "TL;DR: <one sentence>",
    "",
    "Key takeaways:",
    "- <point>",
    "(3 to 6 points, each one short sentence)",
  ].join("\n");

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_SUMMARY_MODEL || DEFAULT_MODEL,
      messages: [
        { role: "system", content: system },
        { role: "user", content: `Transcript:\n\n${text}` },
      ],
      max_completion_tokens: 1200,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`OpenAI ${res.status}: ${body?.error?.message ?? "request failed"}`);
  }
  const summary: unknown = body?.choices?.[0]?.message?.content;
  if (typeof summary !== "string" || !summary.trim()) {
    throw new Error("OpenAI returned an empty summary");
  }
  return summary.trim();
}
