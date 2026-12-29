import { useEffect, useState, type FormEvent } from 'react';
import { CalendarCheck, MessageCircle, Send, X } from 'lucide-react';

type ChatSession = { sessionId: string; token: string; clinicName: string; expiresAt: string };
type ChatLine = { id: string; text: string; direction: 'visitor' | 'system' };
type Doctor = { id: string; name: string; specialty?: string };
type Service = { id: string; name: string; durationMinutes: number; feeMinor: number; currency: string };
type Slot = { id: string; startsAt: string; endsAt: string; doctorId: string; serviceId: string };

const apiBase = (import.meta.env.VITE_CLINIC_API_URL || '').replace(/\\/+$/, '');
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
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingNotice, setBookingNotice] = useState('');
  const [bookingError, setBookingError] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [doctorId, setDoctorId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotId, setSlotId] = useState('');
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');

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

  async function openBooking() {
    setBookingOpen(true);
    setBookingError('');
    setBookingNotice('');
    if (doctors.length && services.length) return;
    try {
      const [clinicResponse, doctorResponse, serviceResponse] = await Promise.all([
        fetch(`${apiBase}/api/public/clinics/${encodeURIComponent(clinicSlug)}`),
        fetch(`${apiBase}/api/public/clinics/${encodeURIComponent(clinicSlug)}/doctors`),
        fetch(`${apiBase}/api/public/clinics/${encodeURIComponent(clinicSlug)}/services`),
      ]);
      const [clinicData, doctorData, serviceData] = await Promise.all([
        clinicResponse.json(), doctorResponse.json(), serviceResponse.json(),
      ]);
      if (!clinicResponse.ok || !doctorResponse.ok || !serviceResponse.ok) {
        throw new Error('Clinic booking details could not be loaded.');
      }
      if (clinicData.clinic?.booking_enabled !== 1) throw new Error('Online appointment requests are currently disabled by this clinic.');
      setTimezone(clinicData.clinic?.timezone || 'Asia/Kolkata');
      setDoctors(doctorData.doctors || []);
      setServices(serviceData.services || []);
    } catch (cause) {
      setBookingError(cause instanceof Error ? cause.message : 'Booking is temporarily unavailable.');
    }
  }

  async function loadSlots(nextDoctorId = doctorId, nextServiceId = serviceId, nextDate = appointmentDate) {
    setSlots([]);
    setSlotId('');
    if (!nextDoctorId || !nextServiceId || !nextDate) return;
    try {
      const response = await fetch(`${apiBase}/api/public/clinics/${encodeURIComponent(clinicSlug)}/slots?doctorId=${encodeURIComponent(nextDoctorId)}&serviceId=${encodeURIComponent(nextServiceId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || 'Available slots could not be loaded.');
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      });
      const sameDay = (data.slots || []).filter((slot: Slot) => formatter.format(new Date(slot.startsAt)) === nextDate);
      setSlots(sameDay);
      if (!sameDay.length) setBookingError('Is date par koi open slot nahi mila. Doosri date select karein.');
      else setBookingError('');
    } catch (cause) {
      setBookingError(cause instanceof Error ? cause.message : 'Slots could not be loaded.');
    }
  }

  async function submitBooking(event: FormEvent) {
    event.preventDefault();
    if (!slotId || !doctorId || !serviceId || !patientName.trim() || !patientPhone.trim() || bookingBusy) return;
    setBookingBusy(true);
    setBookingError('');
    setBookingNotice('');
    try {
      const response = await fetch(`${apiBase}/api/public/clinics/${encodeURIComponent(clinicSlug)}/appointments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slotId, doctorId, serviceId,
          patient: { name: patientName.trim(), phone: patientPhone.trim() },
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || 'Appointment request could not be submitted.');
      setBookingNotice(`Request received. Appointment ID: ${data.appointment.id}. Clinic staff approval ke baad hi appointment confirm hoga.`);
      setSlotId('');
      setPatientName('');
      setPatientPhone('');
      setSlots([]);
    } catch (cause) {
      setBookingError(cause instanceof Error ? cause.message : 'Appointment request failed.');
    } finally {
      setBookingBusy(false);
    }
  }

  const inputClass = 'mt-1 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900';

  return (
    <div className="fixed bottom-5 right-5 z-[70]">
      {open && (
        <section aria-label="Clinic chat and appointment booking" className="mb-3 flex w-[min(23rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-2xl">
          <header className="flex items-center justify-between bg-ink-950 px-4 py-3 text-white">
            <div><p className="font-semibold">Clinic enquiry</p><p className="text-xs text-ink-300">Secure website message</p></div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="rounded-lg p-2 hover:bg-white/10"><X className="size-4" /></button>
          </header>
          <div className="max-h-72 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {lines.map((line) => (
              <div key={line.id} className={line.direction === 'visitor' ? 'ml-8 rounded-xl bg-brand-50 px-3 py-2 text-sm text-ink-900' : 'mr-5 rounded-xl bg-ink-50 px-3 py-2 text-sm text-ink-700'}>{line.text}</div>
            ))}
            <p className="text-xs leading-5 text-ink-500">AI assistant sirf clinic ki confirmed public information par jawab deta hai; medical salah, diagnosis ya emergency handle nahi karta. Sensitive medical details share na karein. Emergency mein chat ka intezar na karein.</p>
          </div>
          <div className="border-t border-ink-100 px-3 pt-3">
            <button type="button" onClick={() => void openBooking()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800"><CalendarCheck className="size-4" /> Book appointment</button>
            {bookingOpen && <form onSubmit={submitBooking} className="mt-3 max-h-80 space-y-2 overflow-y-auto rounded-xl border border-ink-100 p-3">
              <div className="flex items-center justify-between"><b className="text-sm">Appointment request</b><button type="button" onClick={() => setBookingOpen(false)} className="text-xs text-ink-500">Close</button></div>
              <label className="block text-xs font-semibold">Doctor<select required className={inputClass} value={doctorId} onChange={event => { const value = event.target.value; setDoctorId(value); void loadSlots(value, serviceId, appointmentDate); }}><option value="">Select doctor</option>{doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.name}{doctor.specialty ? ` · ${doctor.specialty}` : ''}</option>)}</select></label>
              <label className="block text-xs font-semibold">Service<select required className={inputClass} value={serviceId} onChange={event => { const value = event.target.value; setServiceId(value); void loadSlots(doctorId, value, appointmentDate); }}><option value="">Select service</option>{services.map(service => <option key={service.id} value={service.id}>{service.name} · {service.durationMinutes} min</option>)}</select></label>
              <label className="block text-xs font-semibold">Date<input required type="date" min={new Date().toISOString().slice(0, 10)} className={inputClass} value={appointmentDate} onChange={event => { const value = event.target.value; setAppointmentDate(value); void loadSlots(doctorId, serviceId, value); }}/></label>
              <label className="block text-xs font-semibold">Available time<select required className={inputClass} value={slotId} onChange={event => setSlotId(event.target.value)}><option value="">Select an open slot</option>{slots.map(slot => <option key={slot.id} value={slot.id}>{new Intl.DateTimeFormat('en-IN',{timeZone:timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(slot.startsAt))}</option>)}</select></label>
              <label className="block text-xs font-semibold">Patient name<input required maxLength={100} className={inputClass} value={patientName} onChange={event => setPatientName(event.target.value)} /></label>
              <label className="block text-xs font-semibold">Phone number<input required maxLength={20} type="tel" className={inputClass} value={patientPhone} onChange={event => setPatientPhone(event.target.value)} /></label>
              {bookingError && <p role="alert" className="text-xs text-red-700">{bookingError}</p>}
              {bookingNotice && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">{bookingNotice}</p>}
              <button type="submit" disabled={!slotId || bookingBusy} className="w-full rounded-full bg-brand-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{bookingBusy ? 'Submitting…' : 'Send appointment request'}</button>
              <p className="text-[10px] leading-4 text-ink-500">Request staff approval ke baad hi confirm hogi. Slot approval tak reserve rahega. Emergency ke liye chat/booking ka intezar na karein.</p>
            </form>}
          </div>
          <form onSubmit={send} className="border-t border-ink-100 p-3">
            <label htmlFor="clinic-chat-message" className="sr-only">Your message</label>
            <div className="flex items-end gap-2">
              <textarea id="clinic-chat-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} rows={2} placeholder="Apna message likhein..." className="min-h-11 flex-1 resize-none rounded-xl border border-ink-200 px-3 py-2 text-sm outline-none focus:border-brand-500" />
              <button type="submit" disabled={!message.trim() || busy} aria-label="Send message" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white disabled:cursor-not-allowed disabled:opacity-50"><Send className="size-4" /></button>
            </div>
            {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
            <p className="mt-2 text-[10px] text-ink-400">Maximum 2,000 characters · 24-hour session · Sensitive medical details share na karein.</p>
          </form>
        </section>
      )}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={open ? 'Close clinic chat' : 'Open clinic chat'} className="ml-auto flex size-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700">
        {open ? <X className="size-6" /> : <MessageCircle className="size-6" />}
      </button>
    </div>
  );
}
