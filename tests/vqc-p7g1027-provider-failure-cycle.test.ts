import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {executeReservedVertexAttemptP7G1027} from '../server/services/vertexReservedExecutorP7G1027';

describe('P7-G10.27 offline provider crash/failure envelope',()=>{
  it('reserves exactly once BEFORE invoking and quarantines success',async()=>{
    const operations:string[]=[];
    const result=await executeReservedVertexAttemptP7G1027({
      reserve:async()=>{operations.push('reserve');return 'RECEIPT-1';},
      invoke:async()=>{operations.push('invoke');return {value:'SYNTHETIC_OK'};},
      quarantine:async receipt=>{
        assert.equal(receipt,'RECEIPT-1');operations.push('quarantine');
      }
    });
    assert.equal(result.value,'SYNTHETIC_OK');
    assert.deepEqual(operations,['reserve','invoke','quarantine']);
  });
  it('refuses the provider and quarantine when the reservation fails',async()=>{
    let providerCalls=0,quarantines=0;
    await assert.rejects(executeReservedVertexAttemptP7G1027({
      reserve:async():Promise<string>=>{throw Error('RESERVATION_DENIED');},
      invoke:async()=>{providerCalls++;return 'UNREACHABLE';},
      quarantine:async()=>{quarantines++;}
    }),/RESERVATION_DENIED/);
    assert.equal(providerCalls,0);
    assert.equal(quarantines,0);
  });
  it('quarantines a provider timeout/failure before surfacing its error',async()=>{
    const phases:string[]=[];
    await assert.rejects(executeReservedVertexAttemptP7G1027({
      reserve:async()=>{phases.push('reserve');return {hash:'SYNTHETIC'};},
      invoke:async():Promise<string>=>{
        phases.push('invoke');throw Error('SYNTHETIC_PROVIDER_TIMEOUT');
      },
      quarantine:async()=>{phases.push('quarantine');}
    }),/SYNTHETIC_PROVIDER_TIMEOUT/);
    assert.deepEqual(phases,['reserve','invoke','quarantine']);
  });
  it('fails closed if the provider replied but quarantine storage fails',async()=>{
    let providerCalls=0;
    await assert.rejects(executeReservedVertexAttemptP7G1027({
      reserve:async()=>({hash:'RECEIPT'}),
      invoke:async()=>{providerCalls++;return {text:'SYNTHETIC_REPLY'};},
      quarantine:async()=>{throw Error('FIRESTORE_WRITE_UNAVAILABLE');}
    }),/VQC_VERTEX_PENDING_CHARGE_FREEZE_UNCONFIRMED/);
    assert.equal(providerCalls,1);
  });
  it('keeps quarantine failure as the visible error after provider failure',async()=>{
    await assert.rejects(executeReservedVertexAttemptP7G1027({
      reserve:async()=>1,
      invoke:async():Promise<void>=>{throw Error('PROVIDER_REJECTED');},
      quarantine:async()=>{throw Error('FAILED_TO_QUARANTINE');}
    }),/VQC_VERTEX_PENDING_CHARGE_FREEZE_UNCONFIRMED/);
  });
  it('does not retry failed provider, reservation or freeze implicitly',async()=>{
    const count={reserve:0,invoke:0,quarantine:0};
    await assert.rejects(executeReservedVertexAttemptP7G1027({
      reserve:async()=>{count.reserve++;return 'SYNTHETIC';},
      invoke:async():Promise<void>=>{
        count.invoke++;throw Error('UNAVAILABLE');
      },
      quarantine:async()=>{count.quarantine++;}
    }),/UNAVAILABLE/);
    assert.deepEqual(count,{reserve:1,invoke:1,quarantine:1});
  });
});
