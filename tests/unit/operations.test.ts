import { describe, expect, it } from "vitest";
import type { CreateBookingRequest } from "../../src/lib/contracts/booking";
import {
  claimOperation,
  completeOperation,
  deletePendingOperation,
  getOperation,
  OperationClaimContentionError,
  OperationLeaseLostError,
  operationFingerprint,
  renewOperationLease,
  saveOperationState,
} from "../../src/lib/server/operations";

interface TestRow {
  operation_id: string;
  kind: "booking" | "checkout";
  fingerprint: string;
  status: "pending" | "completed";
  result: string | null;
  updated_at: number;
}

class FakeStatement {
  private args: unknown[] = [];

  constructor(private readonly database: FakeDatabase, readonly sql: string) {}

  bind(...args: unknown[]) {
    this.args = args;
    return this;
  }

  async first<T>() {
    if (this.sql.includes("INSERT INTO operations")) return this.database.claimedRow as T | null;
    return this.database.selectedRow as T | null;
  }

  async run() {
    this.database.runs.push({ sql: this.sql, args: this.args });
    return { meta: { changes: this.sql.startsWith("UPDATE") ? this.database.updateChanges : 1 } };
  }
}

class FakeDatabase {
  claimedRow: TestRow | null = null;
  selectedRow: TestRow | null = null;
  updateChanges = 1;
  runs: Array<{ sql: string; args: unknown[] }> = [];

  prepare(sql: string) {
    return new FakeStatement(this, sql);
  }
}

const request: CreateBookingRequest = {
  operationId: "11111111-1111-4111-8111-111111111111",
  serviceKey: "herbal-throw:60",
  startAt: "2026-08-27T20:00:00Z",
  paymentMethod: "AT_VISIT",
  customer: {
    givenName: "Test",
    familyName: "Customer",
    email: "customer@example.net",
    phone: "3525550123",
  },
};

const pendingRow: TestRow = {
  operation_id: request.operationId,
  kind: "booking",
  fingerprint: "same-request",
  status: "pending",
  result: null,
  updated_at: Date.now(),
};

describe("operation fingerprints", () => {
  it("matches identical requests", async () => {
    expect(await operationFingerprint(request)).toBe(await operationFingerprint({ ...request }));
  });

  it("changes when a mutation input changes", async () => {
    expect(await operationFingerprint(request)).not.toBe(
      await operationFingerprint({ ...request, startAt: "2026-08-27T21:00:00Z" })
    );
  });
});

describe("operation ownership", () => {
  it("grants a lease only when the atomic claim returns a row", async () => {
    const database = new FakeDatabase();
    database.claimedRow = pendingRow;

    const claim = await claimOperation(
      database as unknown as D1Database,
      "booking",
      request.operationId,
      pendingRow.fingerprint
    );

    expect(claim.acquired).toBe(true);
    expect(claim.ownerToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(claim.operation.status).toBe("pending");
  });

  it("does not grant ownership of an active matching operation", async () => {
    const database = new FakeDatabase();
    database.selectedRow = pendingRow;

    const claim = await claimOperation(
      database as unknown as D1Database,
      "booking",
      request.operationId,
      pendingRow.fingerprint
    );

    expect(claim).toMatchObject({ acquired: false, operation: { status: "pending" } });
    expect(claim.ownerToken).toBeUndefined();
  });

  it("reports repeated claim and cleanup races as retryable contention", async () => {
    const database = new FakeDatabase();

    await expect(
      claimOperation(
        database as unknown as D1Database,
        "booking",
        request.operationId,
        pendingRow.fingerprint
      )
    ).rejects.toBeInstanceOf(OperationClaimContentionError);
  });

  it("fences completion and deletion with the current owner", async () => {
    const database = new FakeDatabase();
    const ownerToken = crypto.randomUUID();

    await completeOperation(
      database as unknown as D1Database,
      "booking",
      request.operationId,
      pendingRow.fingerprint,
      ownerToken,
      { bookingId: "booking-id" }
    );
    await deletePendingOperation(
      database as unknown as D1Database,
      "booking",
      request.operationId,
      pendingRow.fingerprint,
      ownerToken
    );

    expect(database.runs[0]?.sql).toContain("status = 'pending' AND owner_token = ?");
    expect(database.runs[0]?.args.at(-1)).toBe(ownerToken);
    expect(database.runs[1]?.sql).toContain("owner_token = ?");
    expect(database.runs[1]?.args.at(-1)).toBe(ownerToken);
  });

  it("rejects completion after ownership is lost", async () => {
    const database = new FakeDatabase();
    database.updateChanges = 0;

    await expect(
      completeOperation(
        database as unknown as D1Database,
        "booking",
        request.operationId,
        pendingRow.fingerprint,
        crypto.randomUUID(),
        { bookingId: "booking-id" }
      )
    ).rejects.toThrow("Operation completion was not persisted");
  });

  it("rejects lease renewal after ownership is lost", async () => {
    const database = new FakeDatabase();
    database.updateChanges = 0;

    await expect(
      renewOperationLease(
        database as unknown as D1Database,
        "booking",
        request.operationId,
        pendingRow.fingerprint,
        crypto.randomUUID()
      )
    ).rejects.toBeInstanceOf(OperationLeaseLostError);
  });

  it("persists private saga state behind the active lease", async () => {
    const database = new FakeDatabase();
    const ownerToken = crypto.randomUUID();

    await saveOperationState(
      database as unknown as D1Database,
      "booking",
      request.operationId,
      pendingRow.fingerprint,
      ownerToken,
      { paymentId: "payment-id", bookingId: "booking-id" }
    );

    expect(database.runs[0]?.sql).toContain("private_state = ?");
    expect(database.runs[0]?.sql).toContain("owner_token = ?");
    expect(database.runs[0]?.args[0]).toBe('{"paymentId":"payment-id","bookingId":"booking-id"}');
  });

  it("does not delete expired records while reading status", async () => {
    const database = new FakeDatabase();
    database.selectedRow = { ...pendingRow, updated_at: 0 };

    expect(
      await getOperation(database as unknown as D1Database, "booking", request.operationId)
    ).toMatchObject({ status: "pending" });
    expect(database.runs).toHaveLength(0);
  });
});
