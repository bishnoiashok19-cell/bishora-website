import { ArrowLeft, CalendarCheck, Clock3, MessageCircle, ShieldCheck, Stethoscope } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Container } from '../components/ui/Container';
import { Button } from '../components/ui/Button';
import { useSeo } from '../lib/seo';
import { ClinicChatWidget } from '../components/ClinicChatWidget';

const modules = [
  { icon: MessageCircle, title: 'AI Receptionist', text: 'Respond to common clinic questions using information approved by the clinic.' },
  { icon: CalendarCheck, title: 'Appointment workflows', text: 'Check doctor availability, collect booking details and request confirmation.' },
  { icon: Clock3, title: 'Reminders and follow-ups', text: 'Prepare scheduled reminders through connected, approved messaging channels.' },
  { icon: ShieldCheck, title: 'Staff control and handoff', text: 'Escalate uncertain requests and keep clinic staff in control of sensitive actions.' },
];

export default function ClinicAgent() {
  useSeo({
    title: 'Clinic AI Agent | BISHORA Agents',
    description: 'Explore the BISHORA Clinic AI Agent product plan for patient enquiries, appointment workflows and clinic operations.',
    path: '/agents/clinic',
    keywords: ['clinic AI agent', 'clinic appointment automation', 'AI receptionist for clinics'],
  });

  return (
    <div className="bg-white">
      <section className="bg-ink-950 py-20 text-white sm:py-28">
        <Container>
          <Link to="/agents" className="inline-flex items-center gap-2 text-sm font-medium text-ink-300 hover:text-white"><ArrowLeft className="size-4" /> All agents</Link>
          <div className="mt-10 grid items-center gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">BISHORA Clinic AI Agent</p>
              <h1 className="mt-4 text-4xl font-extrabold leading-tight text-white sm:text-5xl">A smarter front desk for modern clinics.</h1>
              <p className="mt-5 max-w-2xl text-lg leading-8 text-ink-200">A planned clinic workspace combining patient enquiries, appointment operations and staff handoff in one system.</p>
              <div className="mt-8 flex flex-wrap gap-3"><Button to="/contact" size="lg">Request a personal agent</Button><Button to="/contact" variant="outlineLight" size="lg">Ask about a pilot</Button></div>
            </div>
            <div className="rounded-3xl border border-white/10 bg-white/5 p-7">
              <div className="flex items-center gap-3"><div className="flex size-12 items-center justify-center rounded-2xl bg-brand-500/20 text-brand-200"><Stethoscope className="size-6" /></div><div><p className="font-bold text-white">Clinic workspace</p><p className="text-sm text-ink-300">Product preview · in development</p></div></div>
              <div className="mt-7 space-y-3">{['Patient enquiries', 'Doctor schedules', 'Appointment calendar', 'Staff handoff'].map((item) => <div key={item} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-ink-100">{item}</div>)}</div>
            </div>
          </div>
        </Container>
      </section>
      <section className="bg-ink-50 py-20">
        <Container>
          <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Planned capabilities</p><h2 className="mt-3 text-3xl font-bold text-ink-950">Designed for the full clinic workflow.</h2><p className="mt-4 leading-7 text-ink-600">These are the intended modules. Live AI, booking, WhatsApp and calendar actions will only be advertised as available after they are connected and tested.</p></div>
          <div className="mt-10 grid gap-5 sm:grid-cols-2">{modules.map(({ icon: Icon, title, text }) => <article key={title} className="rounded-2xl border border-ink-100 bg-white p-6"><Icon className="size-6 text-brand-700" /><h3 className="mt-4 text-lg font-bold text-ink-950">{title}</h3><p className="mt-2 leading-7 text-ink-600">{text}</p></article>)}</div>
          <div className="mt-10 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><strong>Clinical safety:</strong> This assistant is not a doctor. It will not diagnose, prescribe or replace clinical judgement. Uncertain or urgent requests must be directed to qualified clinic staff or appropriate urgent care.</div>
        </Container>
      </section>
      <ClinicChatWidget />
    </div>
  );
}
