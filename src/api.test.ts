import { describe, expect, it } from 'vitest';
import { validateFile } from './api';
import { messages, sectionLabels } from './i18n';
describe('Frontend contracts', () => {
  it('принимает PDF/DOCX/TXT, но не старый DOC', () => {
    for (const name of ['a.PDF', 'a.docx', 'a.txt']) expect(validateFile({ name, size: 100 })).toBeNull();
    expect(validateFile({ name: 'a.doc', size: 100 })).toBe('UNSUPPORTED_FILE');
    expect(validateFile({ name: 'a.pdf', size: 0 })).toBe('EMPTY_FILE');
    expect(validateFile({ name: 'a.pdf', size: 4 * 1024 * 1024 })).toBeNull();
    expect(validateFile({ name: 'a.pdf', size: 4 * 1024 * 1024 + 1 })).toBe('FILE_TOO_LARGE');
  });
  it('оба языка содержат семь разделов и одинаковые UI-ключи', () => {
    expect(Object.keys(sectionLabels.kk)).toHaveLength(7);
    expect(Object.keys(sectionLabels.ru)).toEqual(Object.keys(sectionLabels.kk));
    expect(Object.keys(messages.ru)).toEqual(Object.keys(messages.kk));
  });
});
