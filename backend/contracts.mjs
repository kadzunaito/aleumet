export const MAX_TEXT = 40000;
// Leave room for multipart overhead within Vercel's 4.5 MB request limit.
export const MAX_FILE = 4 * 1024 * 1024;
export const sectionKeys = ['simple', 'summary', 'keyPoints', 'terms', 'rights', 'deadlines', 'steps'];
export class PublicError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
export function validateText(text) {
  if (typeof text !== 'string' || text.trim().length < 40) throw new PublicError('TEXT_TOO_SHORT');
  if (text.length > MAX_TEXT) throw new PublicError('TEXT_TOO_LONG', 413);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new PublicError('INVALID_TEXT');
  return text.trim();
}
export function validateRequest(body) {
  if (body.consent !== true) throw new PublicError('CONSENT_REQUIRED');
  if (!['kk', 'ru'].includes(body.language)) throw new PublicError('INVALID_OPTIONS');
  // Old cached clients may still send a level. Accept known legacy values,
  // but always use the same plain-language mode.
  if (body.level !== undefined && !['easy', 'standard', 'detailed'].includes(body.level)) throw new PublicError('INVALID_OPTIONS');
  return { text: validateText(body.text), language: body.language, level: 'standard' };
}
export const explanationSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    title: { type: 'string' },
    sections: { type: 'object', additionalProperties: false, properties: Object.fromEntries(sectionKeys.map(key => [key, { type: 'array', items: { type: 'string' } }])), required: sectionKeys },
    warnings: { type: 'array', items: { type: 'string' } },
    incomplete: { type: 'boolean' },
  },
  required: ['title', 'sections', 'warnings', 'incomplete'],
};
export function validateExplanation(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'incomplete,sections,title,warnings' ||
      typeof value.title !== 'string' || value.title.length > 300 || !value.title.trim() ||
      typeof value.incomplete !== 'boolean' || !Array.isArray(value.warnings) ||
      value.warnings.length > 30 || !value.warnings.every(x => typeof x === 'string' && x.length <= 3000) ||
      !value.sections || Object.keys(value.sections).length !== sectionKeys.length ||
      !sectionKeys.every(key => Array.isArray(value.sections[key]) &&
        value.sections[key].length <= 60 && value.sections[key].every(x => typeof x === 'string' && x.trim() && x.length <= 6000)) ||
      !value.sections.simple.length || !value.sections.summary.length) throw new PublicError('INVALID_AI_RESPONSE', 502);
  return value;
}
export function validateFilename(name) {
  const extension = name.toLowerCase().split('.').pop();
  if (!['pdf', 'docx', 'txt'].includes(extension)) throw new PublicError('UNSUPPORTED_FILE', 415);
  return extension;
}
