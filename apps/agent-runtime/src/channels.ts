/**
 * BISHORA communication channel contracts.
 *
 * Provider-neutral interfaces only: this file performs no network requests,
 * persists no data and contains no credentials. Host services must enforce
 * tenant identity, channel consent, authentication, rate limits and retention.
 */

export type CommunicationChannel = "web_widget" | "whatsapp" | "email";
export type ConversationStatus = "open" | "waiting_for_human" | "assigned" | "resolved" | "closed";
export type MessageDirection = "inbound" | "outbound";
export type MessageDeliveryStatus =
  | "received"
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "undeliverable";

export type HandoffReason =
  | "user_requested"
  | "agent_uncertain"
  | "workflow_exception"
  | "safety_boundary"
  | "operator_escalation";

export interface ChannelIdentity {
  /** Stable identifier assigned by the trusted host, never accepted as tenant proof from a client. */
  readonly tenantId: string;
  readonly conversationId: string;
  readonly channel: CommunicationChannel;
  readonly externalContactId?: string;
}

export interface ChannelConversation {
  readonly id: string;
  readonly tenantId: string;
  readonly channel: CommunicationChannel;
  readonly status: ConversationStatus;
  readonly assignedStaffId?: string;
  readonly subject?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastMessageAt?: string;
}

export interface ChannelMessage {
  readonly id: string;
  readonly tenantId: string;
  readonly conversationId: string;
  readonly channel: CommunicationChannel;
  readonly direction: MessageDirection;
  readonly status: MessageDeliveryStatus;
  readonly body: string;
  readonly createdAt: string;
  readonly providerMessageId?: string;
  readonly idempotencyKey: string;
  readonly failureCode?: string;
  readonly failureMessage?: string;
}

export interface ChannelConsent {
  readonly tenantId: string;
  readonly contactId: string;
  readonly channel: CommunicationChannel;
  readonly transactionalAllowed: boolean;
  readonly marketingAllowed: boolean;
  readonly capturedAt?: string;
  readonly source?: "web_form" | "provider_opt_in" | "staff_record";
  readonly revokedAt?: string;
}

export interface HandoffRequest {
  readonly tenantId: string;
  readonly conversationId: string;
  readonly reason: HandoffReason;
  readonly summary: string;
  readonly requestedAt: string;
}

export interface HandoffAssignment {
  readonly handoffId: string;
  readonly tenantId: string;
  readonly staffId: string;
  readonly assignedAt: string;
  readonly acceptedAt?: string;
  readonly resolvedAt?: string;
}

export interface MessageTemplate {
  readonly id: string;
  readonly tenantId: string;
  readonly channel: CommunicationChannel;
  readonly name: string;
  readonly locale: string;
  readonly purpose: "transactional" | "marketing" | "support";
  readonly body: string;
  readonly providerTemplateId?: string;
  readonly approved: boolean;
  readonly active: boolean;
  readonly updatedAt: string;
}

export interface OutboundMessageRequest {
  readonly identity: ChannelIdentity;
  readonly recipient: string;
  readonly body: string;
  readonly idempotencyKey: string;
  readonly purpose: "transactional" | "marketing" | "support";
  readonly templateId?: string;
}

export interface ChannelSendResult {
  readonly accepted: boolean;
  readonly providerMessageId?: string;
  readonly status: "queued" | "sent" | "failed";
  readonly retryable: boolean;
  readonly errorCode?: string;
}

export interface ChannelProviderAdapter {
  readonly channel: CommunicationChannel;
  send(request: OutboundMessageRequest, signal?: AbortSignal): Promise<ChannelSendResult>;
}

/**
 * Host-side policy helper. It intentionally fails closed if consent is absent,
 * revoked, or does not cover the requested message purpose.
 */
export function isChannelSendPermitted(
  consent: ChannelConsent | null | undefined,
  purpose: OutboundMessageRequest["purpose"],
): boolean {
  if (!consent || consent.revokedAt) return false;
  if (purpose === "marketing") return consent.marketingAllowed;
  return consent.transactionalAllowed;
}

/** Never trust an external provider's webhook until signature verification succeeds. */
export interface VerifiedChannelWebhook<TPayload = unknown> {
  readonly channel: CommunicationChannel;
  readonly providerEventId: string;
  readonly receivedAt: string;
  readonly payload: TPayload;
  readonly signatureVerified: true;
}
