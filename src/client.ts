// A small client for the Eased HTTP API (https://eased.ai/docs/).

export const DEFAULT_BASE_URL = 'https://app.eased.ai/v1';

/** An error answer from the API, or a failure to reach it. */
export class EasedError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'EasedError';
  }
}

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  userAgent?: string;
  /** Replaces the global fetch, for tests. */
  fetch?: typeof fetch;
}

/**
 * Checks the API address. The key is sent to it with every call, so it must
 * be HTTPS; plain HTTP is allowed only for this machine.
 */
export function checkBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EasedError('EASED_API_URL is not a valid address');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new EasedError('EASED_API_URL must start with https://');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new EasedError('EASED_API_URL must not hold a login, a query or a fragment');
  }
  return url.href.replace(/\/+$/, '');
}

export class EasedClient {
  readonly baseUrl: string;
  readonly #apiKey: string;
  readonly #userAgent: string;
  readonly #fetch: typeof fetch;

  constructor(options: ClientOptions) {
    if (!options.apiKey) throw new EasedError('no API key');
    this.#apiKey = options.apiKey;
    this.baseUrl = checkBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);
    this.#userAgent = options.userAgent ?? 'eased-mcp';
    this.#fetch = options.fetch ?? fetch;
  }

  /** Takes the key out of text that is about to be shown. */
  redact(text: string): string {
    return text.split(this.#apiKey).join('[key]');
  }

  async request(method: string, path: string, body?: unknown, timeoutMs = 60_000): Promise<unknown> {
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(this.baseUrl + path, {
        method,
        headers: {
          authorization: `Bearer ${this.#apiKey}`,
          'user-agent': this.#userAgent,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      text = await response.text();
    } catch (cause) {
      const name = cause instanceof Error ? cause.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new EasedError(`no answer from Eased after ${Math.round(timeoutMs / 1000)} s`);
      }
      const why = cause instanceof Error ? cause.message : String(cause);
      throw new EasedError(this.redact(`could not reach Eased: ${why}`));
    }

    let data: unknown;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = undefined;
    }
    if (!response.ok) {
      const said =
        data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : text.slice(0, 300) || response.statusText;
      throw new EasedError(this.redact(`${response.status}: ${said}${hint(response.status)}`), response.status);
    }
    if (data === undefined) throw new EasedError('Eased sent an answer that is not JSON', response.status);
    return data;
  }
}

function hint(status: number): string {
  if (status === 401) return ' (the API key is missing, wrong or revoked; check EASED_API_KEY)';
  if (status === 404) return ' (the sandbox is not yours or no longer exists)';
  return '';
}
