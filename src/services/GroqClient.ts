import { Capacitor } from '@capacitor/core';

export const GROQ_CHAT_ENDPOINT =
  'https://api.groq.com/openai/v1/chat/completions';

export interface GroqModelConfig {
  id: string;
  jsonMode: boolean;
}

export const GROQ_DEFAULT_CASCADE: GroqModelConfig[] = [
  { id: 'openai/gpt-oss-120b', jsonMode: true },
  { id: 'openai/gpt-oss-20b', jsonMode: true },
  { id: 'qwen/qwen3.8-27b', jsonMode: false },
];

export interface GroqJsonResult<T = any> {
  ok: boolean;
  data: T | null;
  modelUsed?: string;
  rateLimited: boolean;
}

const REQUEST_TIMEOUT_MS = 16000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function extractJsonString(raw: string): string {
  // Strip Qwen/reasoning <think>...</think> tags before scanning for JSON braces
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }

  const firstObj = withoutThink.indexOf('{');
  const firstArr = withoutThink.indexOf('[');
  let start = -1;
  let end = -1;

  if (firstArr >= 0 && (firstObj === -1 || firstArr < firstObj)) {
    start = firstArr;
    end = withoutThink.lastIndexOf(']');
  } else if (firstObj >= 0) {
    start = firstObj;
    end = withoutThink.lastIndexOf('}');
  }

  if (start >= 0 && end > start) {
    return withoutThink.slice(start, end + 1);
  }
  return withoutThink;
}

class GroqClientClass {
  // Auto-detects if the same-origin Cloudflare Worker exposes POST /api/groq
  private proxyStatus: 'unknown' | 'available' | 'unavailable' = 'unknown';

  private canTrySameOriginProxy(): boolean {
    if (typeof window === 'undefined') return false;
    if (Capacitor.isNativePlatform()) return false;
    const { protocol, hostname, port } = window.location;
    if (!protocol.startsWith('http')) return false;
    if (port === '8100' || hostname === 'localhost' || hostname === '127.0.0.1') {
      return false;
    }
    return this.proxyStatus !== 'unavailable';
  }

  private async fetchAttempt(
    url: string,
    headers: Record<string, string>,
    bodyPayload: any,
    timeoutMs: number
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async callSingleModel(
    modelCfg: GroqModelConfig,
    payload: {
      apiKey: string;
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      temperature: number;
      timeoutMs: number;
      allowProxy: boolean;
    }
  ): Promise<{
    res: Response | null;
    rateLimited: boolean;
    authError: boolean;
  }> {
    const bodyPayload: any = {
      model: modelCfg.id,
      temperature: payload.temperature,
      messages: payload.messages,
    };
    if (modelCfg.jsonMode) {
      bodyPayload.response_format = { type: 'json_object' };
    }

    // 1. Prefer same-origin Cloudflare Worker proxy when active (hides client key)
    if (payload.allowProxy && this.canTrySameOriginProxy()) {
      try {
        const proxyHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        const proxyRes = await this.fetchAttempt(
          '/api/groq',
          proxyHeaders,
          bodyPayload,
          payload.timeoutMs
        );
        const isProxyHeader =
          proxyRes.headers.get('x-apexam-proxy') === '1';
        if (isProxyHeader) {
          // If Worker lacks GROQ_API_KEY secret (503) or rejects auth (401/403), fall through cleanly to direct Groq fallback
          if (proxyRes.status !== 503 && proxyRes.status !== 401 && proxyRes.status !== 403) {
            this.proxyStatus = 'available';
            return {
              res: proxyRes,
              rateLimited: proxyRes.status === 429,
              authError: false,
            };
          }
          this.proxyStatus = 'unavailable';
        } else {
          // Static SPA deploy without Worker backend returns 404/405/text/html -> skip permanently this session
          this.proxyStatus = 'unavailable';
        }
      } catch {
        // Fallback smoothly to direct endpoint if proxy isn't deployed
        if (this.proxyStatus === 'unknown') {
          this.proxyStatus = 'unavailable';
        }
      }
    }

    // 2. Direct Groq REST endpoint fallback
    if (!payload.apiKey || !payload.apiKey.startsWith('gsk_')) {
      return { res: null, rateLimited: false, authError: true };
    }

    try {
      const res = await this.fetchAttempt(
        GROQ_CHAT_ENDPOINT,
        {
          Authorization: `Bearer ${payload.apiKey}`,
          'Content-Type': 'application/json',
        },
        bodyPayload,
        payload.timeoutMs
      );
      return {
        res,
        rateLimited: res.status === 429,
        authError: res.status === 401 || res.status === 403,
      };
    } catch {
      return { res: null, rateLimited: false, authError: false };
    }
  }

  async chatJsonCascade<T = any>(params: {
    apiKey: string;
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    temperature?: number;
    models?: GroqModelConfig[];
    timeoutMs?: number;
    allowProxy?: boolean;
  }): Promise<GroqJsonResult<T>> {
    const models = params.models || GROQ_DEFAULT_CASCADE;
    const temperature = params.temperature ?? 0.2;
    const timeoutMs = params.timeoutMs ?? REQUEST_TIMEOUT_MS;
    const allowProxy = params.allowProxy ?? true;

    let sawRateLimit = false;
    let firstRetryAfterMs = 1100;

    // Pass 1: try each distinct model bucket in the cascade
    for (const modelCfg of models) {
      const attempt = await this.callSingleModel(modelCfg, {
        apiKey: params.apiKey,
        messages: params.messages,
        temperature,
        timeoutMs,
        allowProxy,
      });

      if (attempt.rateLimited) {
        sawRateLimit = true;
        const rawRetry = attempt.res?.headers.get('retry-after');
        const parsedSec = rawRetry ? Number(rawRetry) : NaN;
        if (!Number.isNaN(parsedSec) && parsedSec > 0) {
          firstRetryAfterMs = Math.min(Math.max(parsedSec * 1000, 700), 2200);
        }
      }

      if (attempt.authError && (!attempt.res || !this.canTrySameOriginProxy())) {
        break;
      }

      const res = attempt.res;
      if (res && res.ok) {
        try {
          const json = await res.json();
          const rawContent = json?.choices?.[0]?.message?.content;
          if (typeof rawContent === 'string' && rawContent.trim()) {
            const parsed = JSON.parse(extractJsonString(rawContent)) as T;
            if (parsed !== null && parsed !== undefined) {
              return {
                ok: true,
                data: parsed,
                modelUsed: modelCfg.id,
                rateLimited: false,
              };
            }
          }
        } catch (parseErr) {
          console.warn(
            `Groq model ${modelCfg.id} returned invalid JSON, trying next:`,
            parseErr
          );
        }
      }
    }

    // Pass 2: if rate-limited across all buckets, do 1 brief jittered retry on lightweight model
    if (sawRateLimit) {
      const jitter = Math.floor(Math.random() * 350);
      await sleep(firstRetryAfterMs + jitter);
      const retryModel = models[1] || models[0];
      if (retryModel) {
        const retryAttempt = await this.callSingleModel(retryModel, {
          apiKey: params.apiKey,
          messages: params.messages,
          temperature,
          timeoutMs,
          allowProxy,
        });
        if (retryAttempt.res && retryAttempt.res.ok) {
          try {
            const json = await retryAttempt.res.json();
            const rawContent = json?.choices?.[0]?.message?.content;
            if (typeof rawContent === 'string' && rawContent.trim()) {
              const parsed = JSON.parse(extractJsonString(rawContent)) as T;
              if (parsed !== null && parsed !== undefined) {
                return {
                  ok: true,
                  data: parsed,
                  modelUsed: retryModel.id,
                  rateLimited: false,
                };
              }
            }
          } catch {
            // fall through to offline fallback
          }
        }
      }
    }

    return {
      ok: false,
      data: null,
      rateLimited: sawRateLimit,
    };
  }
}

export const GroqClient = new GroqClientClass();
