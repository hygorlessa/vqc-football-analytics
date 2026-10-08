/** Independent SHA-256 verification of every packaged file and the canonical source tree. */
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const root = process.cwd();
const m = JSON.parse(fs.readFileSync(path.join(root,'RELEASE_MANIFEST.json'),'utf8'));
const names = Object.keys(m.fileSha256).sort();
const all = names.map((name)=>{
  const abs=path.resolve(root,name);
  if (!abs.startsWith(root+path.sep) || !fs.existsSync(abs)) throw new Error('Manifest path missing/unsafe: '+name);
  const sha=crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  if (sha!==m.fileSha256[name]) throw new Error('Hash mismatch: '+name);
  return `${name}:${sha}`;
});
const treeSha256=crypto.createHash('sha256').update(all.join('\n')).digest('hex');
if (m.sourceTreeSha256!==treeSha256) throw new Error(`sourceTreeSha256 mismatch: ${treeSha256} expected ${m.sourceTreeSha256}`);
console.log(JSON.stringify({verifiedFiles:names.length,sourceTreeSha256:treeSha256,ok:true},null,2));
