/**
 * Opaque application-session lifecycle.
 *
 * External identity verification remains an adapter responsibility. This
 * module issues random, short-lived application tokens and persists only
 * SHA-256 token hashes. Never log or return a token hash to a browser.
 */

export interface SessionRecord {
  readonly sessionId: string;
  readonly tenantId: string;
  readonly membershipId: string;
  readonly tokenHash: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
}

export interface SessionRepository {
  insert(record: SessionRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  revoke(sessionId: string, revokedAt: string): Promise<void>;
}

export interface SessionIssueInput {
  readonly tenantId: string;
  readonly membershipId: string;
  readonly ttlSeconds?: number;
}

export interface IssuedSession {
  readonly sessionId: string;
  /** Raw token is returned once and must be placed only in a secure cookie. */
  readonly token: string;
  readonly expiresAt: string;
}

export class SessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionError";
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function hashSessionToken(token: string): Promise<string> {
  if (!/^[a-f0-9]{64}$/i.test(token)) throw new SessionError("Session token format is invalid.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return bytesToHex(new Uint8Array(digest));
}

export async function issueSession(
  repository: SessionRepository,
  input: SessionIssueInput,
  now = Date.now(),
): Promise<IssuedSession> {
  if (!input.tenantId.trim() || !input.membershipId.trim()) {
    throw new SessionError("Tenant and membership are required.");
  }
  const ttlSeconds = input.ttlSeconds ?? 60 * 60 * 8;
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 60 * 60 * 24) {
    throw new SessionError("Session lifetime must be between 1 minute and 24 hours.");
  }
  const token = randomToken();
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(now + ttlSeconds * 1_000).toISOString();
  const tokenHash = await hashSessionToken(token);
  await repository.insert({
    sessionId, tenantId: input.tenantId, membershipId: input.membershipId,
    tokenHash, expiresAt, revokedAt: null,
  });
  return Object.freeze({ sessionId, token, expiresAt });
}

export async function validateSession(
  repository: SessionRepository,
  token: string | null,
  now = Date.now(),
): Promise<SessionRecord> {
  if (!token) throw new SessionError("Session is required.");
  const tokenHash = await hashSessionToken(token);
  const record = await repository.findByTokenHash(tokenHash);
  if (!record || record.revokedAt || Date.parse(record.expiresAt) <= now) {
    throw new SessionError("Session is invalid, expired or revoked.");
  }
  return record;
}

export async function revokeSession(
  repository: SessionRepository,
  sessionId: string,
  now = Date.now(),
): Promise<void> {
  if (!sessionId.trim()) throw new SessionError("Session ID is required.");
  await repository.revoke(sessionId, new Date(now).toISOString());
}

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  if (!/^[a-f0-9]{64}$/i.test(token) || !Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 0) {
    throw new SessionError("Cookie arguments are invalid.");
  }
  return `__Host-bishora_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie(): string {
  return "__Host-bishora_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

export function readSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const entry = cookieHeader.split(";").map((part) => part.trim())
    .find((part) => part.startsWith("__Host-bishora_session="));
  if (!entry) return null;
  const token = entry.slice("__Host-bishora_session=".length);
  return /^[a-f0-9]{64}$/i.test(token) ? token : null;
}
