import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { MessageCircle, Send, ShieldCheck, UserRound, Bot, LoaderCircle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { createPublicLocalBusinessChatSession, sendPublicLocalBusinessChatMessage, type PublicLocalBusinessChatSession } from '../lib/marketplaceApi';

type ChatMessage = { role: 'user' | 'assistant'; text: string; handoff?: boolean };

export default function LocalBusinessBookingChat() {
  const { tenantId = '' } = useParams();
  const [session, setSession] = useState<PublicLocalBusinessChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void createPublicLocalBusinessChatSession(tenantId)
      .then((created) => {
        if (!active) return;
        setSession(created);
        setMessages([{ role: 'assistant', text: `नमस्ते! मैं ${created.tenantName} का AI Service Booking Assistant Assistant हूँ। आप अपने सर्विस, उपलब्ध समय और बुकिंग के बारे में पूछ सकते हैं।` }]);
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Chat is currently unavailable.'); })
      .finally(() => { if (active) setStarting(false); });
    return () => { active = false; };
  }, [tenantId]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!session || !message || busy) return;
    setDraft('');
    setError('');
    setMessages((current) => [...current, { role: 'user', text: message }]);
    setBusy(true);
    try {
      const result = await sendPublicLocalBusinessChatMessage(session, message);
      setMessages((current) => [...current, { role: 'assistant', text: result.answer, handoff: result.handoffRequired }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Message could not be sent. Please retry.');
      setDraft(message);
    } finally { setBusy(false); }
  }

  return (
    <main className="min-h-[75vh] bg-ink-50 px-4 py-10 sm:py-16">
      <section className="mx-auto flex min-h-[620px] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-ink-200 bg-white shadow-soft">
        <header className="flex items-center gap-3 bg-ink-950 px-5 py-5 text-white sm:px-7">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-500/20 text-brand-200"><MessageCircle className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="font-bold">Customer Support</h1>
            <p className="text-xs text-ink-300">{session?.tenantName || 'BISHORA AI Assistant'} · AI support with staff handoff</p>
          </div>
          <ShieldCheck className="size-5 shrink-0 text-brand-300" aria-label="Secure support session" />
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto bg-ink-50 p-4 sm:p-6" aria-live="polite">
          {starting && <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-500"><LoaderCircle className="size-4 animate-spin" /> Starting secure chat…</div>}
          {!starting && error && !session && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
          {messages.map((message, index) => (
            <div key={index} className={`flex gap-2 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {message.role === 'assistant' && <span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-800"><Bot className="size-4" /></span>}
              <div className={`max-w-[86%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${message.role === 'user' ? 'rounded-br-md bg-brand-700 text-white' : 'rounded-bl-md border border-ink-200 bg-white text-ink-800'}`}>
                {message.text}
                {message.handoff && <p className="mt-2 border-t border-ink-200 pt-2 text-xs font-semibold text-brand-800">Request saved for staff review.</p>}
              </div>
              {message.role === 'user' && <span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-ink-200 text-ink-700"><UserRound className="size-4" /></span>}
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-xs text-ink-500"><LoaderCircle className="size-4 animate-spin" /> AI is responding…</div>}
          <div ref={endRef} />
        </div>

        {error && session && <p className="mx-4 mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800 sm:mx-6" role="alert">{error}</p>}
        <form onSubmit={(event) => void submit(event)} className="flex items-end gap-2 border-t border-ink-100 bg-white p-4 sm:p-5">
          <label className="sr-only" htmlFor="local-business-booking-message">Your message</label>
          <textarea id="ecommerce-support-message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={2} placeholder="अपना सवाल लिखें…" disabled={!session || busy} className="max-h-32 min-h-12 flex-1 resize-y rounded-2xl border border-ink-200 px-4 py-3 text-sm text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-ink-50" />
          <button type="submit" disabled={!session || busy || !draft.trim()} aria-label="Send message" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"><Send className="size-5" /></button>
        </form>
        <p className="px-5 pb-4 text-center text-[11px] leading-5 text-ink-400">AI केवल बिजनेस द्वारा प्रकाशित सर्विस और उपलब्ध स्लॉट बताएगा। बुकिंग स्टाफ की पुष्टि के बाद ही कन्फर्म होगी। Password, OTP या कार्ड की जानकारी साझा न करें।</p>
      </section>
    </main>
  );
}
