export type EnquiryPayload = {
  name: string;
  businessName: string;
  email: string;
  phone: string;
  agentSlug: string;
  budgetBand: string;
  requirements: string;
  consent: boolean;
  website: string;
};

const apiBase = (import.meta.env.VITE_MARKETPLACE_API_URL || '').replace(/\/+$/, '');

export function isMarketplaceApiConfigured(): boolean {
  return Boolean(apiBase);
}

async function post<T>(path: string, payload: unknown): Promise<T> {
  if (!apiBase) throw new Error('The marketplace API is not connected yet. Please use the direct contact option.');
  const response = await fetch(apiBase + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data === 'object' && data !== null && 'error' in data &&
      typeof data.error === 'object' && data.error !== null && 'message' in data.error &&
      typeof data.error.message === 'string' ? data.error.message : 'The request could not be completed.';
    throw new Error(message);
  }
  return data as T;
}

export type DemoSession = {
  sessionId: string;
  token: string;
  agentSlug: string;
  expiresAt: string;
  messageLimit: number;
};

export async function createDemoSession(agentSlug: string): Promise<DemoSession> {
  return post('/api/public/demo/sessions', { agentSlug });
}

export async function sendDemoIntent(session: DemoSession, intent: string): Promise<{ answer: string; remainingMessages: number; synthetic: true }> {
  return post('/api/public/demo/messages', { sessionId: session.sessionId, token: session.token, intent });
}

export async function submitAgentEnquiry(payload: EnquiryPayload): Promise<{ accepted: boolean; enquiryId: string; message: string }> {
  return post('/api/public/agent-enquiries', payload);
}


export type PublicEcommerceChatSession = {
  sessionId: string;
  token: string;
  tenantName: string;
  expiresAt: string;
};
export async function createPublicEcommerceChatSession(tenantId: string): Promise<PublicEcommerceChatSession> {
  return post('/api/public/ecommerce/chat/sessions', { tenantId });
}
export async function sendPublicEcommerceChatMessage(session: PublicEcommerceChatSession, message: string): Promise<{ answer: string; handoffRequired: boolean; remainingMessages: number }> {
  return post('/api/public/ecommerce/chat/messages', { sessionId: session.sessionId, token: session.token, message });
}

export type PublicLocalBusinessChatSession = {
  sessionId: string;
  token: string;
  tenantName: string;
  expiresAt: string;
};
export async function createPublicLocalBusinessChatSession(tenantId: string): Promise<PublicLocalBusinessChatSession> {
  return post('/api/public/local-business/chat/sessions', { tenantId });
}
export async function sendPublicLocalBusinessChatMessage(session: PublicLocalBusinessChatSession, message: string): Promise<{ answer: string; handoffRequired: boolean; remainingMessages: number }> {
  return post('/api/public/local-business/chat/messages', { sessionId: session.sessionId, token: session.token, message });
}
