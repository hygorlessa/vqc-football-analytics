/**
 * VQC P7-G10.22: fail-closed same-evidence field-level commit guards.
 *
 * Compare only the explicit fields a writer intends to mutate, plus the
 * derived classification evidence it plans to persist. Unrelated independent
 * coach edits are preserved by patch-only transaction updates.
 *
 * This helper makes NO Firestore calls and cannot authenticate a caller.
 */
import {isDeepStrictEqual} from 'node:util';

export function findConflictingSnapFields(
  oldValues:Readonly<Record<string,unknown>>,
  currentValues:Readonly<Record<string,unknown>>,
  intendedChanges:Readonly<Record<string,unknown>>
):string[]{
  const conflicting:string[]=[];
  for(const name of Object.keys(intendedChanges)){
    // Updated timestamp is a server commit side effect, not a field selected
    // by the user. It must not cause false conflicts on unrelated writes.
    if(name==='updatedAt')continue;
    if(!isDeepStrictEqual(currentValues[name],oldValues[name]))
      conflicting.push(name);
  }
  return conflicting.sort();
}
export function pickSnapAtomicPatch(
  updates:Readonly<Record<string,unknown>>,
  classificationEvidence:unknown,
  evidenceVersion:number,
  updatedAt:string,
  situationPatch:Readonly<Record<string,unknown>>|null=null
):Record<string,unknown>{
  if(!Number.isSafeInteger(evidenceVersion)||evidenceVersion<1||
     typeof updatedAt!=='string'||!Number.isFinite(Date.parse(updatedAt)))
    throw Error('VQC_SNAP_PATCH_INVALID');
  const denied=['ownerId','snapId','processingLock','processingLeaseEpoch'];
  if(denied.some(x=>Object.prototype.hasOwnProperty.call(updates,x)))
    throw Error('VQC_SNAP_PROTECTED_FIELDS_IMMUTABLE');
  const p={...updates,
    evidenceVersion,updatedAt,
    classificationEvidence,
    ...(situationPatch||{})
  };
  for(const key of denied)
    if(Object.prototype.hasOwnProperty.call(p,key))
      throw Error('VQC_SNAP_PROTECTED_FIELDS_IMMUTABLE');
  return p;
}
