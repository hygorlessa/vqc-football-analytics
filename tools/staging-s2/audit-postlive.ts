/**
 * VQC S2 POST-LIVE: STRICTLY READ-ONLY, exact two synthetic documents.
 * Install only in tools/staging-s2/audit-postlive.ts, then run lint/tests.
 * Usage: npx tsx tools/staging-s2/audit-postlive.ts <docA> <docB>
 * Requires the pre-existing verified S2 isolated ADC; rejects live-write marker.
 */
import {Firestore} from '@google-cloud/firestore';
import {
  S2_PROJECT, S2_COLLECTION, verifyS2ReadOnlyEnvironment
} from '../../server/staging/s2ScopedFirestore';
import {assertLocalS2ADC} from './adc';

async function main():Promise<void> {
  const args=process.argv.slice(2);
  if (args.length!==2 && args.length!==4) throw Error('VQC_S2_POSTLIVE_BAD_ARGS');
  const [docA,docB]=args;
  const a=/^vqc_s2_([0-9a-f]{32})_a$/.exec(docA);
  const b=/^vqc_s2_([0-9a-f]{32})_b$/.exec(docB);
  if (!a || !b || a[1]!==b[1]) {
    throw Error('VQC_S2_POSTLIVE_BAD_SCOPE');
  }
  const runId = a[1];
  if (args.length === 4) {
    const [, , docIllegal, docForged] = args;
    if (docIllegal !== `vqc_s2_illegal_set_vqc_s2_${runId}_a` ||
        docForged !== `vqc_s2_forged_vqc_s2_${runId}_b`) {
      throw Error('VQC_S2_POSTLIVE_BAD_SCOPE: 4-doc audit paths must match runId');
    }
  }
  verifyS2ReadOnlyEnvironment(process.env);
  const keyFilename=assertLocalS2ADC();
  const db=new Firestore({
    projectId:S2_PROJECT,
    databaseId:'(default)',
    keyFilename,
    ignoreUndefinedProperties:true
  });
  try {
    // No collection queries or enumeration, and no write method is imported.
    const snaps = await Promise.all(args.map(id => db.collection(S2_COLLECTION).doc(id).get()));
    const docResults = snaps.map(s => ({ id: s.id, exists: s.exists }));
    const residues = snaps.filter(s => s.exists).map(s => s.id);
    console.log('VQC_S2_POSTLIVE_RESULT '+JSON.stringify({
      project:S2_PROJECT,
      database:'(default)',
      collection:S2_COLLECTION,
      runId,
      documentsChecked: docResults,
      residueCount: residues.length,
      residues
    }));
    if (residues.length > 0) {
      console.error('VQC_S2_POSTLIVE_RESIDUE_BLOCKED');
      process.exitCode=2;
    } else {
      console.log('VQC_S2_POSTLIVE_ZERO_RESIDUE_PASS');
    }
  } finally {
    await db.terminate();
  }
}
main().catch(error=>{
  const raw=(error as {code?:unknown}|undefined)?.code;
  const code=(typeof raw==='string' || typeof raw==='number')
    ? String(raw).slice(0,12)
    : 'preflight';
  console.error('VQC_S2_POSTLIVE_INCONCLUSIVE code='+code);
  process.exitCode=3;
});
