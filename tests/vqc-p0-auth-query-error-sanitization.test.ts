import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Request, Response} from 'express';
import {GCPConfig} from '../server/config/gcpConfig';
import {
  hasForbiddenQueryCredential, requireAuth
} from '../server/middleware/authMiddleware';

test('P0 auth: reject credentials in mixed case, bracket and nested query encodings',()=>{
  const rejected:Record<string,unknown>[]=[
    {token:'secret'},
    {ToKeN:'secret'},
    {'ID_TOKEN':'secret'},
    {'access-Token':'secret'},
    {'X-GooG-SiGnaTure':'fake'},
    {'token[one]':'secret'},
    {'authorization.bearer':'secret'},
    {options:{token:'secret'}},
    {options:[{AUTH:'secret'}]},
    {apiKey:''},
    {token:[]},
    {nested:{nested:{api_key:'secret'}}}
  ];
  for(const query of rejected)
    assert.equal(hasForbiddenQueryCredential(query),true,JSON.stringify(query));
  for(const query of [
    {},{page:'1'},{opponent:'A',gameId:'G'},{search:'token is a word'},
    {options:{page:'2'}},{sort:['createdAt','asc']}
  ])assert.equal(hasForbiddenQueryCredential(query),false,JSON.stringify(query));
  const cyclic:Record<string,unknown>={page:'1'};
  cyclic.self=cyclic;
  assert.equal(hasForbiddenQueryCredential(cyclic),false);
  let deeply:Record<string,unknown>={page:'1'};
  for(let i=0;i<7;i++)deeply={child:deeply};
  assert.equal(hasForbiddenQueryCredential(deeply),true,'over-deep URL tree must fail closed');
});

test('P0 auth: unexpected credential-loader failure never exposes secret in HTTP or logs',async()=>{
  const sentinel='SENSITIVE-ADC-SECRET-NEVER-LEAK';
  const original=GCPConfig.getFirebaseAdmin;
  const originalLog=console.error;
  const logs:string[]=[];
  const headers:Record<string,string>={};
  let status=0;
  let body:Record<string,unknown>|undefined;
  let nextCalls=0;
  GCPConfig.getFirebaseAdmin=()=>{throw new Error(sentinel);};
  console.error=(...args:unknown[])=>{logs.push(args.map(String).join(' '));};
  try{
    const request={
      query:{},headers:{authorization:'Bearer synthetic-not-a-real-firebase-token'},
      path:'/snaps/PRIVATE-SNAP',secure:false
    } as unknown as Request;
    const response={
      setHeader(key:string,value:string){headers[key]=value;return this;},
      status(code:number){status=code;return this;},
      json(payload:Record<string,unknown>){body=payload;return this;}
    } as unknown as Response;
    await requireAuth(request,response,()=>{nextCalls++;});
  }finally{
    GCPConfig.getFirebaseAdmin=original;
    console.error=originalLog;
  }
  assert.equal(status,401);
  assert.equal(nextCalls,0);
  assert.deepEqual(body,{
    error:'Authentication failed. Provide a valid Firebase ID token.',
    errorCode:'UNAUTHORIZED'
  });
  assert.equal(headers['Cache-Control'],'no-store');
  assert.match(headers['Set-Cookie']||'',/Max-Age=0/);
  assert.doesNotMatch(JSON.stringify(body)+logs.join('\n'),new RegExp(sentinel));
});

test('auth: a verified Bearer call still passes when the media cookie cannot be issued (Cloud Run without its secret or store)',async()=>{
  const original=GCPConfig.getFirebaseAdmin;
  const originalLog=console.error;
  const saved={K_SERVICE:process.env.K_SERVICE,secret:process.env.VQC_MEDIA_SESSION_SECRET,store:process.env.VQC_USE_FIRESTORE_MEDIA_REVOCATION};
  const logs:string[]=[];
  let status=0;
  let nextCalls=0;
  // firebase-admin's getAuth(app) resolves its service through app.getOrInitService.
  GCPConfig.getFirebaseAdmin=(()=>({getOrInitService:()=>({
    verifyIdToken:async()=>({uid:'coach-1',email:'coach@example.test'})
  })})) as unknown as typeof GCPConfig.getFirebaseAdmin;
  console.error=(...args:unknown[])=>{logs.push(args.map(String).join(' '));};
  process.env.K_SERVICE='vqc-app';
  delete process.env.VQC_MEDIA_SESSION_SECRET;
  delete process.env.VQC_USE_FIRESTORE_MEDIA_REVOCATION;
  const request={query:{},headers:{authorization:'Bearer synthetic-verified-by-the-fake'},path:'/games',secure:true} as unknown as Request;
  try{
    const response={
      setHeader(){return this;},
      status(code:number){status=code;return this;},
      json(){return this;}
    } as unknown as Response;
    await requireAuth(request,response,()=>{nextCalls++;});
  }finally{
    GCPConfig.getFirebaseAdmin=original;
    console.error=originalLog;
    for(const [key,value] of [['K_SERVICE',saved.K_SERVICE],['VQC_MEDIA_SESSION_SECRET',saved.secret],['VQC_USE_FIRESTORE_MEDIA_REVOCATION',saved.store]] as const){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
  assert.equal(status,0,'no error status');
  assert.equal(nextCalls,1);
  assert.equal(request.user?.uid,'coach-1');
  assert.match(logs.join('\n'),/MEDIA_SESSION_COOKIE_UNAVAILABLE/);
});
