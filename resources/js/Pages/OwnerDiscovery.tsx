import { useEffect, useState } from 'react';
import { pmApi } from '../lib/pmApi';
import { DISCOVERY_QUESTIONS } from '../Components/Pm/Operations/discoveryQuestions';
import type { PmOperationDiscoveryDocument } from '../types/pm';

type Props = { token: string };
type FormData = { owner_name: string; owner_email: string; answers: Record<string, string>; research_notes: string; pasted_report: string };
const empty: FormData = { owner_name: '', owner_email: '', answers: {}, research_notes: '', pasted_report: '' };
const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';
const label = 'mb-1 block text-sm font-medium text-slate-800';

export default function OwnerDiscovery({ token }: Props) {
  const [form, setForm] = useState<FormData>(empty);
  const [documents, setDocuments] = useState<PmOperationDiscoveryDocument[]>([]);
  const [planTitle, setPlanTitle] = useState('Business discovery');
  const [businessName, setBusinessName] = useState<string|null>(null);
  const [followUpQuestions, setFollowUpQuestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    pmApi.publicOperationDiscovery(token).then(({data}) => {
      if (!live) return;
      setPlanTitle(data.plan_title);
      setBusinessName(data.business_name);
      setFollowUpQuestions(data.follow_up_questions || []);
      setForm({
        owner_name: data.owner_name || '',
        owner_email: data.owner_email || '',
        answers: data.answers || {},
        research_notes: data.research_notes || '',
        pasted_report: data.pasted_report || '',
      });
      setDocuments(data.documents || []);
      setSubmitted(Boolean(data.submitted_at));
      setReady(true);
    }).catch((e) => {
      if (live) setError(e?.response?.data?.message || 'This discovery link is invalid or has expired.');
    }).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [token]);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(async () => {
      setSaving(true);
      try {
        await pmApi.savePublicOperationDiscovery(token, form);
        setMessage('All changes saved automatically.');
        setError('');
      } catch (e:any) {
        setError(e?.response?.data?.message || 'Autosave failed. Check your connection and try again.');
      } finally { setSaving(false); }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [form, ready, submitted, token]);

  async function submit() {
    if (!form.owner_name.trim()) { setError('Please enter your name before submitting.'); return; }
    setSaving(true); setError('');
    try {
      await pmApi.savePublicOperationDiscovery(token, {...form, submit: true});
      setSubmitted(true);
      setMessage('Thank you. Your discovery responses have been submitted.');
    } catch (e:any) {
      setError(e?.response?.data?.message || 'Could not submit your responses. Please try again.');
    } finally { setSaving(false); }
  }

  async function upload(file?: File) {
    if (!file) return;
    setUploading(true); setError('');
    try {
      const {data} = await pmApi.uploadPublicOperationDiscoveryDocument(token, file);
      setDocuments((items) => [...items, data.document]);
      setMessage('Document uploaded and saved.');
    } catch (e:any) {
      setError(e?.response?.data?.message || 'Could not upload this document. You can paste its contents below.');
    } finally { setUploading(false); }
  }

  if (loading) return <main className="mx-auto max-w-3xl p-6 text-sm text-slate-500">Loading business discovery form…</main>;
  if (error && !ready) return <main className="mx-auto max-w-xl p-6"><div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">{error}</div></main>;

  return <main className="min-h-screen bg-slate-50 px-3 py-8 sm:px-6">
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Business discovery questionnaire</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-950">{planTitle}</h1>
        <p className="mt-2 text-sm text-slate-600">{businessName ? businessName+' · ' : ''}Four short questions will help us understand what you need. Brief answers are fine; this should take about 5–10 minutes.</p>
        {submitted && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Your responses have been submitted. You can still make corrections using this link.</p>}
      </header>

      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      {message && <p role="status" className="text-xs text-slate-500">{message}</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-lg font-semibold">Your details</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label><span className={label}>Your name *</span><input className={input} value={form.owner_name} onChange={(e)=>setForm(v=>({...v,owner_name:e.target.value}))} placeholder="Full name"/></label>
          <label><span className={label}>Email</span><input className={input} type="email" value={form.owner_email} onChange={(e)=>setForm(v=>({...v,owner_email:e.target.value}))} placeholder="you@business.com"/></label>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-lg font-semibold">Business questions</h2>
        <p className="mt-1 text-sm text-slate-500">The form saves your answers automatically while you work.</p>
        <div className="mt-4 space-y-5">
          {DISCOVERY_QUESTIONS.map((q,i)=><label key={q.key} className="block">
            <span className={label}>{i+1}. {q.title}</span>
            <span className="mb-2 block text-xs text-slate-500">{q.help}</span>
            <textarea className={input} rows={4} value={form.answers[q.key] || ''} onChange={(e)=>setForm(v=>({...v,answers:{...v.answers,[q.key]:e.target.value}}))} placeholder="A short answer is fine…"/>
          </label>)}
          {followUpQuestions.length > 0 && <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-900">Follow-up questions from the project team</h3>
            <p className="mb-3 text-xs text-slate-500">The project team reviewed your first answers and needs a little more detail.</p>
            {followUpQuestions.map((question,i)=><label key={i} className="mb-4 block">
              <span className={label}>{question}</span>
              <textarea className={input} rows={3} value={form.answers['follow_up_'+i] || ''} onChange={(e)=>setForm(v=>({...v,answers:{...v.answers,['follow_up_'+i]:e.target.value}}))} placeholder="Your answer…"/>
            </label>)}
          </div>}
        </div>
      </section>

      <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Optional: add documents or extra research</summary>
        <p className="mt-2 text-xs text-slate-500">You can skip this. The four answers above are enough to get started.</p>
        <label className="mt-4 block"><span className={label}>Research notes and useful URLs</span><textarea className={input} rows={5} value={form.research_notes} onChange={(e)=>setForm(v=>({...v,research_notes:e.target.value}))} placeholder="Add links to websites, software, competitors, procedures, existing forms or relevant research."/></label>
        <label className="mt-4 block"><span className={label}>Paste an existing report or AI-assisted research document</span><textarea className={input} rows={8} value={form.pasted_report} onChange={(e)=>setForm(v=>({...v,pasted_report:e.target.value}))} placeholder="Paste the complete report here. Keep source links and findings where possible."/></label>
        <div className="mt-4">
          <span className={label}>Upload supporting files</span>
          <input type="file" accept=".docx,.pdf,.txt,.md,.csv" disabled={uploading} onChange={(e)=>{void upload(e.target.files?.[0]);e.currentTarget.value='';}} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm"/>
          <p className="mt-1 text-xs text-slate-500">Accepted: Word (.docx), PDF, TXT, Markdown and CSV. If upload is unavailable, paste the report above.</p>
          {uploading && <p className="mt-2 text-xs text-slate-500">Uploading and extracting text…</p>}
          {documents.length>0 && <ul className="mt-2 space-y-1">{documents.map((d,i)=><li key={i} className="text-xs">{d.url ? <a className="text-indigo-700 underline" href={d.url} target="_blank" rel="noreferrer">{d.name}</a> : <span className="font-medium text-slate-700">{d.name}</span>}<span className="ml-2 text-slate-500">{d.size}</span>{d.storage_note && <p className="mt-1 text-amber-700">{d.storage_note}</p>}</li>)}</ul>}
        </div>
      </details>

      <footer className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <span className="text-xs text-slate-500">{saving ? 'Saving…' : submitted ? 'Submitted' : 'Autosave enabled'}</span>
        <button type="button" onClick={()=>void submit()} disabled={saving || uploading} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{submitted ? 'Save / submit updates' : 'Submit discovery responses'}</button>
      </footer>
    </div>
  </main>;
}
