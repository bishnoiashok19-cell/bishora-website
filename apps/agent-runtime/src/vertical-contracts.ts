/**
 * BISHORA Agent Runtime — vertical service contracts.
 *
 * The runtime calls these interfaces; concrete implementations belong in
 * separately authenticated, tenant-scoped backend services.
 */

export type AppointmentStatus =
  | "requested"
  | "confirmed"
  | "cancelled"
  | "completed"
  | "no_show";

export interface TenantBoundQuery {
  readonly tenantId: string;
  readonly actorId: string;
  readonly correlationId: string;
}

export interface AppointmentSummary {
  readonly id: string;
  readonly doctorId: string;
  readonly serviceId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: AppointmentStatus;
}

export interface CreateAppointmentCommand extends TenantBoundQuery {
  readonly doctorId: string;
  readonly serviceId: string;
  readonly startsAt: string;
  readonly patientReference: string;
  readonly idempotencyKey: string;
}

export interface AppointmentRepository {
  list(
    scope: TenantBoundQuery & {
      readonly doctorId?: string;
      readonly from: string;
      readonly to: string;
    },
  ): Promise<readonly AppointmentSummary[]>;

  create(command: CreateAppointmentCommand): Promise<{
    readonly appointment: AppointmentSummary;
    readonly created: boolean;
  }>;

  transition(command: TenantBoundQuery & {
    readonly appointmentId: string;
    readonly nextStatus: AppointmentStatus;
    readonly expectedCurrentStatus: AppointmentStatus;
    readonly idempotencyKey: string;
  }): Promise<AppointmentSummary>;
}

export class VerticalServiceError extends Error {
  constructor(
    message: string,
    readonly code:
      | "NOT_FOUND"
      | "CONFLICT"
      | "INVALID_TRANSITION"
      | "VALIDATION_FAILED"
      | "FORBIDDEN",
  ) {
    super(message);
    this.name = "VerticalServiceError";
  }
}

const ALLOWED_TRANSITIONS: Readonly<Record<AppointmentStatus, readonly AppointmentStatus[]>> = {
  requested: ["confirmed", "cancelled"],
  confirmed: ["cancelled", "completed", "no_show"],
  cancelled: [],
  completed: [],
  no_show: [],
};

/** Validate a state change before asking the repository to persist it. */
export function assertAppointmentTransition(
  current: AppointmentStatus,
  next: AppointmentStatus,
): void {
  if (!ALLOWED_TRANSITIONS[current].includes(next)) {
    throw new VerticalServiceError(
      `Appointment cannot move from ${current} to ${next}.`,
      "INVALID_TRANSITION",
    );
  }
}

/**
 * Validate ISO timestamps and require a positive interval. Availability and
 * collision checks must still run transactionally in the repository/database.
 */
export function assertAppointmentInterval(startsAt: string, endsAt: string): void {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new VerticalServiceError("Appointment interval is invalid.", "VALIDATION_FAILED");
  }
}
