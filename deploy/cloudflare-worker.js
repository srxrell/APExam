const GROQ_UPSTREAM = 'https://api.groq.com/openai/v1/chat/completions';
const OPEN_WS_TIMETABLE =
  'https://s3-ap-southeast-1.amazonaws.com/open-ws/weektimetable';
const MAX_ICS_BYTES = 1048576;

const ALLOWED_MODELS = new Set([
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
]);

function isAllowedIcsUrl(parsedUrl) {
  if (parsedUrl.protocol !== 'https:') return false;
  if (parsedUrl.username || parsedUrl.password) return false;
  if (parsedUrl.port && parsedUrl.port !== '443') return false;

  const host = parsedUrl.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(':')
  ) {
    return false;
  }

  const path = parsedUrl.pathname.toLowerCase();
  return (
    host === 'apu.edu.my' ||
    host.endsWith('.apu.edu.my') ||
    host === 'apiit.edu.my' ||
    host.endsWith('.apiit.edu.my') ||
    path.includes('export_execute.php') ||
    path.endsWith('.ics')
  );
}

function proxyJsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Apexam-Proxy': '1',
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Proxied Groq AI endpoint (keeps GROQ_API_KEY in Cloudflare Secrets)
    if (url.pathname === '/api/groq') {
      if (request.method !== 'POST') {
        return proxyJsonResponse({ error: 'Method Not Allowed' }, 405);
      }

      const apiKey = env?.GROQ_API_KEY;
      if (!apiKey) {
        return proxyJsonResponse(
          { error: 'GROQ_API_KEY secret is not configured on Worker' },
          503
        );
      }

      const rawBody = await request.text();
      if (!rawBody || rawBody.length > 120000) {
        return proxyJsonResponse({ error: 'Invalid or oversized payload' }, 413);
      }

      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return proxyJsonResponse({ error: 'Malformed JSON body' }, 400);
      }

      const model = ALLOWED_MODELS.has(payload?.model)
        ? payload.model
        : 'openai/gpt-oss-20b';

      const sanitized = {
        model,
        temperature:
          typeof payload?.temperature === 'number'
            ? Math.min(Math.max(payload.temperature, 0), 1)
            : 0.2,
        messages: Array.isArray(payload?.messages)
          ? payload.messages.slice(0, 6)
          : [],
      };
      if (payload?.response_format) {
        sanitized.response_format = payload.response_format;
      }

      try {
        const upstream = await fetch(GROQ_UPSTREAM, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(sanitized),
        });

        const text = await upstream.text();
        const extraHeaders = {};
        const retryAfter = upstream.headers.get('retry-after');
        if (retryAfter) {
          extraHeaders['Retry-After'] = retryAfter;
        }
        return proxyJsonResponse(text, upstream.status, extraHeaders);
      } catch {
        return proxyJsonResponse({ error: 'Upstream AI timeout' }, 502);
      }
    }

    // 2. Proxied APU Public Timetable Feed (solves browser CORS for all intakes)
    if (url.pathname === '/api/open-ws/weektimetable') {
      try {
        const upstream = await fetch(OPEN_WS_TIMETABLE, {
          cf: { cacheTtl: 300, cacheEverything: true },
        });
        if (!upstream.ok) {
          return new Response(JSON.stringify({ error: 'Feed unavailable' }), {
            status: upstream.status,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(upstream.body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
          },
        });
      } catch {
        return new Response(JSON.stringify({ error: 'Upstream fetch failed' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 2b. Proxied Moodle Calendar (.ics) feed (strictly SSRF-filtered, read-only)
    if (url.pathname === '/api/ics-proxy') {
      if (request.method !== 'GET') {
        return proxyJsonResponse({ error: 'Method Not Allowed' }, 405);
      }

      const rawTarget = (url.searchParams.get('url') || '').trim();
      if (!rawTarget) {
        return proxyJsonResponse({ error: 'Missing url query parameter' }, 400);
      }

      const normalizedTarget = rawTarget.toLowerCase().startsWith('webcal://')
        ? `https://${rawTarget.slice(9)}`
        : rawTarget;

      let targetUrl;
      try {
        targetUrl = new URL(normalizedTarget);
      } catch {
        return proxyJsonResponse({ error: 'Invalid calendar URL' }, 400);
      }

      if (!isAllowedIcsUrl(targetUrl)) {
        return proxyJsonResponse(
          { error: 'URL host or format is not allowed for calendar sync' },
          403
        );
      }

      try {
        const upstream = await fetch(targetUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            Accept: 'text/calendar, text/plain;q=0.9',
            'User-Agent': 'APExam-CalendarSync/1.0',
          },
        });

        if (upstream.status >= 300 && upstream.status < 400) {
          return proxyJsonResponse(
            {
              error:
                'Moodle URL redirected (token may be expired or requires browser login). Use Export (.ics) file in Moodle Calendar instead.',
            },
            422
          );
        }

        if (!upstream.ok) {
          return proxyJsonResponse(
            { error: `Calendar feed returned HTTP ${upstream.status}` },
            upstream.status
          );
        }

        const contentLen = Number(upstream.headers.get('content-length') || 0);
        if (contentLen > MAX_ICS_BYTES) {
          return proxyJsonResponse({ error: 'Calendar feed too large' }, 413);
        }

        const text = await upstream.text();
        if (text.length > MAX_ICS_BYTES) {
          return proxyJsonResponse({ error: 'Calendar feed too large' }, 413);
        }
        if (!text.includes('BEGIN:VCALENDAR')) {
          return proxyJsonResponse(
            { error: 'Upstream response is not a valid .ics calendar' },
            422
          );
        }

        return new Response(text, {
          status: 200,
          headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Cache-Control': 'private, max-age=120',
            'X-Apexam-Proxy': '1',
          },
        });
      } catch {
        return proxyJsonResponse({ error: 'Failed to fetch calendar URL' }, 502);
      }
    }

    // 3. Static SPA assets fallback
    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
