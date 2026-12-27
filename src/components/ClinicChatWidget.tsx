import { useEffect, useState, type FormEvent } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';

type ChatSession = { sessionId: string; token: string; clinicName: string; expiresAt: string };
type ChatLine = { id: string; text: string; direction: 'visitor' | 'system' };

const apiBase = (import.meta.env.VITE_CLINIC_API_URL || '').replace(/\/+$/, '');
const clinicSlug = (import.meta.env.VITE_CLINIC_CHAT_SLUG || '').trim();

export function ClinicChatWidget() {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<ChatSession | null>(null);
  const [lines, setLines] = useState<ChatLine[]>([
    { id: 'welcome', direction: 'system', text: 'Namaste! Aap apna clinic enquiry message bhej sakte hain.' },
  ]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !session) return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch(`${apiBase}/api/public/chat/sessions/${encodeURIComponent(session.sessionId)}/messages`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (!response.ok) return;
        const data = await response.json();
        if (active && Array.isArray(data.messages)) {
          setLines(data.messages.map((item: { id: string; body: string; direction: string }) => ({
            id: item.id, text: item.body, direction: item.direction === 'visitor' ? 'visitor' : 'system',
          })));
        }
      } catch {
        // Keep the last confirmed transcript visible during temporary network loss.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [open, session]);

  if (!apiBase || !clinicSlug) return null;

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = message.trim();
    if (!text || text.length > 2000 || busy) return;
    setBusy(true);
    setError('');
    try {
      let active = session;
      if (!active) {
        const created = await fetch(`${apiBase}/api/public/chat/${encodeURIComponent(clinicSlug)}/session`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        const sessionData = await created.json();
        if (!created.ok) throw new Error(sessionData?.error?.message || 'Chat could not be started.');
        active = sessionData as ChatSession;
        setSession(active);
      }
      const response = await fetch(`${apiBase}/api/public/chat/sessions/${encodeURIComponent(active.sessionId)}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${active.token}` },
        body: JSON.stringify({ message: text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || 'Message could not be sent.');
      setLines((current) => [...current, { id: result.messageId, direction: 'visitor', text }]);
      setMessage('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chat is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-[70]">
      {open && (
        <section aria-label="Clinic chat" className="mb-3 flex w-[min(22rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-2xl">
          <header className="flex items-center justify-between bg-ink-950 px-4 py-3 text-white">
            <div><p className="font-semibold">Clinic enquiry</p><p className="text-xs text-ink-300">Secure website message</p></div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="rounded-lg p-2 hover:bg-white/10"><X className="size-4" /></button>
          </header>
          <div className="max-h-72 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {lines.map((line) => (
              <div key={line.id} className={line.direction === 'visitor' ? 'ml-8 rounded-xl bg-brand-50 px-3 py-2 text-sm text-ink-900' : 'mr-5 rounded-xl bg-ink-50 px-3 py-2 text-sm text-ink-700'}>{line.text}</div>
            ))}
            <p className="text-xs leading-5 text-ink-500">AI assistant sirf clinic ki confirmed public information par jawab deta hai; medical salah, diagnosis ya emergency handle nahi karta. Chat messages clinic ki retention policy ke mutabik adhiktam 30 din rakhe ja sakte hain. Sensitive medical details share na karein. Emergency mein chat ka intezar na karein.</p>
          </div>
          <form onSubmit={send} className="border-t border-ink-100 p-3">
            <label htmlFor="clinic-chat-message" className="sr-only">Your message</label>
            <div className="flex items-end gap-2">
              <textarea id="clinic-chat-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} rows={2} placeholder="Apna message likhein..." className="min-h-11 flex-1 resize-none rounded-xl border border-ink-200 px-3 py-2 text-sm outline-none focus:border-brand-500" />
              <button type="submit" disabled={!message.trim() || busy} aria-label="Send message" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white disabled:cursor-not-allowed disabled:opacity-50"><Send className="size-4" /></button>
            </div>
            {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
            <p className="mt-2 text-[10px] text-ink-400">Maximum 2,000 characters · 24-hour session. Medical records ya emergency details share na karein.</p>
          </form>
        </section>
      )}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={open ? 'Close clinic chat' : 'Open clinic chat'} className="ml-auto flex size-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700">
        {open ? <X className="size-6" /> : <MessageCircle className="size-6" />}
      </button>
    </div>
  );
}
