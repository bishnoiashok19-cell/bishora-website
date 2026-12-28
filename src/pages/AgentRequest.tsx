import { useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Send, ShieldCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Container } from '../components/ui/Container';
import { isMarketplaceApiConfigured, submitAgentEnquiry } from '../lib/marketplaceApi';
import { useSeo } from '../lib/seo';

const budgets = [
  ['under-10k', 'Under ₹10,000'],
  ['10k-25k', '₹10,000–₹25,000'],
  ['25k-50k', '₹25,000–₹50,000'],
  ['50k-1l', '₹50,000–₹1 lakh'],
  ['1l-plus', '₹1 lakh+'],
  ['discuss', 'Not sure — discuss with me'],
];

export default function AgentRequest() {
  const [searchParams] = useSearchParams();
  const requestedAgent = searchParams.get('agent') || '';
  const allowedAgent = ['clinic-ai-agent', 'sales-lead-agent', 'real-estate-agent', 'restaurant-agent', 'ecommerce-support-agent', 'local-business-agent', 'custom-business-agent-builder'].includes(requestedAgent) ? requestedAgent : '';
  const [values, setValues] = useState({ name: '', businessName: '', email: '', phone: '', agentSlug: allowedAgent, budgetBand: 'discuss', requirements: '', consent: false, website: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useSeo({ title: 'Request a Custom AI Agent | BISHORA', description: 'Tell BISHORA about your workflow, requirements and budget to scope a custom AI agent.', path: '/agents/request' });
  const update = (field: keyof typeof values, value: string | boolean) => setValues((current) => ({ ...current, [field]: value }));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setSuccess('');
    if (!values.consent) { setError('Please provide consent before sending your enquiry.'); return; }
    setBusy(true);
    try {
      const result = await submitAgentEnquiry(values);
      setSuccess(result.message);
      setValues({ name: '', businessName: '', email: '', phone: '', agentSlug: '', budgetBand: 'discuss', requirements: '', consent: false, website: '' });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to submit your enquiry.');
    } finally { setBusy(false); }
  }
  const inputClass = 'mt-2 w-full rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
  return <div className="bg-ink-50 py-14 sm:py-20"><Container className="max-w-3xl">
    <Link to="/agents" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700"><ArrowLeft className="size-4" /> Back to marketplace</Link>
    <div className="mt-7 rounded-3xl border border-ink-100 bg-white p-6 shadow-soft sm:p-10">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-700">Custom Agent Development</p>
      <h1 className="mt-3 text-3xl font-extrabold text-ink-950 sm:text-4xl">Tell us what your business needs.</h1>
      <p className="mt-4 leading-7 text-ink-600">There are no compulsory fixed packages. Share your workflow and approximate budget; BISHORA will scope the right-sized solution before any commitment.</p>
      {!isMarketplaceApiConfigured() && <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Online enquiry intake is not connected yet. The form will become active after the marketplace API is configured. You can still contact BISHORA directly.</div>}
      <form onSubmit={submit} className="mt-8 space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-semibold text-ink-800">Your name<input required minLength={2} maxLength={100} autoComplete="name" className={inputClass} value={values.name} onChange={(e) => update('name', e.target.value)} /></label>
          <label className="text-sm font-semibold text-ink-800">Business name (optional)<input maxLength={140} autoComplete="organization" className={inputClass} value={values.businessName} onChange={(e) => update('businessName', e.target.value)} /></label>
          <label className="text-sm font-semibold text-ink-800">Email<input required type="email" maxLength={180} autoComplete="email" className={inputClass} value={values.email} onChange={(e) => update('email', e.target.value)} /></label>
          <label className="text-sm font-semibold text-ink-800">Phone (optional)<input type="tel" maxLength={30} autoComplete="tel" className={inputClass} value={values.phone} onChange={(e) => update('phone', e.target.value)} /></label>
        </div>
        <label className="block text-sm font-semibold text-ink-800">Agent type<select className={inputClass} value={values.agentSlug} onChange={(e) => update('agentSlug', e.target.value)}><option value="">Not sure / custom workflow</option><option value="clinic-ai-agent">Clinic AI Agent</option><option value="sales-lead-agent">Sales & Lead Agent</option><option value="real-estate-agent">Real Estate Agent</option><option value="restaurant-agent">Restaurant AI Agent</option><option value="ecommerce-support-agent">E-commerce Support Agent</option><option value="local-business-agent">Local Business Agent</option><option value="custom-business-agent-builder">Custom Business Agent Builder</option></select></label>
        <label className="block text-sm font-semibold text-ink-800">Approximate budget<select required className={inputClass} value={values.budgetBand} onChange={(e) => update('budgetBand', e.target.value)}>{budgets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="block text-sm font-semibold text-ink-800">What should the agent do?<textarea required minLength={20} maxLength={3000} rows={5} className={inputClass} placeholder="Describe your current process, what you want to automate, users/roles, and any integrations you need." value={values.requirements} onChange={(e) => update('requirements', e.target.value)} /></label>
        <label className="hidden" aria-hidden="true">Leave this field empty<input tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => update('website', e.target.value)} /></label>
        <label className="flex items-start gap-3 text-sm leading-6 text-ink-600"><input type="checkbox" required checked={values.consent} onChange={(e) => update('consent', e.target.checked)} className="mt-1 size-4 accent-brand-700" /><span>I agree that BISHORA may use these details to review and respond to this project enquiry. Do not submit patient, payment or other sensitive personal data here.</span></label>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {success && <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900"><CheckCircle2 className="mr-2 inline size-4" />{success}</p>}
        <Button type="submit" disabled={busy || !isMarketplaceApiConfigured()} className="w-full" iconRight={<Send className="size-4" />}>{busy ? 'Submitting…' : 'Submit project enquiry'}</Button>
        <p className="flex items-start gap-2 text-xs leading-5 text-ink-500"><ShieldCheck className="mt-0.5 size-4 shrink-0" />Your enquiry is not a purchase or service commitment. Final scope, integrations, data handling and price are confirmed separately.</p>
      </form>
    </div>
  </Container></div>;
}
