import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Activity, Bot, Building2, CircleDollarSign, ClipboardList, LogOut, RefreshCw, Search, ShieldCheck, Ticket, Users, WalletCards, AlertTriangle } from 'lucide-react';
import { Container } from '../components/ui/Container';
import { useSeo } from '../lib/seo';

type Admin = { id: string; email: string; role: string };
type Tab = 'overview' | 'customers' | 'agents' | 'subscriptions' | 'usage' | 'analytics' | 'logs' | 'support';
type Row = Record<string, unknown>;
const api = (import.meta.env.VITE_MARKETPLACE_API_URL || '').replace(/\/+$/, '');
const firebaseKey = import.meta.env.VITE_FIREBASE_API_KEY || '';
const tabs: { id: Tab; label: string; icon: typeof Activity; permission: string }[] = [
  { id: 'overview', label: 'Overview', icon: Activity, permission: 'overview:read' },
  { id: 'customers', label: 'Customers & tenants', icon: Building2, permission: 'tenants:read' },
  { id: 'agents', label: 'Agents', icon: Bot, permission: 'agents:read' },
  { id: 'subscriptions', label: 'Subscriptions', icon: WalletCards, permission: 'subscriptions:read' },
  { id: 'usage', label: 'Usage & API cost', icon: CircleDollarSign, permission: 'usage:read' },
  { id: 'analytics', label: 'Analytics & monitoring', icon: Activity, permission: 'overview:read' },
  { id: 'logs', label: 'Audit logs', icon: ClipboardList, permission: 'logs:read' },
  { id: 'support', label: 'Support', icon: Ticket, permission: 'support:manage' },
];
async function signIn(email: string, password: string) {
  if (!firebaseKey) throw new Error('Firebase config missing: VITE_FIREBASE_API_KEY.');
  const result = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseKey}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const data = await result.json();
  if (!result.ok) throw new Error(data.error?.message || 'Login failed');
  return { token: data.idToken as string, email: data.email as string };
}
function date(value: unknown) { if (!value) return '—'; const parsed = new Date(String(value)); return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString(); }
function money(value: unknown, currency: unknown) { const n = Number(value); if (!Number.isFinite(n)) return '—'; return new Intl.NumberFormat('en-IN', { style: 'currency', currency: String(currency || 'INR'), maximumFractionDigits: 2 }).format(n / 100); }
function Cell({ value }: { value: unknown }) { return <span className="break-words">{value === null || value === undefined || value === '' ? '—' : String(value)}</span>; }
export default function AdminDashboard() {
  useSeo({ title: 'Platform Admin | BISHORA', description: 'Restricted BISHORA platform administration workspace.', path: '/platform-admin', noindex: true });
  const [token, setToken] = useState('');
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [data, setData] = useState<Record<string, unknown>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reasonBySlug, setReasonBySlug] = useState<Record<string, string>>({});
  const [busySlug, setBusySlug] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [newTenantId, setNewTenantId] = useState('');
  const [newPlanId, setNewPlanId] = useState('');
  const [newSubscriptionReason, setNewSubscriptionReason] = useState('');
  const [newTicketSubject, setNewTicketSubject] = useState('');
  const [newTicketTenant, setNewTicketTenant] = useState('');
  const [agentSlug, setAgentSlug] = useState('');
  const [agentName, setAgentName] = useState('');
  const [agentVertical, setAgentVertical] = useState('');
  const [agentDescription, setAgentDescription] = useState('');
  const [agentReason, setAgentReason] = useState('');
  const [tenantDetail, setTenantDetail] = useState<Row | null>(null);

  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!api) throw new Error('Marketplace API URL is not configured.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData)) headers.set('content-type', 'application/json');
    const response = await fetch(api + path, { ...init, headers });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || body?.error || 'Admin request failed');
    return body;
  }, [token]);

  const load = useCallback(async (target: Tab = tab, query = search) => {
    setLoading(true); setError('');
    try {
      const paths: Record<Tab, string> = {
        overview: '/api/platform/admin/overview',
        customers: '/api/platform/admin/tenants?limit=100&offset=0&q=' + encodeURIComponent(query),
        agents: '/api/platform/admin/agents',
        subscriptions: '/api/platform/admin/subscriptions',
        usage: '/api/platform/admin/usage',
        analytics: '/api/platform/admin/analytics',
        logs: '/api/platform/admin/audit',
        support: '/api/platform/admin/support',
      };
      const result = await request(paths[target]);
      if (target === 'subscriptions') {
        const planResult = await request('/api/platform/admin/plans');
        setData({ ...result, plans: planResult.plans || [] });
      } else setData(result);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load admin data'); }
    finally { setLoading(false); }
  }, [request, tab, search]);

  async function handleLogin(event: FormEvent) {
    event.preventDefault(); setLoginBusy(true); setError(''); setNotice('');
    try {
      const auth = await signIn(email, password);
      setToken(auth.token);
      const response = await fetch(api + '/api/platform/admin/session', { headers: { Authorization: `Bearer ${auth.token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || 'This account is not provisioned as a platform administrator.');
      setAdmin(body.admin); setPermissions(body.permissions || []); setTab('overview');
    } catch (e) { setToken(''); setAdmin(null); setError(e instanceof Error ? e.message : 'Login failed'); }
    finally { setLoginBusy(false); }
  }
  useEffect(() => { if (admin && token) void load(tab); }, [admin, token, tab]); // load is intentionally refreshed on tab changes only.
  const visibleTabs = useMemo(() => tabs.filter((item) => permissions.includes(item.permission)), [permissions]);
  useEffect(() => { if (visibleTabs.length && !visibleTabs.some((item) => item.id === tab)) setTab(visibleTabs[0].id); }, [visibleTabs, tab]);

  async function changeAgent(slug: string, visibility: string) {
    const reason = (reasonBySlug[slug] || '').trim();
    if (reason.length < 5) { setError('Agent status change ke liye kam se kam 5 characters ka reason likhein.'); return; }
    setBusySlug(slug); setError(''); setNotice('');
    try {
      await request('/api/platform/admin/agents/' + encodeURIComponent(slug), { method: 'PATCH', body: JSON.stringify({ visibility, reason }) });
      setNotice('Agent status update ho gaya. Audit event record kiya gaya.');
      setReasonBySlug((current) => ({ ...current, [slug]: '' }));
      await load('agents');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update agent'); }
    finally { setBusySlug(''); }
  }
  async function createAgent(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    try {
      await request('/api/platform/admin/agents', { method: 'POST', body: JSON.stringify({ slug: agentSlug, displayName: agentName, vertical: agentVertical, description: agentDescription, reason: agentReason }) });
      setAgentSlug(''); setAgentName(''); setAgentVertical(''); setAgentDescription(''); setAgentReason('');
      setNotice('Agent catalog entry draft ke roop mein create ho gaya.');
      await load('agents');
    } catch (e) { setError(e instanceof Error ? e.message : 'Agent create failed'); }
  }
  async function assignAgent(slug: string) {
    const tenantId = window.prompt('Customer tenant ID:');
    if (!tenantId) return;
    const reason = window.prompt('Assignment reason (minimum 5 characters):');
    if (!reason) return;
    try {
      await request('/api/platform/admin/agents/' + encodeURIComponent(slug) + '/assignments', { method: 'POST', body: JSON.stringify({ tenantId, reason }) });
      setNotice('Published agent customer ko assign ho gaya.');
      await load('agents');
    } catch (e) { setError(e instanceof Error ? e.message : 'Agent assignment failed'); }
  }
  async function createSubscription(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    try {
      await request('/api/platform/admin/subscriptions', { method: 'POST', body: JSON.stringify({ tenantId: newTenantId.trim(), planId: newPlanId.trim(), status: 'trialing', reason: newSubscriptionReason.trim() }) });
      setNewTenantId(''); setNewPlanId(''); setNewSubscriptionReason('');
      setNotice('Manual subscription record create ho gaya; koi payment charge nahi hua.');
      await load('subscriptions');
    } catch (e) { setError(e instanceof Error ? e.message : 'Subscription create failed'); }
  }
  async function createTicket(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    try {
      await request('/api/platform/admin/support', { method: 'POST', body: JSON.stringify({ tenantId: newTicketTenant.trim() || undefined, subject: newTicketSubject.trim(), priority: 'normal' }) });
      setNewTicketSubject(''); setNewTicketTenant('');
      setNotice('Support ticket create ho gaya.');
      await load('support');
    } catch (e) { setError(e instanceof Error ? e.message : 'Ticket create failed'); }
  }
  async function openTenant(id: string) {
    try { const result = await request('/api/platform/admin/tenants/' + encodeURIComponent(id)); setTenantDetail(result as Row); }
    catch (e) { setError(e instanceof Error ? e.message : 'Tenant details could not be loaded'); }
  }
  async function changeTenantStatus(id: string, status: string) {
    const reason = window.prompt('Reason (minimum 5 characters):'); if (!reason) return;
    try { await request('/api/platform/admin/tenants/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status, reason }) }); setNotice('Customer tenant status update ho gaya.'); await load('customers'); await openTenant(id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Tenant update failed'); }
  }
  async function addSupportNote(id: string) {
    const note = window.prompt('Internal note (customer ko visible nahi hogi):'); if (!note || note.trim().length < 2) return;
    try { await request('/api/platform/admin/support/' + encodeURIComponent(id) + '/notes', { method: 'POST', body: JSON.stringify({ note }) }); setNotice('Internal note add ho gayi.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Internal note add nahi hui'); }
  }
  async function updateTicket(id: string) {
    const status = window.prompt('New status: open, in_progress, waiting_customer, resolved, closed');
    if (!status) return;
    const reason = window.prompt('Reason (minimum 5 characters):');
    if (!reason) return;
    try {
      await request('/api/platform/admin/support/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status, reason }) });
      setNotice('Support ticket update ho gaya.');
      await load('support');
    } catch (e) { setError(e instanceof Error ? e.message : 'Ticket update failed'); }
  }
  async function updateSubscription(id: string) {
    const status = window.prompt('New status: trialing, active, past_due, paused, cancelled, expired');
    if (!status) return;
    const reason = window.prompt('Reason (minimum 5 characters):');
    if (!reason) return;
    try {
      await request('/api/platform/admin/subscriptions/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status, reason }) });
      setNotice('Subscription status update ho gaya; koi payment charge nahi hua.');
      await load('subscriptions');
    } catch (e) { setError(e instanceof Error ? e.message : 'Subscription update failed'); }
  }
  function logout() { setToken(''); setAdmin(null); setPermissions([]); setData({}); setPassword(''); setNotice(''); setError(''); }

  const list = (key: string) => Array.isArray(data[key]) ? data[key] as Row[] : [];
  const card = (label: string, value: unknown, hint: string, Icon: typeof Activity) => (
    <div key={label} className="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between"><span className="text-sm font-medium text-ink-600">{label}</span><Icon className="size-5 text-brand-700" /></div>
      <p className="mt-3 text-3xl font-bold text-ink-950">{value === null || value === undefined ? '—' : String(value)}</p>
      <p className="mt-1 text-xs text-ink-500">{hint}</p>
    </div>
  );

  return <div className="min-h-[75vh] bg-ink-50 py-10 sm:py-14">
    <Container>
      {!admin ? <div className="mx-auto max-w-md rounded-3xl border border-ink-100 bg-white p-7 shadow-soft sm:p-9">
        <div className="mb-6 flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><ShieldCheck className="size-7" /></div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Restricted access</p>
        <h1 className="mt-2 text-3xl font-bold text-ink-950">BISHORA Platform Admin</h1>
        <p className="mt-3 text-sm leading-6 text-ink-600">Firebase login ke baad server verify karega ki account ko platform_admins mein provision kiya gaya hai. Customer workspace access se yahan entry nahi milegi.</p>
        <form onSubmit={handleLogin} className="mt-7 space-y-4">
          <label className="block text-sm font-semibold text-ink-700">Admin email<input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-ink-200 px-4 font-normal outline-none focus:border-brand-600" /></label>
          <label className="block text-sm font-semibold text-ink-700">Password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-ink-200 px-4 font-normal outline-none focus:border-brand-600" /></label>
          <button disabled={loginBusy} className="flex h-12 w-full items-center justify-center rounded-xl bg-brand-700 px-5 font-bold text-white hover:bg-brand-800 disabled:opacity-60">{loginBusy ? 'Verifying…' : 'Secure admin login'}</button>
        </form>
        <p className="mt-4 text-xs leading-5 text-ink-500">No public admin signup or self-promotion is available. Initial super-admin provisioning is an operator-only setup task.</p>
      </div> : <div>
        <header className="mb-7 flex flex-col justify-between gap-4 rounded-3xl bg-ink-950 p-6 text-white sm:flex-row sm:items-center sm:p-8">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">BISHORA control plane</p><h1 className="mt-2 text-3xl font-extrabold">Platform Admin</h1><p className="mt-2 text-sm text-ink-200">{admin.email} · {admin.role.replaceAll('_', ' ')}</p></div>
          <button onClick={logout} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-sm font-semibold hover:bg-white/10"><LogOut className="size-4" />Sign out</button>
        </header>
        <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
          <aside className="h-fit rounded-2xl border border-ink-100 bg-white p-3">
            <p className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-ink-400">Administration</p>
            {visibleTabs.map((item) => { const Icon = item.icon; return <button key={item.id} onClick={() => setTab(item.id)} className={`mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold ${tab === item.id ? 'bg-brand-50 text-brand-800' : 'text-ink-600 hover:bg-ink-50'}`}><Icon className="size-4" />{item.label}</button>; })}
          </aside>
          <section className="min-w-0 rounded-2xl border border-ink-100 bg-white p-5 sm:p-7">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-2xl font-bold text-ink-950">{tabs.find((item) => item.id === tab)?.label}</h2><p className="mt-1 text-sm text-ink-500">Live data only after API, Firebase and D1 configuration.</p></div><button onClick={() => void load(tab)} className="inline-flex items-center gap-2 rounded-lg border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-50"><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button></div>
            {error && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle className="mr-2 inline size-4" />{error}</div>}
            {notice && <div role="status" className="mb-5 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</div>}
            {loading && <p className="mb-4 text-sm text-ink-500">Loading secure platform data…</p>}
            {tab === 'overview' && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {card('All tenants', (data.tenants as Row | undefined)?.total, 'Customer accounts', Building2)}
              {card('Published agents', (data.publishedAgents as Row | undefined)?.total, 'Marketplace visibility', Bot)}
              {card('Active subscriptions', (data.activeSubscriptions as Row | undefined)?.total, 'Trialing + active', Users)}
              {card('API requests (30d)', (data.last30DaysUsage as Row | undefined)?.requests, 'Recorded ledger only', Activity)}
              {card('Recorded API cost', money((data.last30DaysUsage as Row | undefined)?.recordedCostMinor, (data.last30DaysUsage as Row | undefined)?.currency), 'Not an invoice total', CircleDollarSign)}
              {card('Errors (30d)', (data.last30DaysErrors as Row | undefined)?.total, 'Only ingested events', AlertTriangle)}
              <p className="text-xs text-ink-500 sm:col-span-2 xl:col-span-3">{String(data.note || 'No inferred or fabricated usage values.')}</p>
            </div>}
            {tab === 'customers' && <div>
              <label className="mb-4 flex max-w-lg items-center gap-2 rounded-xl border border-ink-200 px-3"><Search className="size-4 text-ink-400" /><input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void load('customers', search); }} placeholder="Business name ya contact email" className="h-11 min-w-0 flex-1 outline-none" /><button onClick={() => void load('customers', search)} className="text-sm font-bold text-brand-700">Search</button></label>
              <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Business','Type','Contact email','Created','Tenant ID'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{list('tenants').map((row, i) => <tr key={String(row.id || i)} className="border-t border-ink-100"><td className="p-3 font-semibold"><Cell value={row.businessName} /></td><td className="p-3"><Cell value={row.businessType} /></td><td className="p-3"><Cell value={row.contactEmail} /></td><td className="p-3"><Cell value={date(row.createdAt)} /></td><td className="p-3 text-xs"><Cell value={row.id} /></td></tr>)}</tbody></table></div>
              {!list('tenants').length && !loading && <p className="py-8 text-center text-sm text-ink-500">No tenant records returned.</p>}{tenantDetail && <div className="mt-5 rounded-xl border border-brand-200 bg-brand-50 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">{String((tenantDetail.tenant as Row | undefined)?.businessName || 'Customer detail')}</h3><button onClick={() => setTenantDetail(null)} className="text-sm font-semibold text-brand-800">Close</button></div><pre className="mt-3 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(tenantDetail,null,2)}</pre>{permissions.includes('tenants:manage') && <div className="mt-3 flex flex-wrap gap-2">{['active','suspended','closed'].map((status) => <button key={status} onClick={() => void changeTenantStatus(String((tenantDetail.tenant as Row | undefined)?.id),status)} className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-bold capitalize">Set {status}</button>)}</div>}</div>}
            </div>}
            {tab === 'agents' && <div className="space-y-4">
              {permissions.includes('agents:manage') && <form onSubmit={createAgent} className="grid gap-3 rounded-xl border border-ink-100 bg-ink-50 p-4 md:grid-cols-2"><h3 className="font-bold md:col-span-2">Add agent to catalogue (starts as draft)</h3><input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={agentSlug} onChange={(e) => setAgentSlug(e.target.value)} placeholder="agent-slug" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><input required value={agentName} onChange={(e) => setAgentName(e.target.value)} placeholder="Agent display name" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><input required value={agentVertical} onChange={(e) => setAgentVertical(e.target.value)} placeholder="Business vertical" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><input value={agentDescription} onChange={(e) => setAgentDescription(e.target.value)} placeholder="Short description" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><input required minLength={5} value={agentReason} onChange={(e) => setAgentReason(e.target.value)} placeholder="Audit reason (min 5 chars)" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><button className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-bold text-white">Create draft agent</button></form>}
              {list('agents').map((row) => <article key={String(row.slug)} className="rounded-xl border border-ink-100 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold text-ink-950">{String(row.displayName || row.slug)}</h3><p className="mt-1 text-xs text-ink-500">{String(row.slug)} · {String(row.vertical)} · v{String(row.version)}</p></div><span className="rounded-full bg-ink-100 px-3 py-1 text-xs font-bold">{String(row.visibility)}</span></div><p className="mt-2 text-sm text-ink-600">{String(row.description || '')}</p><label className="mt-4 block text-xs font-semibold text-ink-600">Reason for status change<input value={reasonBySlug[String(row.slug)] || ''} onChange={(e) => setReasonBySlug((current) => ({ ...current, [String(row.slug)]: e.target.value }))} placeholder="Required audit reason (min 5 characters)" className="mt-1 h-10 w-full rounded-lg border border-ink-200 px-3 text-sm" /></label><div className="mt-3 flex flex-wrap gap-2">{(['draft','published','paused','archived'] as const).filter((state) => state !== row.visibility).map((state) => <button key={state} disabled={busySlug === row.slug} onClick={() => { if (window.confirm(`Change ${String(row.slug)} to ${state}?`)) void changeAgent(String(row.slug), state); }} className="rounded-lg border border-ink-200 px-3 py-2 text-xs font-bold capitalize text-ink-700 hover:border-brand-500 disabled:opacity-50">{state}</button>)}<button onClick={() => void assignAgent(String(row.slug))} className="rounded-lg border border-ink-200 px-3 py-2 text-xs font-bold text-ink-700 hover:border-brand-500">Assign to tenant</button></div></article>)}{!list('agents').length && !loading && <p className="py-8 text-center text-sm text-ink-500">No agent catalog records. Apply the Phase 5 migration in staging after approval.</p>}</div>}
            {tab === 'subscriptions' && <div>
              {permissions.includes('subscriptions:manage') && <form onSubmit={createSubscription} className="mb-5 grid gap-3 rounded-xl border border-ink-100 bg-ink-50 p-4 md:grid-cols-2"><h3 className="font-bold md:col-span-2">Create manual subscription (no payment)</h3><input required value={newTenantId} onChange={(e) => setNewTenantId(e.target.value)} placeholder="Customer tenant ID" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><select required value={newPlanId} onChange={(e) => setNewPlanId(e.target.value)} className="h-10 rounded-lg border border-ink-200 px-3 text-sm"><option value="">Select active plan</option>{list('plans').filter((plan) => Number(plan.active) === 1).map((plan) => <option key={String(plan.id)} value={String(plan.id)}>{String(plan.name)} · {String(plan.id)}</option>)}</select><input required minLength={5} value={newSubscriptionReason} onChange={(e) => setNewSubscriptionReason(e.target.value)} placeholder="Reason for audit (min 5 chars)" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><button className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-bold text-white">Create trial subscription</button></form>}
              <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Customer','Plan','Status','Start','End','Provider','Action'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{list('subscriptions').map((row, i) => <tr key={String(row.id || i)} className="border-t border-ink-100">{['businessName','planName','status','startsAt','endsAt','provider'].map((k) => <td key={k} className="p-3"><Cell value={k.endsWith('At') ? date(row[k]) : row[k]} /></td>)}<td className="p-3">{permissions.includes('subscriptions:manage') && <button onClick={() => void updateSubscription(String(row.id))} className="text-xs font-bold text-brand-700">Change status</button>}</td></tr>)}</tbody></table>{!list('subscriptions').length && <p className="py-8 text-center text-sm text-ink-500">No subscription records yet.</p>}</div></div>}
            {tab === 'usage' && <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Tenant','Agent','Provider','Requests','Input tokens','Output tokens','Recorded cost'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{list('usage').map((row, i) => <tr key={String(row.tenantId)+i} className="border-t border-ink-100"><td className="p-3"><Cell value={row.tenantId} /></td><td className="p-3"><Cell value={row.agentSlug} /></td><td className="p-3"><Cell value={row.provider} /></td><td className="p-3"><Cell value={row.requests} /></td><td className="p-3"><Cell value={row.inputTokens} /></td><td className="p-3"><Cell value={row.outputTokens} /></td><td className="p-3"><Cell value={money(row.recordedCostMinor,row.currency)} /></td></tr>)}</tbody></table><p className="mt-4 text-xs text-ink-500">{String(data.note || 'Recorded ledger values only; missing provider costs are not estimated.')}</p></div>}
            {tab === 'analytics' && <div className="space-y-7">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Analytics is based only on records currently ingested in the marketplace database. Clinic appointment conversion and clinic runtime event metrics are reported as separate data sources and are not silently combined.
              </div>
              <div><h3 className="text-lg font-bold text-ink-950">Agent usage & performance proxy</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Agent','Requests','Input tokens','Output tokens','Recorded cost'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{(Array.isArray(data.agentUsage)?data.agentUsage as Row[]:[]).map((row,i)=><tr key={String(row.agentSlug)+i} className="border-t"><td className="p-3"><Cell value={row.agentSlug}/></td><td className="p-3"><Cell value={row.requests}/></td><td className="p-3"><Cell value={row.inputTokens}/></td><td className="p-3"><Cell value={row.outputTokens}/></td><td className="p-3"><Cell value={money(row.recordedCostMinor,row.currency)}/></td></tr>)}</tbody></table></div></div>
              <div><h3 className="text-lg font-bold text-ink-950">Cost & usage by tenant</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Tenant','Requests','Input tokens','Output tokens','Recorded cost'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{(Array.isArray(data.tenantUsage)?data.tenantUsage as Row[]:[]).map((row,i)=><tr key={String(row.tenantId)+i} className="border-t"><td className="p-3"><Cell value={row.tenantId}/></td><td className="p-3"><Cell value={row.requests}/></td><td className="p-3"><Cell value={row.inputTokens}/></td><td className="p-3"><Cell value={row.outputTokens}/></td><td className="p-3"><Cell value={money(row.recordedCostMinor,row.currency)}/></td></tr>)}</tbody></table></div></div>
              <div className="grid gap-5 md:grid-cols-2"><div><h3 className="text-lg font-bold text-ink-950">Conversation status</h3>{(Array.isArray(data.conversationOutcomes)?data.conversationOutcomes as Row[]:[]).map((row,i)=><p key={i} className="mt-2 rounded-lg bg-ink-50 p-3 text-sm">{String(row.status)}: <b>{String(row.conversations)}</b></p>)}</div><div><h3 className="text-lg font-bold text-ink-950">Platform errors</h3>{(Array.isArray(data.platformErrors)?data.platformErrors as Row[]:[]).map((row,i)=><p key={i} className="mt-2 rounded-lg bg-ink-50 p-3 text-sm">{String(row.service)} · {String(row.severity)}: <b>{String(row.events)}</b><span className="block text-xs text-ink-500">Last: {date(row.lastSeen)}</span></p>)}</div></div>
              <div><h3 className="text-lg font-bold text-ink-950">Recent operational events</h3><div className="mt-3 space-y-2">{(Array.isArray(data.recentOperationalEvents)?data.recentOperationalEvents as Row[]:[]).map((row)=><article key={String(row.id)} className="rounded-xl border border-ink-100 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{String(row.severity).toUpperCase()} · {String(row.service)} · {String(row.eventCode)}</strong><span className="text-xs text-ink-500">{date(row.occurredAt)}</span></div><p className="mt-1 text-sm text-ink-700">{String(row.messageSafe)}</p><p className="mt-1 text-xs text-ink-500">Tenant: {String(row.tenantId || 'platform')} · Correlation: {String(row.correlationId || '—')}</p></article>)}</div>{!Array.isArray(data.recentOperationalEvents)||!data.recentOperationalEvents.length?<p className="mt-2 text-sm text-ink-500">No operational events have been ingested for this period.</p>:null}</div>
              <div><h3 className="text-lg font-bold text-ink-950">Daily usage</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Date','Requests','Input tokens','Output tokens','Recorded cost'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{(Array.isArray(data.dailyUsage)?data.dailyUsage as Row[]:[]).map((row,i)=><tr key={String(row.day)+i} className="border-t"><td className="p-3"><Cell value={row.day}/></td><td className="p-3"><Cell value={row.requests}/></td><td className="p-3"><Cell value={row.inputTokens}/></td><td className="p-3"><Cell value={row.outputTokens}/></td><td className="p-3"><Cell value={money(row.recordedCostMinor,row.currency)}/></td></tr>)}</tbody></table></div></div>
              <p className="text-xs text-ink-500">Coverage: {JSON.stringify(data.coverage||{})}. Costs are ledger estimates only, not reconciled invoices. Appointment conversion is not available in the marketplace database.</p>
            </div>}
            {tab === 'logs' && <div className="space-y-3">{list('events').map((row) => <article key={String(row.id)} className="rounded-xl border border-ink-100 p-4"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{String(row.action)}</strong><span className="text-xs text-ink-500">{date(row.createdAt)}</span></div><p className="mt-1 text-sm text-ink-600">{String(row.resourceType)} · {String(row.resourceId || '—')} · {String(row.actorEmail)} ({String(row.actorRole)})</p><p className="mt-1 text-xs text-ink-500">{String(row.reason || '')}</p></article>)}{!list('events').length && <p className="py-8 text-center text-sm text-ink-500">No platform audit events recorded yet.</p>}<h3 className="mt-8 border-t border-ink-100 pt-6 text-lg font-bold text-ink-950">Operational error events</h3><div className="mt-3 space-y-3">{list('operationalEvents').map((row) => <article key={String(row.id)} className="rounded-xl border border-ink-100 p-4"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{String(row.severity).toUpperCase()} · {String(row.eventCode)}</strong><span className="text-xs text-ink-500">{date(row.occurredAt)}</span></div><p className="mt-1 text-sm text-ink-600">{String(row.service)} · {String(row.message)}</p><p className="mt-1 text-xs text-ink-500">Correlation: {String(row.correlationId || '—')} · Tenant: {String(row.tenantId || '—')}</p></article>)}{!list('operationalEvents').length && <p className="py-5 text-sm text-ink-500">No operational error events ingested yet.</p>}</div></div>}
            {tab === 'support' && <div><form onSubmit={createTicket} className="mb-5 grid gap-3 rounded-xl border border-ink-100 bg-ink-50 p-4 md:grid-cols-[1fr_1fr_auto]"><input required minLength={4} value={newTicketSubject} onChange={(e) => setNewTicketSubject(e.target.value)} placeholder="Support issue / subject" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><input value={newTicketTenant} onChange={(e) => setNewTicketTenant(e.target.value)} placeholder="Tenant ID (optional)" className="h-10 rounded-lg border border-ink-200 px-3 text-sm" /><button className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-bold text-white">Create ticket</button></form><div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-ink-50"><tr>{['Subject','Customer','Priority','Status','Assigned','Updated','Action'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{list('tickets').map((row) => <tr key={String(row.id)} className="border-t border-ink-100"><td className="p-3 font-semibold"><Cell value={row.subject} /></td><td className="p-3"><Cell value={row.businessName} /></td><td className="p-3"><Cell value={row.priority} /></td><td className="p-3"><Cell value={row.status} /></td><td className="p-3"><Cell value={row.assignedAdminId} /></td><td className="p-3"><Cell value={date(row.updatedAt)} /></td><td className="p-3"><div className="flex gap-2"><button onClick={() => void updateTicket(String(row.id))} className="text-xs font-bold text-brand-700">Update</button><button onClick={() => void addSupportNote(String(row.id))} className="text-xs font-bold text-brand-700">Add internal note</button></div></td></tr>)}</tbody></table>{!list('tickets').length && <p className="py-8 text-center text-sm text-ink-500">No support tickets returned.</p>}</div></div>}
          </section>
        </div>
      </div>}
    </Container>
  </div>;
}
