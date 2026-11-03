/**
 * Real Firestore Emulator test: no network, service credentials or paid model.
 * Only enabled in an isolated CI process alongside demo-vqc-offline-runner.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const RUN=process.env.VQC_RUN_P7G106_EMULATOR_E2E==='1' &&
  process.env.VQC_RUN_P7G1025_BUDGET_EMULATOR==='1';
test('P7-G10.25: multi-writer reserved cents, nonce replay and charge freeze',
  {skip:!RUN,timeout:120000},async()=>{
    assert.equal(process.env.CI,'true');
    assert.equal(process.env.GCP_PROJECT_ID,'demo-vqc-offline-runner');
    assert.equal(process.env.GOOGLE_CLOUD_PROJECT,'demo-vqc-offline-runner');
    assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(127\.0\.0\.1|localhost):\d{4,5}$/);
    assert.ok(!process.env.GOOGLE_APPLICATION_CREDENTIALS);
    assert.ok(!process.env.GCP_SERVICE_ACCOUNT_KEY);
    const [{Firestore},{reserveVertexBudgetAtomicP7G1025,
      freezeUnresolvedVertexChargeP7G1025,pinnedVertexPolicyDigestP7G1025},
      {conservativeVertexLiabilityCentsP7G1014},
      {quarantineStaleVertexReservationP7G1027,
        VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027},
      {discoverStaleVertexReservationsP7G1028},
      {auditVertexLedgerPagesP7G1030},
      {auditVertexReservationsReadOnlyP7G1034}]=await Promise.all([
        import('@google-cloud/firestore'),
        import('../server/ai/vertexAtomicReservationP7G1025'),
        import('../server/ai/vertexMoneyPreflightP7G1014'),
        import('../server/ai/vertexCrashRecoveryP7G1027'),
        import('../server/ai/vertexOrphanDiscoveryP7G1028'),
        import('../server/ai/vertexLedgerAuditP7G1030'),
        import('../server/ai/vertexLedgerSnapshotAuditP7G1034')
      ]);
    const db=new Firestore({projectId:'demo-vqc-offline-runner'});
    try{
      const period=new Date().toISOString().slice(0,7);
      const policy={
        contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01' as const,
        operatorApproved:true as const,
        environment:'staging' as const,
        projectId:'analise-de-videos-vqc-staging' as const,
        modelName:'gemini-3.1-pro-preview' as const,
        pricingReferenceId:'SYNTHETIC-TEST-NOT-A-RATE-SHEET',
        maxInputCentsPerMillion:1000,maxOutputCentsPerMillion:1000,
        maxChargedInputTokens:1000,maxChargedOutputTokens:1000,
        safetyBufferBps:500
      };
      const cost=conservativeVertexLiabilityCentsP7G1014(policy);
      const policyHash=pinnedVertexPolicyDigestP7G1025(policy);
      const ledger=db.collection('vertexBudgetLedgers')
        .doc('analise-de-videos-vqc-staging_'+period);
      await db.collection('vertexBudgetPolicies')
        .doc('staging-gemini-3.1-pro-preview').create(policy);
      await ledger.create({
        contract:policy.contract,projectId:policy.projectId,period,
        operatorBudgetCapCents:cost,settledCents:0,reservedCents:0,
        unresolvedChargeCount:0,usedRequestSha256:[]
      });
      const reserve=(requestId:string,sha=policyHash)=>reserveVertexBudgetAtomicP7G1025({
        db,request:{
          contract:policy.contract,projectId:policy.projectId,period,
          ownerId:'P7G1025-SYNTHETIC-OWNER',evidenceVersion:1,
          modelName:policy.modelName,agent:'FILM_TAGGER' as const,
          knownInputCeilingTokens:1000,knownOutputCeilingTokens:1000,
          requestId
        },
        expectedPolicySha256:sha,maxMonthlyCapCents:cost
      });
      await assert.rejects(reserve('SYNTHETIC-CALL-WRONG-PIN',
        '0'.repeat(64)),/POLICY_PIN_MISMATCH/);
      assert.equal((await ledger.get()).data()?.reservedCents,0);
      const competing=await Promise.allSettled([
        reserve('SYNTHETIC-CONCURRENT-CALL-ONE'),
        reserve('SYNTHETIC-CONCURRENT-CALL-TWO')
      ]);
      const accepted=competing.filter(x=>x.status==='fulfilled');
      const denied=competing.filter(x=>x.status==='rejected');
      assert.equal(accepted.length,1);
      assert.equal(denied.length,1);
      assert.equal((await ledger.get()).data()?.reservedCents,cost);
      const receipt=accepted[0].status==='fulfilled'?accepted[0].value:
        (()=>{throw Error('no receipt')})();
      assert.equal((await db.collection('vertexBudgetReservations').get()).size,1);
      // Simulate a worker disappearing immediately AFTER reservation:
      // no paid provider was called and no freeze has been executed.
      // A second worker must not release or duplicate the held amount.
      await assert.rejects(quarantineStaleVertexReservationP7G1027({
        db,requestSha256:'NOT-A-SHA'
      }),/ORPHAN_INVALID_RECEIPT_SHA/);
      const receiptTime=Date.parse(receipt.reservedAt);
      const beforeStale=await quarantineStaleVertexReservationP7G1027({
        db,requestSha256:receipt.requestSha256,
        atUtc:new Date(receiptTime+VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027-1000)
      });
      assert.equal(beforeStale.status,'NOT_YET_STALE');
      // P7-G10.28: a read-only scan must never quarantine a fresh hold.
      const scanBefore=await discoverStaleVertexReservationsP7G1028({
        db,period,atUtc:new Date(receiptTime+
          VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027-1000),maxScan:1
      });
      assert.equal(scanBefore.scannedCount,1);
      assert.equal(scanBefore.staleCandidates.length,0);
      assert.equal(scanBefore.unsettledSeen,1);
      assert.equal(scanBefore.pageUnreconciledCents,cost);
      assert.equal((await ledger.get()).data()?.unresolvedChargeCount,0);
      const staleClock=new Date(receiptTime+
        VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027+1000);
      const scanStale=await discoverStaleVertexReservationsP7G1028({
        db,period,maxScan:1,atUtc:staleClock
      });
      assert.equal(scanStale.hasMore,false);
      assert.equal(scanStale.staleCandidates.length,1);
      assert.equal(scanStale.staleCandidates[0].requestSha256,
        receipt.requestSha256);
      assert.equal(scanStale.fromCursor,null);
      const reviewed=auditVertexLedgerPagesP7G1030({
        ledger:(await ledger.get()).data(),pages:[scanStale]
      });
      assert.equal(reviewed.state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
      assert.equal(reviewed.canSettle,false);
      assert.equal((await ledger.get()).data()?.reservedCents,cost);
      const recovery=await Promise.all([
        quarantineStaleVertexReservationP7G1027({
          db,requestSha256:receipt.requestSha256,atUtc:staleClock
        }),
        quarantineStaleVertexReservationP7G1027({
          db,requestSha256:receipt.requestSha256,atUtc:staleClock
        })
      ]);
      assert.deepEqual(recovery.map(x=>x.status).sort(),
        ['ALREADY_QUARANTINED','QUARANTINED']);
      assert.equal((await ledger.get()).data()?.unresolvedChargeCount,1);
      assert.equal((await ledger.get()).data()?.reservedCents,cost,
        'recovering a crashed worker must never auto-refund the held charge');
      const recoveredReceipt=await db.collection('vertexBudgetReservations')
        .doc(receipt.requestSha256).get();
      assert.equal(recoveredReceipt.data()?.chargeUnknown,true);
      const afterScan=await discoverStaleVertexReservationsP7G1028({
        db,period,maxScan:1,atUtc:staleClock
      });
      assert.equal(afterScan.staleCandidates.length,0);
      assert.equal(afterScan.quarantinedSeen,1);
      assert.equal(auditVertexLedgerPagesP7G1030({
        ledger:(await ledger.get()).data(),pages:[afterScan]
      }).state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
      assert.equal((await ledger.get()).data()?.reservedCents,cost);
      // A late original worker's freeze is also idempotent.
      await assert.rejects(reserve(receipt.requestId),/VQC_VERTEX_/);
      await freezeUnresolvedVertexChargeP7G1025({db,reservation:receipt});
      await freezeUnresolvedVertexChargeP7G1025({db,reservation:receipt});
      assert.equal((await ledger.get()).data()?.unresolvedChargeCount,1,
        'duplicated freeze must not increment the counter twice');
      await assert.rejects(reserve('SYNTHETIC-BLOCKED-AFTER-UNKNOWN'),
        /UNKNOWN_CHARGE/);
      assert.equal((await ledger.get()).data()?.reservedCents,cost,
        'unknown provider outcome must never refund a reservation');
      // P7-G10.30: actual Firestore document cursor pagination must
      // traverse OTHER periods without claiming that one page is complete.
      // These extra receipts are synthetic inventory distractors only.
      const oldPeriod='2026-09';
      for(const id of ['0'.repeat(64),'f'.repeat(64)]){
        await db.collection('vertexBudgetReservations').doc(id).create({
          ...receipt,requestSha256:id,
          requestId:'SYNTHETIC-OLD-PERIOD-'+id.slice(0,14),
          period:oldPeriod,reservedAt:'2026-09-10T12:00:00.000Z',
          chargeUnknown:true
        });
      }
      const allPages:Awaited<ReturnType<
        typeof discoverStaleVertexReservationsP7G1028>>[]=[];
      let cursor:string|undefined;
      for(let i=0;i<5;i++){
        const page=await discoverStaleVertexReservationsP7G1028({
          db,period,maxScan:1,atUtc:staleClock,
          afterRequestSha256:cursor
        });
        allPages.push(page);
        if(!page.hasMore)break;
        assert.ok(page.nextCursor);
        cursor=page.nextCursor!;
      }
      assert.equal(allPages.length,3);
      assert.equal(allPages[0].hasMore,true);
      assert.equal(allPages[allPages.length-1].hasMore,false);
      assert.equal(allPages.reduce((sum,p)=>sum+p.unsettledSeen,0),1);
      assert.equal(auditVertexLedgerPagesP7G1030({
        ledger:(await ledger.get()).data(),pages:allPages
      }).state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
      assert.equal(auditVertexLedgerPagesP7G1030({
        ledger:(await ledger.get()).data(),pages:allPages.slice(0,1)
      }).state,'SCAN_INCOMPLETE');
      assert.equal((await ledger.get()).data()?.reservedCents,cost);
      // P7-G10.34 reads the CURRENT emulator ledger at the beginning
      // AND end and scans exactly the persisted reservations.
      const readOnly=await auditVertexReservationsReadOnlyP7G1034({
        db,period,maxDocsPerPage:1,maxPages:5,atUtc:staleClock
      });
      assert.equal(readOnly.state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
      assert.equal(readOnly.pagesRead,3);
      assert.equal(readOnly.matchingReceipts,1);
      assert.equal(readOnly.quarantinedReceipts,1);
      assert.equal(readOnly.summedReservedCents,cost);
      assert.equal(readOnly.canSettle,false);
      assert.equal(readOnly.verifiedActualCloudBilling,false);
      const truncated=await auditVertexReservationsReadOnlyP7G1034({
        db,period,maxDocsPerPage:1,maxPages:1,atUtc:staleClock
      });
      assert.equal(truncated.state,'INCOMPLETE_SCAN');
      assert.equal(truncated.scannedAllReceipts,false);
      await ledger.update({unresolvedChargeCount:0});
      try{
        const wrong=await auditVertexReservationsReadOnlyP7G1034({
          db,period,atUtc:staleClock
        });
        assert.equal(wrong.state,'COMPLETE_LEDGER_MISMATCH');
      }finally{
        await ledger.update({unresolvedChargeCount:1});
      }
      assert.equal((await ledger.get()).data()?.reservedCents,cost);
      assert.equal((await ledger.get()).data()?.unresolvedChargeCount,1);

    }finally{
      await db.terminate();
    }
  });
