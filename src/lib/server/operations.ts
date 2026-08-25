const RETENTION_MS = 48 * 60 * 60_000;
const LEASE_MS = 5 * 60_000;

export type OperationKind = "booking" | "checkout";

export interface OperationRecord<T = unknown> {
  operationId: string;
  kind: OperationKind;
  fingerprint: string;
  status: "pending" | "completed";
  result?: T;
}

interface OperationRow {
  operation_id: string;
  kind: OperationKind;
  fingerprint: string;
  status: "pending" | "completed";
  result: string | null;
  updated_at: number;
}

export interface OperationClaim<T = unknown> {
  operation: OperationRecord<T>;
  acquired: boolean;
  ownerToken?: string;
}

export class OperationLeaseLostError extends Error {
  constructor() {
    super("Operation lease was lost");
    this.name = "OperationLeaseLostError";
  }
}

export class OperationClaimContentionError extends Error {
  constructor() {
    super("Operation claim could not be observed");
    this.name = "OperationClaimContentionError";
  }
}

function fromRow<T>(row: OperationRow | null): OperationRecord<T> | null {
  if (!row) return null;
  return {
    operationId: row.operation_id,
    kind: row.kind,
    fingerprint: row.fingerprint,
    status: row.status,
    ...(row.result ? { result: JSON.parse(row.result) as T } : {}),
  };
}

export async function operationFingerprint(input: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function getOperation<T>(
  database: D1Database,
  kind: OperationKind,
  operationId: string
): Promise<OperationRecord<T> | null> {
  const row = await database
    .prepare("SELECT operation_id, kind, fingerprint, status, result, updated_at FROM operations WHERE operation_id = ? AND kind = ?")
    .bind(operationId, kind)
    .first<OperationRow>();
  return fromRow<T>(row);
}

export async function claimOperation<T>(
  database: D1Database,
  kind: OperationKind,
  operationId: string,
  fingerprint: string
): Promise<OperationClaim<T>> {
  const now = Date.now();
  await database
    .prepare("DELETE FROM operations WHERE status = 'completed' AND updated_at < ?")
    .bind(now - RETENTION_MS)
    .run();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const claimTime = Date.now();
    const ownerToken = crypto.randomUUID();
    const acquired = await database
      .prepare(`
        INSERT INTO operations (
          operation_id, kind, fingerprint, status, owner_token,
          lease_expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)
        ON CONFLICT(operation_id, kind) DO UPDATE SET
          owner_token = excluded.owner_token,
          lease_expires_at = excluded.lease_expires_at,
          updated_at = excluded.updated_at
        WHERE operations.status = 'pending'
          AND operations.fingerprint = excluded.fingerprint
          AND operations.lease_expires_at <= excluded.updated_at
        RETURNING operation_id, kind, fingerprint, status, result, updated_at
      `)
      .bind(operationId, kind, fingerprint, ownerToken, claimTime + LEASE_MS, claimTime, claimTime)
      .first<OperationRow>();
    if (acquired) {
      return { operation: fromRow<T>(acquired)!, acquired: true, ownerToken };
    }
    const operation = await getOperation<T>(database, kind, operationId);
    if (operation) return { operation, acquired: false };
  }
  throw new OperationClaimContentionError();
}

export async function renewOperationLease(
  database: D1Database,
  kind: OperationKind,
  operationId: string,
  fingerprint: string,
  ownerToken: string
): Promise<void> {
  const now = Date.now();
  const renewed = await database
    .prepare("UPDATE operations SET lease_expires_at = ?, updated_at = ? WHERE operation_id = ? AND kind = ? AND fingerprint = ? AND status = 'pending' AND owner_token = ? AND lease_expires_at > ?")
    .bind(now + LEASE_MS, now, operationId, kind, fingerprint, ownerToken, now)
    .run();
  if (renewed.meta.changes !== 1) throw new OperationLeaseLostError();
}

export async function completeOperation<T>(
  database: D1Database,
  kind: OperationKind,
  operationId: string,
  fingerprint: string,
  ownerToken: string,
  result: T
): Promise<void> {
  const updated = await database
    .prepare("UPDATE operations SET status = 'completed', result = ?, owner_token = NULL, lease_expires_at = 0, updated_at = ? WHERE operation_id = ? AND kind = ? AND fingerprint = ? AND status = 'pending' AND owner_token = ?")
    .bind(JSON.stringify(result), Date.now(), operationId, kind, fingerprint, ownerToken)
    .run();
  if (updated.meta.changes !== 1) throw new Error("Operation completion was not persisted");
}

export function deletePendingOperation(
  database: D1Database,
  kind: OperationKind,
  operationId: string,
  fingerprint: string,
  ownerToken: string
): Promise<D1Result> {
  return database
    .prepare("DELETE FROM operations WHERE operation_id = ? AND kind = ? AND status = 'pending' AND fingerprint = ? AND owner_token = ?")
    .bind(operationId, kind, fingerprint, ownerToken)
    .run();
}
