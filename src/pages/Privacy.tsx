import { Link } from 'react-router-dom';
import { Container } from '../components/ui/Container';
import { useSeo } from '../lib/seo';

export default function Privacy() {
  useSeo({ title: 'Privacy Policy & Cookie Notice | BISHORA', description: 'How BISHORA uses essential cookies and optional analytics.', path: '/privacy' });
  return (
    <main className="py-16 sm:py-20">
      <Container>
        <article className="prose prose-slate mx-auto max-w-3xl">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">BISHORA</p>
          <h1>Privacy Policy & Cookie Notice</h1>
          <p><strong>Last updated:</strong> 28 December 2026</p>
          <h2>1. Essential website operation</h2>
          <p>We use essential technical storage and cookies where needed to operate the website, protect forms and maintain requested services. These are not optional analytics cookies.</p>
          <h2>2. Optional analytics</h2>
          <p>With your explicit permission, BISHORA may load Google Analytics 4 to understand aggregate website navigation and performance. Analytics is disabled until you select “Analytics की अनुमति दें”. If you select “केवल जरूरी cookies”, the analytics script is not loaded.</p>
          <h2>3. What analytics is designed to collect</h2>
          <p>Analytics events are limited to page views and high-level interaction categories. The website analytics code filters email addresses and phone-like strings from free-text event values. Do not submit patient information or other sensitive personal information through analytics.</p>
          <h2>4. Appointment analytics</h2>
          <p>Appointment visitor-session analytics is separately opt-in. The clinic booking API records a pseudonymous, hashed session only when the browser sends the explicit clinic analytics consent signal. It does not use that session identifier as a substitute for appointment identity or authentication.</p>
          <h2>5. Your choice and withdrawal</h2>
          <p>Your analytics choice is stored in a first-party cookie named <code>bishora_analytics_consent</code> for up to one year. You may clear this cookie in your browser settings to be asked again. Selecting the essential-only option prevents optional GA4 loading on subsequent visits. Appointment visitor consent can be withdrawn by changing the clinic consent signal to denied; the API then removes analytics rows linked to the current pseudonymous visitor session on the next slot-search request.</p>
          <h2>6. Contact and policy review</h2>
          <p>This notice describes the current technical controls and is not a substitute for a jurisdiction-specific legal review. Before production analytics is enabled, the site owner should add verified business contact details, data-controller details, applicable retention periods, processor disclosures and a reviewed rights/complaints process.</p>
          <div className="mt-8 flex flex-wrap items-center gap-4"><button type="button" onClick={() => window.dispatchEvent(new Event('bishora:open-cookie-settings'))} className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white">Cookie preferences बदलें</button><Link to="/" className="font-semibold text-brand-700 underline">Back to home</Link></div>
        </article>
      </Container>
    </main>
  );
}
