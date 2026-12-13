import type { AppEnv } from "../config";

/** GLM-5.3 Flash — reasoning + multimodal; llama-3.1-8b-instruct was deprecated. */
export const TEXT_MODEL = "@cf/zai-org/glm-5.3-flash";
export const REASONING_EFFORT = "high" as const;

function parseJsonLoose(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1] ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      // fall through
    }
  }
  try {
    return JSON.parse(candidate);
  } catch {
    return { text: candidate.slice(0, 4000) };
  }
}

function textFromAiResponse(response: unknown): string {
  if (typeof response === "string") return response;
  if (!response || typeof response !== "object") return JSON.stringify(response);
  const obj = response as Record<string, unknown>;
  if (typeof obj.response === "string") return obj.response;
  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const message = (choices[0] as { message?: { content?: unknown } }).message;
    if (typeof message?.content === "string") return message.content;
    if (Array.isArray(message?.content)) {
      return message.content
        .map((part) =>
          part && typeof part === "object" && "text" in part
            ? String((part as { text: unknown }).text)
            : "",
        )
        .join("");
    }
  }
  return JSON.stringify(response);
}

export async function extractStructured(
  env: AppEnv,
  markdown: string,
  prompt?: string,
  schema?: Record<string, unknown>,
  systemPrompt?: string,
): Promise<unknown> {
  const instruction =
    prompt ?? "Extract the main facts from this page as JSON with keys that match the content.";
  if (!env.AI?.run) {
    const heading = markdown.match(/^#\s+(.+)$/m)?.[1] ?? null;
    return {
      title: heading,
      excerpt: markdown.slice(0, 500),
      schema: schema ?? null,
      note: "Workers AI is not bound; returned a heuristic extract.",
    };
  }
  const response = await env.AI.run(TEXT_MODEL, {
    messages: [
      {
        role: "system",
        content: systemPrompt ?? "You extract structured data. Reply with JSON only.",
      },
      {
        role: "user",
        content: `${instruction}\n${schema ? `JSON schema: ${JSON.stringify(schema)}\n` : ""}Page:\n${markdown.slice(0, 12_000)}`,
      },
    ],
    reasoning_effort: REASONING_EFFORT,
  });
  return parseJsonLoose(textFromAiResponse(response));
}
