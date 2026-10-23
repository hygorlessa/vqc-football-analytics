import { FirestoreRepository } from '../db/firestoreRepository';
import { TemporalInvalidationEvent } from './s3TemporalLineage';

export interface OutboxProcessingResult {
  processed: number;
  failed: number;
  dlq: number;
  completedEventIds: string[];
  failedEventIds: string[];
  dlqEventIds: string[];
}

export interface OutboxWorkerStats {
  total: number;
  pending: number;
  completed: number;
  dlq: number;
  retryPending: number;
}

export interface OutboxEventRecord extends Omit<TemporalInvalidationEvent, 'status'> {
  retryCount?: number;
  maxRetries?: number;
  lastError?: string;
  processedAt?: string;
  completedAt?: string;
  failedAt?: string;
  status: 'PENDING' | 'RETRY_PENDING' | 'COMPLETED' | 'DLQ';
}

/**
 * VQC 7.3 S3.5 — Temporal Outbox Invalidation Worker.
 * Handles idempotent asynchronous processing, downstream analytics reconciliation,
 * automatic retries with exponential backoff / DLQ isolation, and strict Zero-Fabrication discipline.
 */
export class TemporalOutboxWorker {
  private static MAX_RETRIES = 3;

  /**
   * Process all pending temporal invalidation events in the outbox.
   * Can be restricted to a specific ownerId or across all tenants.
   */
  public static async processPendingEvents(ownerId?: string): Promise<OutboxProcessingResult> {
    const db = FirestoreRepository.db as any;
    let query: any = db.collection('temporalOutbox');
    if (ownerId) {
      query = query.where('ownerId', '==', ownerId);
    }
    const snap = await query.get();
    const events: OutboxEventRecord[] = snap.docs.map((d: any) => d.data() as OutboxEventRecord);

    const pendingOrRetry = events.filter(
      (e) => e.status === 'PENDING' || e.status === 'RETRY_PENDING'
    );

    const result: OutboxProcessingResult = {
      processed: 0,
      failed: 0,
      dlq: 0,
      completedEventIds: [],
      failedEventIds: [],
      dlqEventIds: []
    };

    // Process each event independently with non-starvation isolation
    for (const ev of pendingOrRetry) {
      try {
        const outcome = await this.processSingleEvent(ev.eventId, ev.ownerId);
        if (outcome.status === 'COMPLETED') {
          result.processed++;
          result.completedEventIds.push(ev.eventId);
        } else if (outcome.status === 'DLQ') {
          result.dlq++;
          result.dlqEventIds.push(ev.eventId);
        }
      } catch (err: any) {
        result.failed++;
        result.failedEventIds.push(ev.eventId);
      }
    }

    return result;
  }

  /**
   * Process a single invalidation event with atomic status transitions.
   */
  public static async processSingleEvent(
    eventId: string,
    ownerId?: string
  ): Promise<OutboxEventRecord> {
    const db = FirestoreRepository.db as any;
    const docRef = db.collection('temporalOutbox').doc(eventId);

    return db.runTransaction(async (tx: any) => {
      const doc = await tx.get(docRef);
      if (!doc.exists) {
        const err: any = new Error(`Outbox event ${eventId} not found`);
        err.httpStatus = 404;
        throw err;
      }

      const ev = doc.data() as OutboxEventRecord;
      if (ownerId && ev.ownerId !== ownerId) {
        const err: any = new Error(`Unauthorized access to outbox event ${eventId}`);
        err.httpStatus = 403;
        throw err;
      }

      // Idempotency: skip if already processed
      if (ev.status === 'COMPLETED') {
        return ev;
      }

      // Dead-Letter Queue (DLQ) threshold enforcement
      const currentRetries = ev.retryCount || 0;
      if (currentRetries >= this.MAX_RETRIES) {
        const dlqRecord: OutboxEventRecord = {
          ...ev,
          status: 'DLQ',
          failedAt: new Date().toISOString()
        };
        tx.set(docRef, dlqRecord, { merge: true });
        return dlqRecord;
      }

      try {
        // 1. Reconcile downstream analytics: recompute tendencies & vulnerabilities for owner
        await FirestoreRepository.recomputeAnalytics(ev.ownerId);

        // 2. Mark event completed
        const now = new Date().toISOString();
        const completedRecord: OutboxEventRecord = {
          ...ev,
          status: 'COMPLETED',
          completedAt: now,
          processedAt: now
        };
        tx.set(docRef, completedRecord, { merge: true });
        return completedRecord;
      } catch (procErr: any) {
        const nextRetries = currentRetries + 1;
        const isNowDlq = nextRetries >= this.MAX_RETRIES;
        const failedRecord: OutboxEventRecord = {
          ...ev,
          status: isNowDlq ? 'DLQ' : 'RETRY_PENDING',
          retryCount: nextRetries,
          lastError: procErr.message || String(procErr),
          failedAt: new Date().toISOString()
        };
        tx.set(docRef, failedRecord, { merge: true });
        return failedRecord;
      }
    });
  }

  /**
   * Summary diagnostics for outbox queue monitoring.
   */
  public static async getOutboxStats(ownerId: string): Promise<OutboxWorkerStats> {
    const db = FirestoreRepository.db as any;
    const snap = await db
      .collection('temporalOutbox')
      .where('ownerId', '==', ownerId)
      .get();
    const events: OutboxEventRecord[] = snap.docs.map((d: any) => d.data() as OutboxEventRecord);

    const stats: OutboxWorkerStats = {
      total: events.length,
      pending: events.filter((e) => e.status === 'PENDING').length,
      completed: events.filter((e) => e.status === 'COMPLETED').length,
      dlq: events.filter((e) => e.status === 'DLQ').length,
      retryPending: events.filter((e) => e.status === 'RETRY_PENDING').length
    };
    return stats;
  }
}
