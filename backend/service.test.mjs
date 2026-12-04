// Backend contracts and document fixtures.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.mjs';
import { completion, providerConfig, providerStatus, simplify, simplificationPrompt } from './ai.mjs';
import { MAX_TEXT, validateExplanation, validateRequest } from './contracts.mjs';
import { extractDocument } from './extract.mjs';

const source = 'Заявление подаётся до 15 марта 2027 года. Размер выплаты — 25 000 тенге. Исключение: неполный комплект документов.';
const result = () => ({
  title: 'Порядок подачи заявления', incomplete: false, warnings: [],
  sections: { simple: [source], summary: ['Заявление и выплата.'], keyPoints: [], terms: [], rights: [], deadlines: ['15 марта 2027 года. 25 000 тенге.'], steps: [] },
});
const config = { provider: 'openai', key: 'test-secret', model: 'test', url: 'https://provider.invalid' };
describe('Контракты и реальные AI-запросы', () => {
  it('использует единый режим без level и для запросов старого интерфейса', () => {
    for (const level of [undefined, 'easy', 'standard', 'detailed']) {
      expect(validateRequest({ consent: true, text: source, language: 'kk', ...(level ? { level } : {}) }).level).toBe('standard');
    }
    expect(() => validateRequest({ consent: true, text: source, language: 'kk', level: 'invalid' })).toThrow('INVALID_OPTIONS');
    expect(simplificationPrompt('kk')).toContain('one consistent plain-language style');
    expect(simplificationPrompt('kk')).not.toContain('undefined');
  });
  it('различает недоступную модель, неверные параметры и сбой провайдера', async () => {
    for (const [status, code] of [[400, 'AI_REQUEST_REJECTED'], [404, 'AI_MODEL_UNAVAILABLE'], [503, 'AI_PROVIDER_BUSY']]) {
      const fetcher = vi.fn().mockResolvedValue(new Response('private provider details', { status }));
      await expect(completion(config, [], {}, 'test', new AbortController().signal, fetcher)).rejects.toThrow(code);
    }
  });
  it('нормализует пробелы, регистр и кавычки настроек Vercel', () => {
    const config = providerConfig({ AI_PROVIDER: ' "Gemini " \n', GEMINI_API_KEY: ' "fixture-key" ', GEMINI_MODEL: ' gemini-3.5-flash-lite ' });
    expect(config.provider).toBe('gemini');
    expect(config.key).toBe('fixture-key');
    expect(config.model).toBe('gemini-3.5-flash-lite');
  });
  it('распознаёт единственный ключ, но не переключает явно выбранного провайдера', () => {
    expect(providerConfig({ GEMINI_API_KEY: 'fixture-key' }).provider).toBe('gemini');
    expect(() => providerConfig({ AI_PROVIDER: 'groq', GEMINI_API_KEY: 'fixture-key' })).toThrow('AI_NOT_CONFIGURED');
    expect(() => providerConfig({ GROQ_API_KEY: 'a', GEMINI_API_KEY: 'b' })).toThrow('AI_NOT_CONFIGURED');
  });
  it('диагностика показывает только наличие переменных и известные значения', () => {
    const status = providerStatus({ AI_PROVIDER: 'accidentally-pasted-secret', GEMINI_API_KEY: 'fixture-secret', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40) });
    expect(status.ready).toBe(false);
    expect(status.provider).toBe('unsupported');
    expect(status.reason).toBe('INVALID_PROVIDER');
    expect(status.configuration.geminiKeyPresent).toBe(true);
    expect(status.deployment).toEqual({ environment: 'production', commit: 'aaaaaaa' });
    expect(JSON.stringify(status)).not.toContain('fixture-secret');
    expect(JSON.stringify(status)).not.toContain('accidentally-pasted-secret');
  });
  it('отличает отсутствующий ключ от готовой конфигурации Gemini', () => {
    expect(providerStatus({ AI_PROVIDER: 'gemini' })).toMatchObject({ ready: false, provider: 'gemini', reason: 'MISSING_API_KEY', statusVersion: 'gemini-config-v2' });
    expect(providerStatus({ GEMINI_API_KEY: 'fixture-key' })).toMatchObject({ ready: true, provider: 'gemini' });
  });
  it('требует согласие и проверяет язык, размер и уровень', () => {
    expect(() => validateRequest({ text: source, language: 'ru', level: 'easy' })).toThrow('CONSENT_REQUIRED');
    expect(() => validateRequest({ consent: true, text: source, language: 'en', level: 'easy' })).toThrow('INVALID_OPTIONS');
    expect(() => validateRequest({ consent: true, text: 'a'.repeat(MAX_TEXT + 1), language: 'kk', level: 'easy' })).toThrow('TEXT_TOO_LONG');
    expect(validateRequest({ consent: true, text: source, language: 'kk', level: 'easy' }).text).toBe(source);
  });
  it('не выдумывает ответ при отсутствии ключа', () => {
    expect(() => providerConfig({ AI_PROVIDER: 'openai' })).toThrow('AI_NOT_CONFIGURED');
    expect(() => providerConfig({ AI_PROVIDER: 'unknown', OPENAI_API_KEY: 'x' })).toThrow('AI_NOT_CONFIGURED');
    expect(() => providerConfig({ AI_PROVIDER: 'gemini' })).toThrow('AI_NOT_CONFIGURED');
  });
  it('Gemini использует только фиксированный endpoint Google и серверный ключ', async () => {
    const google = providerConfig({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fixture-google-key', GEMINI_MODEL: 'gemini-3.5-flash-lite' });
    expect(google.url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }] })));
    expect(await completion(google, [{ role: 'user', content: 'fixture' }], {}, 'test', new AbortController().signal, fetcher)).toEqual({ ok: true });
    const init = fetcher.mock.calls[0][1];
    expect(init.headers.Authorization).toBe('Bearer fixture-google-key');
    expect(init.body).not.toContain('fixture-google-key');
    expect(JSON.parse(init.body).store).toBeUndefined();
    expect(JSON.parse(init.body).reasoning_effort).toBe('low');
  });
  it('различает отсутствие средств и лимит частоты, не раскрывая ответ провайдера', async () => {
    for (const [status, code] of [[402, 'AI_BILLING_REQUIRED'], [429, 'AI_RATE_LIMIT']]) {
      const fetcher = vi.fn().mockResolvedValue(new Response('private billing details', { status }));
      await expect(completion(config, [], {}, 'test', new AbortController().signal, fetcher)).rejects.toThrow(code);
    }
  });
  it('распознаёт недействительный ключ Gemini при HTTP 400', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }), { status: 400 }));
    await expect(completion({ ...config, provider: 'gemini' }, [], {}, 'test', new AbortController().signal, fetcher)).rejects.toThrow('AI_AUTH_ERROR');
  });
  it('проверяет структуру ответа и допускает пустые неприменимые разделы', () => {
    expect(validateExplanation(result()).sections.steps).toEqual([]);
    const invalid = result(); invalid.sections.simple = [];
    expect(() => validateExplanation(invalid)).toThrow('INVALID_AI_RESPONSE');
  });
  it('всегда вызывает отдельную проверку исходника', async () => {
    const complete = vi.fn().mockResolvedValueOnce(result()).mockResolvedValueOnce({ valid: true, issues: [] });
    const output = await simplify({ text: source, language: 'ru', level: 'easy' }, new AbortController().signal, { config, complete });
    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][1][1].content).toContain(source);
    expect(output.sections.simple[0]).toBe(source);
    expect(output.language).toBe('ru');
  });
  it('не показывает результат с искажённым смыслом', async () => {
    const complete = vi.fn().mockResolvedValueOnce(result()).mockResolvedValueOnce({ valid: false, issues: ['Изменена сумма.'] });
    await expect(simplify({ text: source, language: 'kk', level: 'standard' }, new AbortController().signal, { config, complete })).rejects.toThrow('FIDELITY_CHECK_FAILED');
  });
  it('не скрывает провайдерскую ошибку за демоответом и не раскрывает её тело', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('private key and text', { status: 401 }));
    await expect(completion(config, [], {}, 'test', new AbortController().signal, fetcher)).rejects.toThrow('AI_AUTH_ERROR');
  });
  it('передаёт ключ только как серверный заголовок и запрещает сохранение OpenAI', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }] })));
    expect(await completion(config, [], {}, 'test', new AbortController().signal, fetcher)).toEqual({ ok: true });
    const init = fetcher.mock.calls[0][1];
    expect(init.headers.Authorization).toBe('Bearer test-secret');
    expect(JSON.parse(init.body).store).toBe(false);
    expect(simplificationPrompt('kk', 'easy')).toContain('Kazakh');
  });
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
// Tiny valid stored ZIP fixture: no production dependency on a ZIP writer.
function zipFiles(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [filename, value] of Object.entries(files)) {
    const name = Buffer.from(filename), data = Buffer.from(value), crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, data); centrals.push(central, name); offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
function pdfFixture() {
  const stream = 'BT /F1 12 Tf 50 700 Td (Application deadline is 15 March 2027. Payment amount is 25000 tenge.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}
describe('Извлечение реальных документов в worker', () => {
  it('читает казахский и русский UTF-8 TXT', async () => {
    const response = await extractDocument({ originalname: 'мәтін.txt', buffer: Buffer.from(`Өтініш 15 наурызға дейін беріледі. ${source}`) });
    expect(response.text).toContain('Өтініш');
    expect(response.text).toContain('25 000');
  }, 30000);
  it('читает DOCX как настоящий ZIP/XML', async () => {
    const buffer = zipFiles({
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${source}</w:t></w:r></w:p></w:body></w:document>`,
    });
    const response = await extractDocument({ originalname: 'test.docx', buffer });
    expect(response.text).toContain('25 000');
    expect(response.text).toContain('Исключение');
  }, 30000);
  it('извлекает текст из PDF', async () => {
    const response = await extractDocument({ originalname: 'test.pdf', buffer: pdfFixture() });
    expect(response.text).toContain('25000');
    expect(response.warnings).toContain('PDF_LAYOUT');
  }, 30000);
  it('отклоняет поддельный PDF, пустые файлы и неподдерживаемый DOC', async () => {
    await expect(extractDocument({ originalname: 'test.pdf', buffer: Buffer.from(source) })).rejects.toThrow('INVALID_DOCUMENT');
    expect(() => extractDocument({ originalname: 'test.doc', buffer: Buffer.from(source) })).toThrow('UNSUPPORTED_FILE');
    expect(() => extractDocument({ originalname: 'test.txt', buffer: Buffer.alloc(0) })).toThrow('EMPTY_FILE');
  }, 30000);
  it('не обрезает слишком длинный текст и учитывает отмену', async () => {
    await expect(extractDocument({ originalname: 'test.txt', buffer: Buffer.from('a'.repeat(40001)) })).rejects.toThrow('TEXT_TOO_LONG');
    await expect(extractDocument({ originalname: 'test.txt', buffer: Buffer.from(source) }, AbortSignal.abort())).rejects.toThrow('CANCELLED');
  }, 30000);
  it('не допускает файл сверх лимита Vercel', () => {
    expect(() => extractDocument({ originalname: 'large.pdf', buffer: Buffer.alloc(4 * 1024 * 1024 + 1) })).toThrow('FILE_TOO_LARGE');
  });
});

describe('HTTP API: границы безопасности', () => {
  let server, base;
  const handler = vi.fn(async input => ({ ...result(), language: input.language, level: input.level }));
  beforeAll(async () => {
    server = createApp({ simplify: handler }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  it('статус не раскрывает ключ, ответы не кешируются', async () => {
    const response = await fetch(`${base}/api/status`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(await response.json())).not.toContain('key');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('не вызывает ИИ без явного согласия', async () => {
    handler.mockClear();
    const response = await fetch(`${base}/api/simplify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: source, language: 'ru', level: 'easy' }) });
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('CONSENT_REQUIRED');
    expect(handler).not.toHaveBeenCalled();
  });
  it('отклоняет чужой Origin', async () => {
    const response = await fetch(`${base}/api/simplify`, { method: 'POST', headers: { Origin: 'https://evil.invalid', 'Content-Type': 'application/json' }, body: '{}' });
    expect(response.status).toBe(403);
  });
  it('разрешает точный домен Vercel, но не произвольные preview-домены', async () => {
    const previous = { VERCEL: process.env.VERCEL, VERCEL_URL: process.env.VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL };
    process.env.VERCEL = '1'; process.env.VERCEL_URL = 'aleumet-test.vercel.app'; process.env.VERCEL_PROJECT_PRODUCTION_URL = 'aleumet.vercel.app';
    try {
      for (const origin of ['https://aleumet-test.vercel.app', 'https://aleumet.vercel.app']) {
        const response = await fetch(`${base}/api/simplify`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
        expect(response.status).toBe(400);
        expect((await response.json()).code).toBe('CONSENT_REQUIRED');
      }
      const denied = await fetch(`${base}/api/simplify`, { method: 'POST', headers: { Origin: 'https://stranger.vercel.app', 'Content-Type': 'application/json' }, body: '{}' });
      expect(denied.status).toBe(403);
    } finally {
      for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  it('возвращает структурированный результат только после валидации', async () => {
    const response = await fetch(`${base}/api/simplify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: source, consent: true, language: 'ru', level: 'detailed' }) });
    expect(response.status).toBe(200);
    expect((await response.json()).sections.simple[0]).toBe(source);
  });
  it('реально извлекает multipart TXT', async () => {
    const data = new FormData(); data.append('consent', 'true'); data.append('document', new Blob([source]), 'test.txt');
    const response = await fetch(`${base}/api/extract`, { method: 'POST', body: data });
    expect(response.status).toBe(200);
    expect((await response.json()).text).toBe(source);
  }, 30000);
  it('не извлекает multipart без согласия', async () => {
    const data = new FormData(); data.append('document', new Blob([source]), 'test.txt');
    const response = await fetch(`${base}/api/extract`, { method: 'POST', body: data });
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('CONSENT_REQUIRED');
  });
});
