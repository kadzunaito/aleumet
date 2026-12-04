import type { Language } from './i18n';
export type SectionKey = 'simple' | 'summary' | 'keyPoints' | 'terms' | 'rights' | 'deadlines' | 'steps';
export type Level = 'easy' | 'standard' | 'detailed';
export type Explanation = {
  title: string; sections: Record<SectionKey, string[]>; warnings: string[];
  incomplete: boolean; language: Language; level: Level;
};
export type ServiceStatus = { ready: boolean; provider: 'openai' | 'groq' | 'gemini'; model?: string };
export class ApiError extends Error {
  constructor(public code: string) { super(code); }
}
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, { ...init, signal: AbortSignal.any([init.signal || new AbortController().signal, AbortSignal.timeout(120000)]) });
  } catch (error) {
    if (init.signal?.aborted) throw new ApiError('CANCELLED');
    throw new ApiError(error instanceof DOMException && error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK');
  }
  let data;
  try { data = await response.json(); } catch { throw new ApiError('NETWORK'); }
  if (!response.ok) throw new ApiError(typeof data.code === 'string' ? data.code : 'SERVER_ERROR');
  return data as T;
}
export function validateFile(file: Pick<File, 'name' | 'size'>): string | null {
  if (!/\.(pdf|docx|txt)$/i.test(file.name)) return 'UNSUPPORTED_FILE';
  if (!file.size) return 'EMPTY_FILE';
  if (file.size > 4 * 1024 * 1024) return 'FILE_TOO_LARGE';
  return null;
}
