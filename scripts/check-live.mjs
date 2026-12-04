// Explicit paid/quota-consuming smoke test. Never run during a Vercel build.
import dotenv from 'dotenv';
import { completion, providerConfig, simplify } from '../backend/ai.mjs';
dotenv.config({ path: new URL('../.env', import.meta.url), quiet: true });
const language = process.argv[2] === 'ru' ? 'ru' : 'kk';
const text = language === 'kk'
  ? 'Өтініш 2027 жылғы 15 наурызға дейін беріледі. Өтініш мақұлданса, мемлекеттік орган азаматқа 25 000 теңге төлейді. Құжаттар толық ұсынылмаса, өтініш қаралмайды.'
  : 'Заявление необходимо подать до 15 марта 2027 года. После одобрения заявления государственный орган выплачивает гражданину 25 000 тенге. Если заявитель не предоставит полный комплект документов, заявление не рассматривается.';
try {
  const result = await simplify({ text, language, level: 'standard' }, AbortSignal.timeout(115000), {
    complete: async (...args) => {
      const value = await completion(...args);
      if (process.argv.includes('--debug')) console.log(JSON.stringify({ fixtureOnly: true, stage: args[3], result: value }));
      return value;
    },
  });
  const simplified = result.sections.simple.join('\n');
  if (!simplified.includes('2027') || !/25[\s\u00a0]*000/.test(simplified) || !simplified.includes('15') || !/[А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(simplified)) throw new Error('SMOKE_CONTENT_CHECK_FAILED');
  console.log(JSON.stringify({ passed: true, provider: providerConfig().provider, language, title: result.title, sections: Object.keys(result.sections).filter(key => result.sections[key].length) }));
} catch (error) {
  // Never print raw provider responses or credentials.
  console.error(JSON.stringify({ passed: false, code: error.code || error.message || error.name }));
  process.exitCode = 1;
}
