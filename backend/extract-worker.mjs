// Isolated parser worker, also bundled with the Vercel Function.
import { parentPort, workerData } from 'node:worker_threads';
import { MAX_TEXT, validateText } from './contracts.mjs';
import yauzl from 'yauzl';

// Inspect every ZIP entry before asking a DOCX parser to inflate the archive.
async function inspectDocx(buffer) {
  await new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(new Error('INVALID_DOCUMENT'));
      let total = 0, entries = 0, hasDocument = false, ended = false;
      const fail = () => { if (!ended) { ended = true; zip.close(); reject(new Error('INVALID_DOCUMENT')); } };
      zip.on('error', fail);
      zip.on('entry', entry => {
        total += entry.uncompressedSize;
        if (++entries > 1500 || total > 35 * 1024 * 1024 || entry.generalPurposeBitFlag & 1 || /vbaProject\.bin$/i.test(entry.fileName)) return fail();
        if (entry.fileName === 'word/document.xml') hasDocument = true;
        zip.readEntry();
      });
      zip.on('end', () => { if (!ended) { ended = true; hasDocument ? resolve() : reject(new Error('INVALID_DOCUMENT')); } });
      zip.readEntry();
    });
  });
}
async function extract() {
  const buffer = Buffer.from(workerData.buffer);
  const warnings = [];
  let text = '';
  if (workerData.extension === 'txt') {
    try {
      if (buffer[0] === 0xff && buffer[1] === 0xfe) text = new TextDecoder('utf-16le', { fatal: true }).decode(buffer.subarray(2));
      else text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch { throw new Error('TXT_ENCODING'); }
  } else if (workerData.extension === 'docx') {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw new Error('INVALID_DOCUMENT');
    await inspectDocx(buffer);
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    text = result.value;
    if (result.messages.length) warnings.push('DOCX_LAYOUT');
  } else {
    if (!buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new Error('INVALID_DOCUMENT');
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: true, stopAtErrors: true });
    let pdf;
    try {
      pdf = await task.promise;
      if (pdf.numPages > 60) throw new Error('TOO_MANY_PAGES');
      let emptyPages = 0;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const lines = content.items.filter(item => 'str' in item).map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('');
        if (lines.trim().length < 10) emptyPages++;
        text += lines + '\n\n';
        if (text.length > MAX_TEXT) throw new Error('TEXT_TOO_LONG');
        page.cleanup();
      }
      if (emptyPages) warnings.push('PDF_PARTIAL_SCAN');
      warnings.push('PDF_LAYOUT');
    } finally { await task.destroy(); }
  }
  if (!text.trim()) throw new Error('NO_TEXT');
  text = text.replace(/\r\n/g, '\n').trim();
  validateText(text);
  return { text, warnings };
}
try { parentPort.postMessage({ ok: true, data: await extract() }); }
catch (error) {
  const allowed = ['TEXT_TOO_LONG', 'TEXT_TOO_SHORT', 'INVALID_TEXT', 'TXT_ENCODING', 'TOO_MANY_PAGES', 'NO_TEXT', 'INVALID_DOCUMENT'];
  const code = allowed.includes(error.code || error.message) ? (error.code || error.message) : error.name === 'PasswordException' ? 'PDF_PASSWORD' : 'INVALID_DOCUMENT';
  parentPort.postMessage({ ok: false, code });
}
