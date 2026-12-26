import { ArrowRight, Bot, CalendarDays, MessageCircle, ShieldCheck, Stethoscope } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Container } from '../components/ui/Container';
import { Button } from '../components/ui/Button';
import { useSeo } from '../lib/seo';

const capabilities = [
  { icon: MessageCircle, title: 'Customer conversations', text: 'Answer routine questions using business-approved information.' },
  { icon: CalendarDays, title: 'Bookings and workflows', text: 'Connect enquiries to structured business processes and staff handoff.' },
  { icon: ShieldCheck, title: 'Business control', text: 'Keep people in control of important actions, permissions and approvals.' },
];

export default function Agents() {
  useSeo({
    title: 'AI Agents for Businesses | BISHORA',
    description: 'Explore BISHORA business AI agents. Start with the Clinic AI Agent and discover purpose-built automation for growing businesses.',
    path: '/agents',
    keywords: ['business AI agents', 'clinic AI receptionist', 'AI business automation'],
  });

  return (
    <div className="bg-white">
      <section className="relative overflow-hidden bg-ink-950 py-24 text-white sm:py-32">
        <div className="bg-dot-grid absolute inset-0 opacity-60" />
        <Container className="relative">
          <p className="mb-5 text-xs font-bold uppercase tracking-[0.2em] text-brand-300">BISHORA Agents</p>
          <div className="max-w-4xl">
            <h1 className="text-4xl font-extrabold leading-tight text-white sm:text-6xl">AI agents built around the way your business works.</h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-200">Purpose-built assistants and business applications — designed for real workflows, with people in control.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button to="/agents/clinic" size="lg" iconRight={<ArrowRight className="size-5" />}>Explore Clinic Agent</Button>
              <Button to="/contact" size="lg" variant="outlineLight">Build a personal agent</Button>
            </div>
          </div>
        </Container>
      </section>

      <section className="bg-ink-50 py-20 sm:py-24">
        <Container>
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Explore the collection</p>
            <h2 className="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">Agents for different business needs.</h2>
            <p className="mt-4 leading-7 text-ink-600">We are developing the first agent experience now. More business categories will be introduced after their workflows are tested.</p>
          </div>
          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <article className="rounded-3xl border border-brand-200 bg-white p-7 shadow-soft sm:p-9">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><Stethoscope className="size-7" /></div>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-brand-700">First product · In development</p>
              <h3 className="mt-2 text-2xl font-bold text-ink-950">Clinic AI Agent</h3>
              <p className="mt-3 leading-7 text-ink-600">A clinic-focused assistant concept for patient enquiries, appointment workflows, staff handoff and clinic operations.</p>
              <ul className="mt-5 space-y-2 text-sm text-ink-700">
                <li>• Patient enquiry and FAQ assistant</li><li>• Doctor, service and availability workflows</li><li>• Appointment management and reminders</li><li>• Separate clinic roles and workspace</li>
              </ul>
              <Link to="/agents/clinic" className="mt-7 inline-flex items-center gap-2 font-semibold text-brand-700 hover:text-brand-900">View product plan <ArrowRight className="size-4" /></Link>
            </article>
            <article className="rounded-3xl border border-ink-200 bg-white p-7 sm:p-9">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-ink-100 text-ink-700"><Bot className="size-7" /></div>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-ink-500">Coming after the first release</p>
              <h3 className="mt-2 text-2xl font-bold text-ink-950">More business agents</h3>
              <p className="mt-3 leading-7 text-ink-600">Sales, real estate, restaurants, e-commerce and service businesses will get dedicated workflows after the core platform is proven.</p>
              <Button to="/contact" variant="outline" className="mt-7">Discuss your business</Button>
            </article>
          </div>
        </Container>
      </section>

      <section className="bg-white py-20">
        <Container>
          <div className="grid gap-8 md:grid-cols-3">
            {capabilities.map(({ icon: Icon, title, text }) => <div key={title} className="rounded-2xl border border-ink-100 p-6"><Icon className="size-6 text-brand-700" /><h3 className="mt-4 text-lg font-bold">{title}</h3><p className="mt-2 text-sm leading-6 text-ink-600">{text}</p></div>)}
          </div>
        </Container>
      </section>
    </div>
  );
}
