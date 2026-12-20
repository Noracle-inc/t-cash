import { ProviderError } from './contracts.mjs';

export async function providerFetch(provider, url, options = {}, retries = 2) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {...options, signal:AbortSignal.timeout(15_000)});
      const body = await response.json().catch(() => ({}));
      if (response.ok) return {response, body};
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < retries) {
        const retryAfter = Math.min(5000, Math.max(250, Number(response.headers.get('retry-after')) * 1000 || (250 * 2 ** attempt)));
        await new Promise(resolve => setTimeout(resolve, retryAfter)); continue;
      }
      throw new ProviderError(provider, body.error_code || body.error || `http_${response.status}`, 'The financial-data provider request failed.', retryable);
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (attempt < retries) { await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt)); continue; }
      throw new ProviderError(provider,'network_error','The financial-data provider could not be reached.',true);
    }
  }
}

export const jsonPost = (body, headers = {}) => ({method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
