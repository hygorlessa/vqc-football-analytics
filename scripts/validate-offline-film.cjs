#!/usr/bin/env node
/**
 * VQC 7.3.0 offline multimedia evidence integrity gate.
 * Validates hashes, paths and timestamps without uploading or inferring tactics.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function checkManifest(manifestFile) {
  const file=path.resolve(manifestFile), root=path.dirname(file);
  const errors=[], snaps=[];
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  if (!Array.isArray(manifest.snaps) || !manifest.snaps.length || manifest.snaps.length>10000) errors.push('Missing or excessive snap entries');
  const rootReal=fs.realpathSync(root);
  const seenSnap=new Set();
  for(const snap of (manifest.snaps||[]).slice(0,10000)) {
    const warnings=[], frameErrors=[], seenImages=new Set();
    if (!Number.isInteger(snap.snapIndex) || seenSnap.has(snap.snapIndex)) frameErrors.push('Duplicate/invalid snapIndex');
    seenSnap.add(snap.snapIndex);
    if (!Number.isFinite(snap.snapMomentSeconds) || snap.snapMomentSeconds<0) frameErrors.push('Invalid snap timestamp');
    if (!Array.isArray(snap.frames) || !snap.frames.length || snap.frames.length>100) frameErrors.push('Missing/excessive frames');
    let pre=false, at=false, post=false;
    for(const frame of (snap.frames||[]).slice(0,100)) {
      if (typeof frame.image !== 'string' || !frame.image || path.isAbsolute(frame.image)) {frameErrors.push('Invalid frame path');continue;}
      const location=path.resolve(root,frame.image);
      if (!location.startsWith(root+path.sep) || seenImages.has(location)) {frameErrors.push('Escaping or repeated frame path');continue;}
      seenImages.add(location);
      if (!fs.existsSync(location) || !fs.statSync(location).isFile()) {frameErrors.push(`Missing file ${frame.image}`);continue;}
      if (!fs.realpathSync(location).startsWith(rootReal+path.sep)) {frameErrors.push('Symlink outside evidence folder');continue;}
      const actualHash=crypto.createHash('sha256').update(fs.readFileSync(location)).digest('hex');
      if (!/^[a-f0-9]{64}$/i.test(String(frame.sha256)) || actualHash !== frame.sha256) frameErrors.push(`Hash mismatch ${frame.image}`);
      if (!Number.isFinite(frame.timestampSeconds) || frame.timestampSeconds<0 ||
        !Number.isFinite(frame.actualOffsetFromSnapSeconds) ||
        Math.abs(frame.timestampSeconds-snap.snapMomentSeconds-frame.actualOffsetFromSnapSeconds)>0.012) frameErrors.push(`Misaligned frame timestamp ${frame.image}`);
      if (frame.phase==='PRE_SNAP' || frame.phase==='FINAL_ALIGNMENT') pre=true;
      else if (frame.phase==='SNAP') at=true;
      else if (['INITIAL_KEYS','FIRST_STEP','SAFETY_ROTATION','ROUTE_STEM','CONCEPT','QB_DECISION','DELIVERY','FINISH'].includes(frame.phase)) post=true;
    }
    if(!pre) warnings.push('No pre-snap phase'); if(!at) warnings.push('No at-snap phase'); if(!post) warnings.push('No post-snap phase');
    snaps.push({snapIndex:snap.snapIndex,frames:(snap.frames||[]).length,status:frameErrors.length?'INVALID':warnings.length?'LIMITED':'EVIDENCE_VALID',errors:frameErrors,warnings});
    errors.push(...frameErrors.map(e=>`snap ${snap.snapIndex}: ${e}`));
  }
  return {version:'7.3.0',source:manifest.sourceName||null,acceptedSnaps:snaps.filter(s=>s.status==='EVIDENCE_VALID').length,
    invalidSnaps:snaps.filter(s=>s.status==='INVALID').length,verified:errors.length===0 && snaps.length>0,
    errors,snaps,classificationStatus:'NOT_ANALYZED',
    note:'Integrity/temporal validity only. This does not certify play classification or model inference.'};
}
if(require.main===module) {
  try {const index=process.argv.indexOf('--manifest');const manifest=index<0?null:process.argv[index+1];
    if(!manifest) throw new Error('Usage: node scripts/validate-offline-film.cjs --manifest /path/evidence-manifest.json');
    const report=checkManifest(manifest);console.log(JSON.stringify(report,null,2));if(!report.verified)process.exitCode=1;
  }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={checkManifest};
