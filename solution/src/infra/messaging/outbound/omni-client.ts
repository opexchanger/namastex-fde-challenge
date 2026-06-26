/**
 * Low-level client for the omni REST API — the proactive send path (POST /api/v2/messages/send).
 * In production it points at the real omni; under the emulator, at the mock that captures sends.
 * The outbound gateway adapters (messaging, ops) wrap this; nothing domain-facing lives here.
 *
 * Config (URL/key/instance) is INJECTED, not read from env: the composition root validates it
 * (src/config.ts) and hands it to the gateway adapters, which pass it here on each call.
 */

/** omni REST connection config — sourced from the validated `Config` at the composition root. */
export interface OmniClientConfig {
  apiUrl: string;
  apiKey: string;
  instanceId: string;
}

export interface SendMessageBody {
  instanceId: string;
  to: string; // phone, JID or chatId
  text: string;
  replyTo?: string;
}

export interface SendResult {
  ok: boolean;
  id?: string;
  status?: string;
  error?: string;
}

export interface SendOpts {
  instanceId?: string;
  replyTo?: string;
}

/** Send a message to a destination (JID/phone/chatId) via omni. */
export async function handleRequest(
  config: OmniClientConfig,
  to: string,
  text: string,
  opts: SendOpts = {},
): Promise<SendResult> {
  const body: SendMessageBody = {
    instanceId: opts.instanceId ?? config.instanceId,
    to,
    text,
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
  };
  try {
    const res = await fetch(`${config.apiUrl}/api/v2/messages/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": config.apiKey,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
    };
    return { ok: true, id: data.id, status: data.status };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "erro de rede",
    };
  }
}
