import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { initAnalytics, revokeAnalyticsConsent } from '../../lib/analytics';

type Choice = 'granted' | 'denied';
const COOKIE = 'bishora_analytics_consent';

function readChoice(): Choice | null {
  const item = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(COOKIE + '='));
  const value = item?.slice(COOKIE.length + 1);
  return value === 'granted' || value === 'denied' ? value : null;
}

function saveChoice(choice: Choice) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = COOKIE + '=' + choice + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure;
}

export function AnalyticsConsent() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    setVisible(readChoice() === null);
    const reopen = () => setVisible(true);
    window.addEventListener('bishora:open-cookie-settings', reopen);
    return () => window.removeEventListener('bishora:open-cookie-settings', reopen);
  }, []);

  function choose(choice: Choice) {
    saveChoice(choice);
    setVisible(false);
    if (choice === 'granted') initAnalytics();
    else revokeAnalyticsConsent();
  }

  if (!visible) return null;
  return (
    <section aria-label="Cookie preferences" aria-live="polite" className="fixed inset-x-3 bottom-3 z-[100] mx-auto max-w-3xl rounded-2xl border border-ink-200 bg-white p-5 shadow-2xl sm:inset-x-6 sm:bottom-6">
      <h2 className="text-base font-semibold text-ink-950">आपकी गोपनीयता हमारे लिए महत्वपूर्ण है</h2>
      <p className="mt-2 text-sm leading-6 text-ink-700">
        जरूरी cookies वेबसाइट चलाने के लिए उपयोग होती हैं। Analytics cookies केवल आपकी अनुमति मिलने पर उपयोग होंगी,
        ताकि हम वेबसाइट के उपयोग और प्रदर्शन को समझ सकें। हम Analytics में संदेश, मरीज की जानकारी या संपर्क विवरण नहीं भेजते।
        आप मना कर सकते हैं; इससे वेबसाइट के जरूरी फीचर बंद नहीं होंगे।
      </p>
      <p className="mt-2 text-sm"><Link className="font-medium text-brand-700 underline" to="/privacy">Privacy Policy और Cookie जानकारी पढ़ें</Link></p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={() => choose('denied')} className="rounded-xl border border-ink-300 px-4 py-2.5 text-sm font-semibold text-ink-800 hover:bg-ink-50">केवल जरूरी cookies</button>
        <button type="button" onClick={() => choose('granted')} className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">Analytics की अनुमति दें</button>
      </div>
    </section>
  );
}
