import OpenAI from "openai";
import { logger } from "../logger";

/**
 * OpenAI image-generation client (Task #82). Lives outside the
 * LLMProvider registry because LLMProvider only models text/chat —
 * images have a different request/response shape and don't share the
 * `messages[]` interface.
 *
 * Wired via the AI Integrations proxy (no extra key needed).
 */

let _client: OpenAI | null = null;
function getClient(): OpenAI {
  if (_client) return _client;
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseURL || !apiKey) {
    throw new Error(
      "OpenAI integration not configured (AI_INTEGRATIONS_OPENAI_*). " +
        "Add the OpenAI integration to enable image generation.",
    );
  }
  _client = new OpenAI({ baseURL, apiKey });
  return _client;
}

export type ImageSize = "1024x1024" | "1024x1536" | "1536x1024";

export interface GeneratedImage {
  /** Base64-encoded PNG. The route handler is responsible for storing it. */
  b64: string;
  /** Echoed back for caller convenience. */
  size: ImageSize;
}

export async function generateImage(opts: {
  modelId: string;
  prompt: string;
  size?: ImageSize;
  n?: number;
}): Promise<GeneratedImage[]> {
  const client = getClient();
  const size: ImageSize = opts.size ?? "1024x1024";
  const n = opts.n ?? 1;
  try {
    const result = await client.images.generate({
      model: opts.modelId,
      prompt: opts.prompt,
      size,
      n,
    });
    const out: GeneratedImage[] = [];
    for (const item of result.data ?? []) {
      if (item.b64_json) out.push({ b64: item.b64_json, size });
    }
    if (out.length === 0) {
      throw new Error("Image generation returned no data");
    }
    return out;
  } catch (err) {
    logger.error({ err, modelId: opts.modelId }, "openai image generation failed");
    throw err;
  }
}
