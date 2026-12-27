import { useState } from 'react';
import { createDemoSession, isMarketplaceApiConfigured, sendDemoIntent, type DemoSession } from '../lib/marketplaceApi';
import { ArrowLeft, ArrowRight, Bot, CheckCircle2, CircleHelp, Clock3, ShieldCheck, Sparkles, Stethoscope } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Container } from '../components/ui/Container';
import { marketplaceAgents } from '../data/agentMarketplace';
import { useSeo } from '../lib/seo';
import NotFound from './NotFound';

const previewAnswers: Record<string, string> = {
  hours: 'Sample response: The clinic hours and holiday schedule would be answered from the clinic-approved knowledge base. This preview does not look up a real clinic.',
  appointment: 'Sample response: I can collect your preferred doctor, service and time, then ask the clinic system to check availability. No appointment is created in this preview.',
  staff: 'Sample response: I can prepare a summary and route your request to authorised clinic staff. No message is sent from this preview.',
};

export default function AgentDetail() {
  const { slug } = useParams();
  const agent = marketplaceAgents.find((item) => item.slug === slug);
  const [preview, setPreview] = useState('');
  const [demoSession, setDemoSession] = useState<DemoSession | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState('');

  async function runDemo(intent: keyof typeof previewAnswers) {
    setDemoBusy(true); setDemoError('');
    try {
      if (isMarketplaceApiConfigured() && agent) {
        const session = demoSession ?? await createDemoSession(agent.slug);
        if (!demoSession) setDemoSession(session);
        const result = await sendDemoIntent(session, intent);
        setPreview(result.answer);
      } else {
        setPreview(previewAnswers[intent]);
      }
    } catch (cause) {
      setDemoError(cause instanceof Error ? cause.message : 'Demo unavailable. Please try again.');
    } finally { setDemoBusy(false); }
  }

  useSeo({
    title: agent ? \`\${agent.name} | BISHORA Agents\` : 'Agent not found | BISHORA',
    description: agent?.summary ?? 'Explore BISHORA custom AI agents.',
    path: agent ? \`/agents/\${agent.slug}\` : '/agents',
    noindex: !agent,
  });

  if (!agent) return <NotFound />;

  return (
    <div className="bg-white">
      <section className="bg-ink-950 py-16 text-white sm:py-20">
        <Container>
          <Link to="/agents" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-300 hover:text-white"><ArrowLeft className="size-4" /> All agents</Link>
          <div className="mt-9 grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">{agent.category} · BISHORA Agents</p>
              <h1 className="mt-4 text-4xl font-extrabold leading-tight text-white sm:text-5xl">{agent.name}</h1>
              <p className="mt-5 max-w-2xl text-lg leading-8 text-ink-200">{agent.description}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href="#demo" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-brand-600 px-6 py-3 font-semibold text-white hover:bg-brand-700">Try preview <Sparkles className="size-4" /></a>
                <Button to="/agents/request" variant="outlineLight">Request a tailored quote</Button>
              </div>
            </div>
            <div className="rounded-3xl border border-white/10 bg-white/5 p-7">
              <div className="flex items-center gap-3"><span className="flex size-12 items-center justify-center rounded-2xl bg-brand-500/20 text-brand-200">{agent.category === 'Healthcare' ? <Stethoscope className="size-6" /> : <Bot className="size-6" />}</span><div><p className="font-bold text-white">Agent overview</p><p className="text-sm text-ink-300">{agent.status === 'pilot-planning' ? 'First product · pilot planning' : 'Planned concept · not available yet'}</p></div></div>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.15em] text-ink-300">Best for</p><p className="mt-2 text-ink-100">{agent.bestFor}</p>
              <div className="mt-6 flex items-start gap-3 text-sm leading-6 text-ink-300"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-300" />Features and integrations are enabled only after tenant configuration, permission review and testing.</div>
            </div>
          </div>
        </Container>
      </section>

      <section className="py-16 sm:py-20">
        <Container className="grid gap-12 lg:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-700">Capabilities</p>
            <h2 className="mt-3 text-3xl font-bold text-ink-950">What this agent is designed to do</h2>
            <ul className="mt-7 space-y-4">{agent.capabilities.map((item) => <li key={item} className="flex gap-3 text-ink-700"><CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand-700" />{item}</li>)}</ul>
            <h3 className="mt-10 text-xl font-bold text-ink-950">Potential integrations</h3>
            <ul className="mt-4 space-y-3">{agent.integrations.map((item) => <li key={item} className="flex gap-3 text-sm text-ink-600"><CircleHelp className="size-4 shrink-0 text-ink-400" />{item}</li>)}</ul>
          </div>

          <div id="demo" className="rounded-3xl border border-ink-200 bg-ink-50 p-6 sm:p-8">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-700">Demo and trial</p>
            <h2 className="mt-3 text-2xl font-bold text-ink-950">Explore a sample interaction</h2>
            {agent.demoAvailable ? <>
              <p className="mt-3 text-sm leading-6 text-ink-600">Choose a sample question to see the intended workflow.</p>
              <div className="mt-6 grid gap-2">
                <button type="button" onClick={() => void runDemo('hours')} disabled={demoBusy} className="rounded-xl border border-ink-200 bg-white p-4 text-left text-sm font-semibold text-ink-800 hover:border-brand-400">What are the clinic hours?</button>
                <button type="button" onClick={() => void runDemo('appointment')} disabled={demoBusy} className="rounded-xl border border-ink-200 bg-white p-4 text-left text-sm font-semibold text-ink-800 hover:border-brand-400">I want to request an appointment.</button>
                <button type="button" onClick={() => void runDemo('staff')} disabled={demoBusy} className="rounded-xl border border-ink-200 bg-white p-4 text-left text-sm font-semibold text-ink-800 hover:border-brand-400">Can clinic staff help me?</button>
              </div>
              {demoBusy && <p className="mt-4 text-sm text-ink-500" role="status">Preparing your sample response…</p>}
              {demoError && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{demoError}</p>}
              {preview && <div className="mt-5 rounded-2xl border border-brand-200 bg-white p-5 text-sm leading-6 text-ink-700" role="status">{preview}</div>}
              <p className="mt-4 text-xs leading-5 text-ink-500">This is a scripted product preview, not a live AI session. It does not access patient records, send messages or book appointments.</p>
              <Button to="/agents/request?agent=clinic-ai-agent" className="mt-6" fullWidth>Request a controlled pilot <ArrowRight className="size-4" /></Button>
            </> : <>
              <p className="mt-3 text-sm leading-6 text-ink-600">A working demo is not available yet because this agent's workflow is still planned. You can register your interest and discuss a custom build.</p>
              <div className="mt-6 flex items-center gap-3 rounded-xl border border-ink-200 bg-white p-4 text-sm text-ink-600"><Clock3 className="size-5 text-ink-400" /> Demo will be published after workflow and safety testing.</div>
              <Button to="/agents/request" className="mt-6" fullWidth>Discuss this agent</Button>
            </>}
          </div>
        </Container>
      </section>

      <section className="bg-ink-50 py-16">
        <Container>
          <div className="grid gap-8 lg:grid-cols-[1fr_0.8fr] lg:items-center">
            <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-700">Pricing plans</p><h2 className="mt-3 text-3xl font-bold text-ink-950">A quote based on your actual requirements.</h2><p className="mt-4 max-w-2xl leading-7 text-ink-600">There is no one-size-fits-all price. The proposal will separate initial setup, selected integrations, expected AI usage and ongoing support. The final scope and cost are confirmed before any work or subscription begins.</p></div>
            <div className="grid gap-3">
              {[{ name: 'Core', detail: 'One focused workflow, essential knowledge and a limited set of approved actions.' }, { name: 'Growth', detail: 'Multiple workflows, selected integrations, staff handoff and usage reporting.' }, { name: 'Advanced', detail: 'Multi-role workflows, deeper integrations, governance and tailored operations.' }].map((plan) => <div key={plan.name} className="rounded-2xl border border-ink-200 bg-white p-5"><div className="flex items-center justify-between gap-3"><h3 className="font-bold text-ink-950">{plan.name} scope</h3><span className="text-xs font-semibold text-brand-700">Custom quote</span></div><p className="mt-2 text-sm leading-6 text-ink-600">{plan.detail}</p></div>)}
              <div className="rounded-2xl border border-ink-200 bg-white p-6"><h3 className="font-bold text-ink-950">Every proposal is scoped against</h3><ul className="mt-4 space-y-3 text-sm text-ink-600">{['One-time design and setup', 'Features and integrations selected', 'Estimated monthly model and channel usage', 'Maintenance and support level'].map((item) => <li key={item} className="flex gap-2"><CheckCircle2 className="size-4 text-brand-700" />{item}</li>)}</ul><p className="mt-4 text-xs leading-5 text-ink-500">These are scope levels, not compulsory packages. Features can be adjusted to your workflow and budget. No price is charged or implied until a written proposal is approved.</p><Button to="/agents/request" className="mt-6" fullWidth>Request a custom proposal</Button></div>
            </div>
          </div>
        </Container>
      </section>
    </div>
  );
}
