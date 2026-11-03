'use strict';
/**
 * Hosted Linux x64 CI only: lock-pinned FFmpeg/FFprobe distribution.
 * This is never invoked in the deployed application or Docker image.
 * No network, Firestore, model, service-account, or film access.
 */
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const mediaDir=path.resolve(__dirname,'../tools/vqc-ci-media');
const specs={
  '@ffmpeg-installer/linux-x64':{
    version:'4.1.0',
    integrity:'sha512-Y5BWhGLU/WpQjOArNIgXD3z5mxxdV8c41C+U15nsE5yF8tVcdCGet5zPs5Zy3Ta6bU7haGpIzryutqCGQA/W8A==',
    resolved:'https://registry.npmjs.org/@ffmpeg-installer/linux-x64/-/linux-x64-4.1.0.tgz',
    bin:'ffmpeg'
  },
  '@ffprobe-installer/linux-x64':{
    version:'5.2.0',
    integrity:'sha512-D3UeqTLYPNs7pBWPLUYGehPdRVqU8eACox4OZy3pZUZatxye2YKlvBwEfaLdL1v2Z4FOAlLUhms0kY8m8kqSRA==',
    resolved:'https://registry.npmjs.org/@ffprobe-installer/linux-x64/-/linux-x64-5.2.0.tgz',
    bin:'ffprobe'
  }
};
const fail=(message)=>{throw new Error('VQC_CI_MEDIA_PIN_REJECTED: '+message)};
function validateCiMediaLock(){
  const pkg=JSON.parse(fs.readFileSync(path.join(mediaDir,'package.json'),'utf8'));
  const lock=JSON.parse(fs.readFileSync(path.join(mediaDir,'package-lock.json'),'utf8'));
  const rootPkg=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../package.json'),'utf8'));
  if(lock.lockfileVersion!==3 ||pkg.private!==true ||lock.name!=='vqc-ci-media-tools' ||
      pkg.name!=='vqc-ci-media-tools'||pkg.scripts || pkg.dependencies ||
      pkg.optionalDependencies || pkg.overrides ||lock.packages?.['']?.scripts)
    fail('unexpected package metadata or scripts');
  if(Object.keys(pkg.devDependencies??{}).sort().join('|')!==Object.keys(specs).sort().join('|') ||
     Object.keys(lock.packages??{}).sort().join('|')!==
        ['',...Object.keys(specs).map(x=>'node_modules/'+x)].sort().join('|'))
    fail('unexpected CI media dependency');
  for(const [name,expected] of Object.entries(specs)){
    const item=lock.packages['node_modules/'+name];
    if(pkg.devDependencies[name]!==expected.version ||
       lock.packages[''].devDependencies?.[name]!==expected.version ||
       item?.version!==expected.version ||item?.integrity!==expected.integrity ||
       item?.resolved!==expected.resolved ||
       JSON.stringify(item.cpu)!=='["x64"]' ||
       JSON.stringify(item.os)!=='["linux"]')
       fail('locked version, URL, or SHA-512 integrity mismatch for '+name);
    if(rootPkg.dependencies?.[name] || rootPkg.devDependencies?.[name])
      fail('CI-only media binaries present in production project dependencies');
  }
  return true;
}
function verifyCiMediaBinaries(){
  validateCiMediaLock();
  if(process.platform!=='linux'||process.arch!=='x64')fail('requires Linux x64 runner');
  const locations={};
  for(const [name,expected] of Object.entries(specs)){
    const pkgPath=path.join(mediaDir,'node_modules',name,'package.json');
    const installed=JSON.parse(fs.readFileSync(pkgPath,'utf8'));
    if(installed.version!==expected.version||installed.name!==name)
      fail('installed package identity mismatch for '+name);
    const bin=path.join(mediaDir,'node_modules',name,expected.bin);
    if(!fs.statSync(bin).isFile())fail('binary missing: '+name);
    // --ignore-scripts prevents third-party postinstall; set executable ourselves.
    fs.chmodSync(bin,0o755);
    const output=execFileSync(bin,['-hide_banner','-version'],{
      encoding:'utf8',timeout:15000,maxBuffer:128*1024
    });
    if(!output.startsWith(expected.bin+' version '))
      fail('binary failed version check: '+name);
    locations[expected.bin]=bin;
    console.log('VQC_CI_MEDIA_BIN_OK '+JSON.stringify({
      name,version:expected.version,firstLine:output.split('\n')[0]
    }));
  }
  return locations;
}
if(require.main===module){
  const mode=process.argv[2];
  if(mode==='--lock-only'){validateCiMediaLock();console.log('VQC_CI_MEDIA_SRI_LOCK_OK');}
  else if(mode==='--verify-binaries'){verifyCiMediaBinaries();}
  else fail('expected --lock-only or --verify-binaries');
}
module.exports={validateCiMediaLock,verifyCiMediaBinaries,specs};
