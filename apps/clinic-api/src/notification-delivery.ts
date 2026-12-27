export type ClinicNotificationChannel = "sms" | "whatsapp" | "email";
export interface ClinicNotification {
  readonly id: string;
  readonly tenantId: string;
  readonly channel: ClinicNotificationChannel;
  readonly eventType: "booking_confirmation" | "cancellation" | "reschedule" | "reminder";
  readonly recipient: string;
  readonly payload: Readonly<Record<string, string>>;
}
export interface ClinicNotificationAdapter {
  readonly channel: ClinicNotificationChannel;
  send(message: ClinicNotification, idempotencyKey: string): Promise<{ readonly providerMessageId: string }>;
}
export type NotificationDispatchResult =
  | { readonly status: "sent"; readonly providerMessageId: string }
  | { readonly status: "disabled" }
  | { readonly status: "failed"; readonly code: "ADAPTER_MISSING" | "SEND_FAILED" };

/**
 * Provider-neutral delivery boundary. No adapter is enabled by default.
 * Production callers must enforce consent, tenant isolation, retry limits and
 * idempotent outbox claims before invoking this function.
 */
export async function dispatchClinicNotification(
  message: ClinicNotification,
  adapters: readonly ClinicNotificationAdapter[],
  enabledChannels: ReadonlySet<ClinicNotificationChannel>,
): Promise<NotificationDispatchResult> {
  if (!enabledChannels.has(message.channel)) return { status: "disabled" };
  const adapter = adapters.find((candidate) => candidate.channel === message.channel);
  if (!adapter) return { status: "failed", code: "ADAPTER_MISSING" };
  try {
    const result = await adapter.send(message, message.id);
    return { status: "sent", providerMessageId: result.providerMessageId };
  } catch {
    return { status: "failed", code: "SEND_FAILED" };
  }
}
