export const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchWithTimeout(
    url: string,
    init: RequestInit = {},
    timeoutMs = 15000,
): Promise<Response> {
    const headers = new Headers(init.headers);
    if (!headers.has('User-Agent')) {
        headers.set('User-Agent', USER_AGENT);
    }
    return fetch(url, {
        ...init,
        headers,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });
}

export async function fetchJson<T>(
    url: string,
    init: RequestInit = {},
    timeoutMs = 15000,
): Promise<T> {
    const response = await fetchWithTimeout(url, init, timeoutMs);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    return (await response.json()) as T;
}

export async function fetchText(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<string> {
    const response = await fetchWithTimeout(url, init, timeoutMs);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    return response.text();
}
