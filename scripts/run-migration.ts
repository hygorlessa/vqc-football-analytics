import 'dotenv/config';
import { MigrationService } from '../server/db/migrationService';
import { GCPConfig } from '../server/config/gcpConfig';
import { AuditVerificationService } from '../server/services/auditVerificationService';
import { GameRecord } from '../server/types/football';

async function main() {
  const dryRun = !process.argv.includes('--apply');
  console.log(`[VQC v6.2.2 Migration] Starting Firestore backfill & Audit Verification (dryRun=${dryRun})...`);
  const report = await MigrationService.runFirestoreMigration({ dryRun });
  console.log('[VQC v6.2.2 Migration] Backfill Report:', JSON.stringify(report, null, 2));

  if (!dryRun) {
    const db = GCPConfig.getFirestore();
    const gamesSnap = await db.collection('games').get();
    for (const doc of gamesSnap.docs) {
      const g = doc.data() as GameRecord;
      if (!g.ownerId) continue;
      const verified = await AuditVerificationService.runGameAuditJobStep(g.ownerId, g.gameId, {
        mode: 'VERIFY_ONLY'
      });
      console.log(
        `[VQC v6.2.1 Audit Reconciled] Game ${g.gameId} (${g.opponent}): ` +
          `clips=${verified.summary.mappedClips}/${verified.summary.totalClips}, ` +
          `snaps=${verified.summary.totalSnaps}, audited=${verified.summary.auditedSnaps}, ` +
          `validated=${verified.summary.validatedSnaps}, limited=${verified.summary.limitedSnaps}, ` +
          `contested=${verified.summary.contestedSnaps}, pending=${verified.summary.pendingQCSnaps}, ` +
          `failed=${verified.summary.failedSnaps}, fullyVerified=${verified.summary.fullyVerified}`
      );
    }
  }
}

main().catch((err) => {
  console.error('[VQC v6.2.1 Migration] Failed:', err);
  process.exit(1);
});
