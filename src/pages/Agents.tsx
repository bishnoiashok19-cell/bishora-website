import { useMemo, useState } from 'react';
import { ArrowRight, Bot, Check, GitCompareArrows, Search, Stethoscope } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Container } from '../components/ui/Container';
import { Button } from '../components/ui/Button';
import { agentCategories, marketplaceAgents, type AgentCategory } from '../data/agentMarketplace';
import { useSeo } from '../lib/seo';

export default function Agents() {
  const [category, setCategory] = useState<AgentCategory | 'All'>('All');
  const [query, setQuery] = useState('');
  const [compare, setCompare] = useState<string[]>([]);

  useSeo({
    title: 'AI Agent Marketplace for Businesses | BISHORA',
    description: 'Explore purpose-built BISHORA AI agent concepts for clinics, sales, real estate, restaurants and online stores. Request a tailored agent for your business.',
    path: '/agents',
    keywords: ['AI agent marketplace', 'business AI agents', 'custom AI agent development'],
  });

  const filtered = useMemo(() => marketplaceAgents.filter((agent) => {
    const matchesCategory = category === 'All' || agent.category === category;
    const haystack = [agent.name, agent.summary, agent.category, agent.bestFor].join(' ').toLowerCase();
    return matchesCategory && haystack.includes(query.trim().toLowerCase());
  }), [category, query]);

  const selected = marketplaceAgents.filter((agent) => compare.includes(agent.slug));
  const toggleCompare = (slug: string) => setCompare((current) =>
    current.includes(slug) ? current.filter((item) => item !== slug) : current.length < 3 ? [...current, slug] : current,
  );

  return (
    <div className="bg-white">
      <section className="relative overflow-hidden bg-ink-950 py-20 text-white sm:py-28">
        <div className="bg-dot-grid absolute inset-0 opacity-50" />
        <Container className="relative">
          <p className="mb-5 text-xs font-bold uppercase tracking-[0.2em] text-brand-300">BISHORA Agents Marketplace</p>
          <div className="max-w-4xl">
            <h1 className="text-4xl font-extrabold leading-tight text-white sm:text-6xl">Find an agent for your workflow. Or build one around your business.</h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-200">Explore purpose-built agent concepts. Every deployment is configured around your business, permissions, integrations and budget.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button to="#agent-catalogue" size="lg" iconRight={<ArrowRight className="size-5" />}>Explore agents</Button>
              <Button to="/contact?service=Custom%20AI%20Agent" size="lg" variant="outlineLight">Request a custom agent</Button>
            </div>
          </div>
          <div className="mt-12 grid max-w-3xl gap-3 sm:grid-cols-3">
            {['Custom to your workflow', 'Human-approved actions', 'Budget-led configuration'].map((item) => <div key={item} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-ink-100"><Check className="mr-2 inline size-4 text-brand-300" />{item}</div>)}
          </div>
        </Container>
      </section>

      <section id="agent-catalogue" className="bg-ink-50 py-16 sm:py-20">
        <Container>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Explore the collection</p>
              <h2 className="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">Purpose-built agents by business category.</h2>
              <p className="mt-4 leading-7 text-ink-600">The Clinic AI Agent is the first product in planning. Other verticals are clearly marked as planned concepts until their workflows are built and verified.</p>
            </div>
            <label className="relative block w-full lg:max-w-sm">
              <span className="sr-only">Search agents</span>
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search agents or business type" className="h-12 w-full rounded-full border border-ink-200 bg-white pl-11 pr-4 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
            </label>
          </div>

          <div className="mt-8 flex gap-2 overflow-x-auto pb-2" aria-label="Filter by category">
            {(['All', ...agentCategories] as const).map((item) => <button key={item} type="button" onClick={() => setCategory(item)} aria-pressed={category === item} className={\`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition \${category === item ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-brand-300'}\`}>{item}</button>)}
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((agent) => <article key={agent.slug} className="flex flex-col rounded-3xl border border-ink-100 bg-white p-6 shadow-soft">
              <div className="flex items-start justify-between gap-3">
                <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">{agent.category === 'Healthcare' ? <Stethoscope className="size-6" /> : <Bot className="size-6" />}</span>
                <span className={\`rounded-full px-3 py-1 text-xs font-bold \${agent.status === 'pilot-planning' ? 'bg-brand-50 text-brand-800' : 'bg-ink-100 text-ink-600'}\`}>{agent.status === 'pilot-planning' ? 'First product · planning' : 'Coming later'}</span>
              </div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.15em] text-brand-700">{agent.category}</p>
              <h3 className="mt-2 text-xl font-bold text-ink-950">{agent.name}</h3>
              <p className="mt-3 flex-1 text-sm leading-6 text-ink-600">{agent.summary}</p>
              <p className="mt-4 text-xs text-ink-500">Best for: {agent.bestFor}</p>
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-5">
                <Link to={\`/agents/\${agent.slug}\`} className="inline-flex items-center gap-2 text-sm font-bold text-brand-700 hover:text-brand-900">View details <ArrowRight className="size-4" /></Link>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink-600">
                  <input type="checkbox" checked={compare.includes(agent.slug)} onChange={() => toggleCompare(agent.slug)} disabled={!compare.includes(agent.slug) && compare.length >= 3} className="size-4 accent-brand-700" />
                  Compare
                </label>
              </div>
            </article>)}
          </div>
          {filtered.length === 0 && <div className="mt-8 rounded-2xl border border-dashed border-ink-300 bg-white p-10 text-center text-ink-600">No agents match this search. Try another category or keyword.</div>}

          <div className="mt-10 rounded-3xl border border-brand-200 bg-white p-6 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-700">Your business, your requirements</p><h3 className="mt-2 text-2xl font-bold text-ink-950">Need something different?</h3><p className="mt-2 max-w-2xl text-sm leading-6 text-ink-600">Tell us your workflow and budget. BISHORA will scope a custom agent instead of forcing you into a fixed package.</p></div>
              <Button to="/contact?service=Custom%20AI%20Agent" iconRight={<ArrowRight className="size-4" />}>Request a custom agent</Button>
            </div>
          </div>
        </Container>
      </section>

      {selected.length > 0 && <section className="bg-white py-14">
        <Container>
          <div className="flex items-center gap-3"><GitCompareArrows className="size-6 text-brand-700" /><div><h2 className="text-2xl font-bold text-ink-950">Agent comparison</h2><p className="text-sm text-ink-600">Compare up to three catalogue concepts. Availability and integrations are subject to build and verification.</p></div></div>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-ink-200">
            <table className="w-full min-w-[620px] border-collapse text-left text-sm">
              <thead className="bg-ink-50"><tr><th className="p-4">What to compare</th>{selected.map((agent) => <th key={agent.slug} className="p-4">{agent.name}</th>)}</tr></thead>
              <tbody>{[
                ['Category', (agent: typeof selected[number]) => agent.category],
                ['Best for', (agent: typeof selected[number]) => agent.bestFor],
                ['Status', (agent: typeof selected[number]) => agent.status === 'pilot-planning' ? 'Pilot planning' : 'Planned'],
                ['Demo', (agent: typeof selected[number]) => agent.demoAvailable ? 'Scripted preview' : 'Not available yet'],
                ['Capabilities', (agent: typeof selected[number]) => agent.capabilities.slice(0, 3).join(', ')],
              ].map(([label, value]) => <tr key={label as string} className="border-t border-ink-100"><th className="p-4 font-semibold text-ink-700">{label as string}</th>{selected.map((agent) => <td key={agent.slug} className="p-4 text-ink-600">{(value as (agent: typeof selected[number]) => string)(agent)}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <button type="button" onClick={() => setCompare([])} className="mt-4 text-sm font-semibold text-brand-700 hover:text-brand-900">Clear comparison</button>
        </Container>
      </section>}

      <section className="bg-ink-950 py-16 text-white">
        <Container className="grid gap-8 md:grid-cols-[1fr_auto] md:items-center">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Pricing and custom scope</p><h2 className="mt-3 text-3xl font-bold text-white">One business. One right-sized solution.</h2><p className="mt-3 max-w-2xl leading-7 text-ink-200">Pricing depends on workflows, integrations, usage and support needs. We do not publish unverified fixed prices or promise integrations that are not ready.</p></div>
          <Button to="/contact?service=Custom%20AI%20Agent" variant="accent">Discuss your budget <ArrowRight className="size-4" /></Button>
        </Container>
      </section>
    </div>
  );
}
