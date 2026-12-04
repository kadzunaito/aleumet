import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, CircleHelp, Columns2, Copy, Download, ExternalLink, FileCheck2, FileText, Info, Languages, LoaderCircle, LockKeyhole, Menu, MessageCircle, Minus, Paperclip, Plus, Scale, ShieldCheck, Sparkles, Square, Trash2, Volume2, WandSparkles, X } from 'lucide-react';
import { ApiError, request, validateFile, type Explanation, type Level, type SectionKey, type ServiceStatus } from './api';
import { errorText, extractionWarnings, messages, sectionLabels, type Language, type Messages } from './i18n';

function Logo({ t }: { t: Messages }) {
  return <a className="logo" href="#home" aria-label={`ӘлеуметAI — ${t.home}`}><span className="logo-icon"><Sparkles size={23} /></span><span>Әлеумет<span className="logo-ai">AI</span><small>{t.tagline}</small></span></a>;
}
function Privacy({ t, close }: { t: Messages; close: () => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = old; previous?.focus(); };
  }, []);
  return <dialog ref={dialog} className="modal" aria-labelledby={id} onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <button className="icon-button modal-close" onClick={close} aria-label={t.close}><X size={20} /></button>
    <span className="feature-icon"><ShieldCheck size={27} /></span><h2 id={id}>{t.privacyTitle}</h2>
    <p>{t.privacyBody}</p><p>{t.privacyProvider}</p><p>{t.privacyVoice}</p>
    <div className="provider-links"><a href="https://openai.com/policies/privacy-policy/" target="_blank" rel="noopener noreferrer">OpenAI <ExternalLink size={13} /></a><a href="https://groq.com/privacy-policy/" target="_blank" rel="noopener noreferrer">Groq <ExternalLink size={13} /></a><a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">Gemini <ExternalLink size={13} /></a></div>
    <button className="primary-button" onClick={close}>{t.understand}<Check size={16} /></button>
  </dialog>;
}
function exportText(result: Explanation) {
  const labels = sectionLabels[result.language];
  return [result.title, ...Object.entries(result.sections).filter(([, items]) => items.length).map(([key, items]) => `${labels[key as SectionKey]}\n${items.join('\n\n')}`), ...result.warnings, messages[result.language].disclaimer].join('\n\n');
}
export default function App() {
  const [language, setLanguage] = useState<Language>('kk');
  const t = messages[language];
  const [menu, setMenu] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [level, setLevel] = useState<Level>('standard');
  const [consent, setConsent] = useState(false);
  const [extractConsent, setExtractConsent] = useState(false);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [busy, setBusy] = useState<'extract' | 'simplify' | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [extracted, setExtracted] = useState(false);
  const [result, setResult] = useState<Explanation | null>(null);
  const [source, setSource] = useState('');
  const [tab, setTab] = useState<SectionKey>('simple');
  const [compare, setCompare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [dragging, setDragging] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const speechQueue = useRef<string[]>([]);
  const speechGeneration = useRef(0);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `ӘлеуметAI — ${t.tagline}`;
  }, [language, t.tagline]);
  useEffect(() => {
    const abort = new AbortController();
    void request<ServiceStatus>('status', { signal: abort.signal }).then(setStatus).catch(() => { if (!abort.signal.aborted) setStatusFailed(true); });
    return () => { abort.abort(); controller.current?.abort(); if (copyTimer.current) clearTimeout(copyTimer.current); window.speechSynthesis?.cancel(); };
  }, []);

  function stopSpeech() {
    speechGeneration.current++;
    speechQueue.current = [];
    window.speechSynthesis?.cancel();
    utterance.current = null;
    setSpeaking(false);
  }
  function chooseFile(candidate?: File) {
    if (!candidate || busy) return;
    const code = validateFile(candidate);
    setError(code || '');
    if (!code) { setFile(candidate); setExtracted(false); setExtractConsent(false); }
    if (input.current) input.current.value = '';
  }
  async function extract() {
    if (!file || busy) return;
    if (!extractConsent) { setError('CONSENT_REQUIRED'); return; }
    if (text.trim() && !window.confirm(errorText('REPLACE_TEXT', language))) return;
    setError(''); setBusy('extract');
    const abort = new AbortController(); controller.current = abort;
    try {
      const data = new FormData(); data.append('consent', 'true'); data.append('document', file);
      const response = await request<{ text: string; warnings: string[] }>('extract', { method: 'POST', body: data, signal: abort.signal });
      setText(response.text); setNotes(response.warnings); setExtracted(true); setConsent(false);
      setResult(null); setSource(''); stopSpeech();
      textarea.current?.focus();
    } catch (err) { setError(err instanceof ApiError ? err.code : 'SERVER_ERROR'); }
    finally { setBusy(null); controller.current = null; }
  }
  async function explain() {
    if (busy) return;
    if (text.trim().length < 40) { setError('TEXT_TOO_SHORT'); textarea.current?.focus(); return; }
    if (text.length > 40000) { setError('TEXT_TOO_LONG'); return; }
    if (!consent) { setError('CONSENT_REQUIRED'); return; }
    setError(''); setBusy('simplify'); setCopied(false); stopSpeech(); setResult(null); setSource(''); setCompare(false);
    const abort = new AbortController(); controller.current = abort;
    try {
      const response = await request<Explanation>('simplify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, language, level, consent: true }), signal: abort.signal });
      setResult(response); setSource(text); setTab('simple');
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }));
    } catch (err) { setError(err instanceof ApiError ? err.code : 'SERVER_ERROR'); }
    finally { setBusy(null); controller.current = null; }
  }
  async function copy() {
    if (!result) return;
    try { await navigator.clipboard.writeText(exportText(result)); setCopied(true); copyTimer.current = setTimeout(() => setCopied(false), 2500); }
    catch { setError('COPY_FAILED'); }
  }
  function download() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob(['\ufeff', exportText(result)], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `AleumetAI-${result.language}.txt`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function speak() {
    if (speaking) { stopSpeech(); return; }
    if (!result || !voiceConsent) { setError('CONSENT_REQUIRED'); return; }
    if (!('speechSynthesis' in window)) { setError('SPEECH_UNAVAILABLE'); return; }
    const voice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith(result.language));
    if (!voice) { setError('SPEECH_UNAVAILABLE'); return; }
    stopSpeech(); setError(''); setSpeaking(true);
    // Short chunks avoid browser utterance-length limits without dropping text.
    speechQueue.current = exportText(result).match(/[\s\S]{1,700}(?:\s|$)|[\s\S]{1,700}/g) || [];
    const generation = speechGeneration.current;
    const next = () => {
      if (generation !== speechGeneration.current) return;
      const chunk = speechQueue.current.shift();
      if (!chunk) { setSpeaking(false); return; }
      const speech = new SpeechSynthesisUtterance(chunk); utterance.current = speech;
      speech.voice = voice; speech.lang = voice.lang; speech.rate = .92;
      speech.onend = next;
      speech.onerror = e => { if (generation === speechGeneration.current && e.error !== 'canceled' && e.error !== 'interrupted') { stopSpeech(); setError('SPEECH_FAILED'); } };
      window.speechSynthesis.speak(speech);
    };
    next();
  }
  function clear() {
    controller.current?.abort(); stopSpeech(); setText(''); setFile(null); setResult(null); setSource(''); setError(''); setNotes([]); setExtracted(false);
    setConsent(false); setExtractConsent(false); setVoiceConsent(false); setCompare(false); setCopied(false);
    if (input.current) input.current.value = '';
  }
  const availableTabs = result ? (Object.keys(sectionLabels[language]) as SectionKey[]).filter(key => result.sections[key]?.length) : [];
  const providerName = status?.provider === 'gemini' ? 'Google Gemini' : status?.provider === 'groq' ? 'Groq' : 'OpenAI';
  return <div className="platform" style={{ '--reading-size': `${fontSize}px` } as React.CSSProperties}>
    <a href="#assistant" className="skip-link">{t.skip}</a>
    <header className="header"><div className="container header-inner">
      <Logo t={t} /><nav className={menu ? 'nav nav-open' : 'nav'} aria-label={t.menu}>{[['#home', t.home], ['#faq', t.faq], ['#resources', t.resources]].map(([href, label]) => <a key={href} href={href} onClick={() => setMenu(false)}>{label}</a>)}</nav>
      <div className="language-switch" aria-label={language === 'kk' ? 'Тіл' : 'Язык'}><Languages size={15} />{(['kk', 'ru'] as const).map(lang => <button key={lang} lang={lang} aria-pressed={language === lang} disabled={!!busy} onClick={() => { setLanguage(lang); stopSpeech(); }}>{lang === 'kk' ? 'ҚАЗ' : 'РУС'}</button>)}</div>
      <button className="icon-button mobile-menu" onClick={() => setMenu(!menu)} aria-label={t.menu} aria-expanded={menu}>{menu ? <X /> : <Menu />}</button>
    </div></header>
    <main>
      <section className="hero" id="home"><div className="hero-glow" /><div className="container hero-grid">
        <div className="hero-copy"><div className="eyebrow"><span className="status-dot" />{t.eyebrow}</div><h1>{t.hero1}<br /><span>{t.hero2}</span></h1><p className="hero-subtitle"><strong>ӘлеуметAI</strong> — {t.tagline}</p><p className="hero-description">{t.heroText}</p><a className="primary-button hero-button" href="#assistant"><Sparkles size={18} />{t.start}<ArrowRight size={18} /></a><div className="hero-trust"><span><ShieldCheck size={16} />{t.secure}</span><span><Languages size={16} />{t.bilingual}</span></div></div>
        <div className="hero-art"><div className="art-orbit" /><img src="/assistant.svg" alt={t.assistant} width="900" height="700" fetchPriority="high" /><div className="art-label art-label-top"><span><Sparkles size={19} /></span><div>{t.assistant}<small>{t.artText}</small></div></div><div className="art-label art-label-bottom"><span className="green-icon"><ShieldCheck size={20} /></span><div>{t.artBottom}<small>{t.bilingual}</small></div></div><div className="art-caption"><span />{t.artCaption}</div></div>
      </div></section>
      <section id="assistant" className="assistant-section section-space"><div className="container">
        <div className="section-heading"><div className="section-kicker"><Sparkles size={15} />{t.sectionKicker}</div><h2>{t.sectionTitle}</h2><p>{t.sectionText}</p></div>
        <div className="workspace-toolbar"><div className={`service-status ${status?.ready ? 'is-ready' : ''}`} role="status"><span />{statusFailed ? t.unavailable : !status ? t.checking : status.ready ? `${t.configured} · ${providerName}` : t.notConfigured}</div><div className="font-controls" aria-label={t.textSize}><span>{t.textSize}</span><button className="icon-button" disabled={fontSize <= 14} onClick={() => setFontSize(size => size - 2)} aria-label={t.decrease}><Minus size={15} /></button><output>{fontSize}</output><button className="icon-button" disabled={fontSize >= 24} onClick={() => setFontSize(size => size + 2)} aria-label={t.increase}><Plus size={15} /></button></div></div>
        <div className="workspace">
          <div className="input-panel panel"><div className="panel-heading"><span className="small-icon"><FileText size={20} /></span><h3>{t.original}</h3><button className="clear-button" disabled={!!busy} onClick={clear}><Trash2 size={13} />{t.clear}</button></div>
            <label className="sr-only" htmlFor="source-text">{t.original}</label><textarea id="source-text" ref={textarea} value={text} onChange={e => { setText(e.target.value); setError(''); setExtracted(false); setNotes([]); setConsent(false); }} placeholder={t.placeholder} disabled={!!busy} aria-describedby="input-hint input-error" />
            <div className="input-meta"><span id="input-hint">{t.inputHint}</span><span className={text.length > 40000 ? 'over-limit' : ''}>{text.length.toLocaleString(language)} / 40 000</span></div>
            <div className={`upload-zone ${dragging ? 'dragging' : ''}`} onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length > 1) setError('MULTIPLE_FILES'); else chooseFile(e.dataTransfer.files[0]); }}>
              <input ref={input} type="file" className="sr-only" tabIndex={-1} accept=".pdf,.docx,.txt" onChange={e => chooseFile(e.target.files?.[0])} disabled={!!busy} aria-label={t.upload} />
              {file ? <div className="selected-file"><FileCheck2 size={27} /><div><strong>{file.name}</strong><small>{(file.size / 1024 / 1024).toFixed(2)} МБ</small></div><button className="icon-button" disabled={!!busy} onClick={() => { setFile(null); setExtractConsent(false); }} aria-label={t.remove}><X size={18} /></button></div> : <button className="upload-button" onClick={() => input.current?.click()} disabled={!!busy}><span className="upload-icon"><Paperclip size={21} /></span><span><strong>{t.upload} <span>{t.drag}</span></strong><small>{t.formats}</small></span></button>}
            </div>
            {file && <div className="extraction-controls"><label className="consent-label"><input type="checkbox" checked={extractConsent} onChange={e => setExtractConsent(e.target.checked)} disabled={!!busy} /><span>{t.extractConsent}</span></label><button className="secondary-button" disabled={!!busy || !extractConsent} onClick={extract}>{busy === 'extract' ? <LoaderCircle className="spin" size={16} /> : <FileText size={16} />}{busy === 'extract' ? t.extracting : t.extract}</button></div>}
            <p className="upload-note">{t.extractNote}</p>
            {extracted && <p className="extraction-success"><Check size={14} />{t.extracted}</p>}
            {notes.map(note => <p className="extraction-warning" key={note}><Info size={14} />{extractionWarnings[note]?.[language === 'kk' ? 0 : 1]}</p>)}
            <div className="level-field"><label htmlFor="level">{t.level}</label><select id="level" value={level} disabled={!!busy} onChange={e => setLevel(e.target.value as Level)}><option value="easy">{t.easy}</option><option value="standard">{t.standard}</option><option value="detailed">{t.detailed}</option></select></div>
            <p className="upload-note">{t.outputLanguage}</p>
            <label className="consent-label ai-consent"><input type="checkbox" checked={consent} disabled={!!busy} onChange={e => setConsent(e.target.checked)} /><span>{t.consent} <strong>({providerName})</strong></span></label><p className="upload-note">{t.consentNote}</p>
            <p id="input-error" className="error-message" role="alert">{error && errorText(error, language)}</p>
            <button className="primary-button explain-button" onClick={explain} disabled={!!busy || !consent || !status?.ready}>{busy === 'simplify' ? <LoaderCircle className="spin" size={19} /> : <WandSparkles size={19} />}{busy === 'simplify' ? t.processing : t.start}</button>
            {busy && <button className="cancel-button" onClick={() => controller.current?.abort()}>{t.cancel}</button>}
            <div className="privacy-caption"><LockKeyhole size={13} /><button onClick={() => setPrivacy(true)}>{t.privacy}</button></div>
          </div>
          <div className="result-panel panel" ref={resultRef} aria-busy={busy === 'simplify'}><div className="panel-heading"><span className="small-icon"><Sparkles size={20} /></span><h3>{t.result}</h3>{result && <span className="result-indicator"><span />{t.ready} · {result.language.toUpperCase()}</span>}</div>
            <div className="sr-only" role="status">{busy === 'simplify' ? t.processing : result ? t.ready : ''}</div>
            {busy === 'simplify' ? <div className="result-empty"><div className="empty-art"><LoaderCircle className="spin" size={36} /></div><h4>{t.processing}</h4><p>{t.loadingText}</p><div className="loading-bars"><i /><i /><i /></div></div> : result ? <>
              <div className="result-tabs" role="tablist" aria-label={t.result}>{availableTabs.map((key, i) => <button key={key} id={`tab-${key}`} role="tab" aria-selected={tab === key} aria-controls={`tabpanel-${key}`} tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)} onKeyDown={e => { if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const next = e.key === 'Home' ? 0 : e.key === 'End' ? availableTabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + availableTabs.length) % availableTabs.length; setTab(availableTabs[next]); document.getElementById(`tab-${availableTabs[next]}`)?.focus(); } }}>{sectionLabels[language][key]}</button>)}</div>
              <div className="result-content" id={`tabpanel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} lang={result.language}><span className="result-tag"><Info size={14} />{messages[result.language].aiLabel}</span><h4>{tab === 'simple' ? result.title : sectionLabels[result.language][tab]}</h4>
                {result.sections[tab].map((paragraph, i) => <p key={i} className={tab !== 'simple' && tab !== 'summary' ? 'result-list-item' : ''}>{tab !== 'simple' && tab !== 'summary' && <span>{tab === 'steps' ? i + 1 : <Check size={13} />}</span>}{paragraph}</p>)}
                {(result.incomplete || result.warnings.length > 0) && <div className="result-warnings"><strong><Info size={14} />{messages[result.language].warnings}</strong>{result.incomplete && <p>{messages[result.language].incomplete}</p>}{result.warnings.map((warning, i) => <p key={i}>{warning}</p>)}</div>}
              </div>
              <div className="result-actions"><button className="secondary-button" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? t.copied : t.copy}</button><button className="secondary-button" onClick={download}><Download size={15} />{t.download}</button><button className="secondary-button" onClick={() => setCompare(!compare)} aria-expanded={compare}><Columns2 size={15} />{compare ? t.hideCompare : t.compare}</button></div>
              <div className="voice-controls"><label className="consent-label"><input type="checkbox" checked={voiceConsent} onChange={e => { setVoiceConsent(e.target.checked); if (!e.target.checked) stopSpeech(); }} /><span>{t.speechConsent}</span></label><button className="secondary-button" disabled={!voiceConsent} onClick={speak}>{speaking ? <Square size={14} /> : <Volume2 size={15} />}{speaking ? t.stop : t.speak}</button><p className="upload-note">{t.voiceNote}</p></div>
              <div className="result-footer"><span><Info size={14} />{t.disclaimer}</span></div>
            </> : <div className="result-empty"><div className="empty-art"><FileText size={43} strokeWidth={1.4} /><span><Sparkles size={16} /></span></div><h4>{t.emptyTitle}</h4><p>{t.emptyText}</p></div>}
          </div>
        </div>
        {compare && result && <section className="comparison" aria-label={t.compare}><div className="comparison-column"><h3><FileText size={18} />{t.original}</h3><div className="original-source" dir="auto">{source}</div></div><div className="comparison-column" lang={result.language}><h3><Sparkles size={18} />{t.simplified}</h3><h4>{result.title}</h4>{result.sections.simple.map((paragraph, i) => <p key={i}>{paragraph}</p>)}</div></section>}
        <div className="information-notice"><Info size={18} /><p>{t.notice}</p></div>
      </div></section>
      <section id="resources" className="resources-section section-space"><div className="container"><div className="section-heading heading-left"><div><div className="section-kicker"><ShieldCheck size={14} />{t.resources}</div><h2>{t.resources}</h2><p>{t.resourcesText}</p></div></div><div className="resource-grid">{[
        { Icon: Scale, title: t.resourceLaw, text: t.resourceLawText, url: `https://adilet.zan.kz/${language === 'kk' ? 'kaz' : 'rus'}`, site: 'adilet.zan.kz', color: 'blue' },
        { Icon: BookOpen, title: t.resourceGov, text: t.resourceGovText, url: `https://egov.kz/cms/${language}`, site: 'egov.kz', color: 'purple' },
        { Icon: MessageCircle, title: t.resourceInfo, text: t.resourceInfoText, url: `https://www.gov.kz/?lang=${language}`, site: 'gov.kz', color: 'mint' },
      ].map(({ Icon, title, text: description, url, site, color }) => <a className="resource-card" href={url} key={site} target="_blank" rel="noopener noreferrer"><div className="resource-card-top"><span className={`resource-icon ${color}`}><Icon size={24} /></span><ArrowUpRight size={19} /></div><h3>{title}</h3><p>{description}</p><span className="resource-site">{site}<ExternalLink size={12} /></span></a>)}</div></div></section>
      <section id="faq" className="faq-section container section-space"><div className="faq-intro"><span className="feature-icon"><CircleHelp size={27} /></span><div className="section-kicker">{t.faq}</div><h2>{t.faqTitle}</h2><p>{t.faqIntro}</p><button className="text-button" onClick={() => setPrivacy(true)}>{t.privacy}<ArrowRight size={16} /></button></div><div className="faq-list">{[[t.faq1, t.answer1], [t.faq2, t.answer2], [t.faq3, t.answer3], [t.faq4, t.answer4]].map(([q, a]) => <details key={q}><summary>{q}<ChevronDown size={18} /></summary><p>{a}</p></details>)}</div></section>
    </main>
    <footer className="footer"><div className="container footer-main"><div><Logo t={t} /><p>{t.footer}</p></div><div className="footer-links"><a href="#resources"><BookOpen size={15} />{t.resources}</a><button onClick={() => setPrivacy(true)}><ShieldCheck size={15} />{t.privacy}</button></div></div><div className="container footer-bottom"><span>© {new Date().getFullYear()} ӘлеуметAI</span><span>{t.disclaimer}</span></div></footer>
    {privacy && <Privacy t={t} close={() => setPrivacy(false)} />}
  </div>;
}
