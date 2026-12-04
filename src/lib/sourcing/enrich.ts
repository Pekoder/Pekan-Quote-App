import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import { log } from "../log";
import type { TriviaQuestion } from "./opentdb";

/**
 * Optional polish with Claude: when ANTHROPIC_API_KEY is set, one request per generated quiz
 * writes a title, a one-line description and a short explanation for each question, and flags
 * questions whose stated answer looks wrong, dated or ambiguous so they are dropped.
 * Without a key (or if the call fails) the caller falls back to plain template text.
 */

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

const EnrichmentSchema = z.object({
  title: z.string().describe("Catchy quiz title, at most 40 characters, no emoji"),
  description: z.string().describe("One inviting sentence, at most 110 characters"),
  questions: z.array(
    z.object({
      index: z.number().int().describe("The question's index from the input"),
      keep: z.boolean().describe("false if the stated answer is wrong, outdated, ambiguous or the question is offensive"),
      explanation: z.string().describe("1–2 factual sentences (max 280 characters) explaining why the answer is correct"),
    }),
  ),
});

export type Enrichment = z.infer<typeof EnrichmentSchema>;

export function enrichmentEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY) && !/^(0|false|off|no)$/i.test(process.env.AI_ENRICHMENT ?? "true");
}

const SYSTEM = `You edit questions for World Knowledge Quiz, a short general-knowledge quiz app played on phones.
For each multiple-choice question you receive, check the marked answer with your own knowledge and write a brief explanation a curious adult would enjoy: why the answer is right, plus one interesting detail if it fits. Stay factual; do not invent statistics or dates you are unsure of.
Set keep to false when the marked answer is wrong or disputed, when the question depends on a date that has passed (for example "current" champions or record holders), when more than one option could be correct, or when the question is offensive or trivial to the point of being meaningless.
Then write a title and a one-sentence description for the quiz built from the questions you keep.`;

export async function enrichQuestions(
  questions: TriviaQuestion[],
  topicLabel: string,
  client: Pick<Anthropic, "beta"> = new Anthropic({ timeout: 50_000, maxRetries: 1 }),
): Promise<Enrichment | null> {
  const listing = questions
    .map(
      (q, i) =>
        `${i}. ${q.prompt}\n   Marked answer: ${q.correct}\n   Other options: ${q.incorrect.join(" | ")}\n   Category: ${q.category}`,
    )
    .join("\n");
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(EnrichmentSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: `Quiz theme: ${topicLabel}\n\nQuestions:\n${listing}` }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      log.warn("sourcing.enrich_unusable", { stopReason: response.stop_reason });
      return null;
    }
    return response.parsed_output;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) log.error("sourcing.enrich_auth_failed", {});
    else if (err instanceof Anthropic.RateLimitError) log.warn("sourcing.enrich_rate_limited", {});
    else if (err instanceof Anthropic.APIError) log.warn("sourcing.enrich_api_error", { status: err.status, error: err.message });
    else log.warn("sourcing.enrich_failed", { error: (err as Error).message });
    return null;
  }
}
