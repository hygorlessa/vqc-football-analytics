import {initializeApp, type FirebaseApp} from 'firebase/app';
import {
  getAuth, setPersistence, inMemoryPersistence, signInWithEmailAndPassword,
  signOut, getIdTokenResult, type Auth
} from 'firebase/auth';
import {getFirestore, getDocFromServer, doc, type Firestore} from 'firebase/firestore';
import {
  assertLoopbackOrigin, assertStagingIdentity, assertStagingToken,
  validUid, isPermissionDenied, isWrongPassword, firestoreVerdict, reportLine,
  STAGING_PROJECT_ID, STAGING_WEB_APP_ID, STAGING_AUTH_DOMAIN,
  type CheckStatus
} from './contract';

const $=<T extends HTMLElement>(id:string):T=>{
  const element=document.getElementById(id);
  if(!element)throw new Error('S1_UI_MISSING: '+id);
  return element as T;
};
const apiKey=$<HTMLInputElement>('apiKey');
const coach=$<HTMLSelectElement>('coach');
const email=$<HTMLInputElement>('email');
const password=$<HTMLInputElement>('password');
const connectStatus=$<HTMLElement>('connectStatus');
const sessionStatus=$<HTMLElement>('session');
const loginBtn=$<HTMLButtonElement>('loginBtn');
const logoutBtn=$<HTMLButtonElement>('logoutBtn');
const wrongBtn=$<HTMLButtonElement>('wrongBtn');
const readBtn=$<HTMLButtonElement>('readBtn');
const anonBtn=$<HTMLButtonElement>('anonBtn');
const resultsList=$<HTMLUListElement>('results');
const uidA=$<HTMLElement>('uidA');
const uidB=$<HTMLElement>('uidB');

let app:FirebaseApp|undefined;
let auth:Auth|undefined;
let db:Firestore|undefined;
let activeCoach:'A'|'B'|undefined;
let busy=false;
const uids:{A?:string;B?:string}={};
const results:{test:string;status:CheckStatus;note:string}[]=[];

function report(test:string,status:CheckStatus,note:string):void{
  results.push({test,status,note});
  resultsList.replaceChildren();
  for(const result of results){
    const li=document.createElement('li');
    const mark=document.createElement('strong');
    mark.className=result.status.toLowerCase();
    mark.textContent=result.status;
    const text=document.createElement('span');
    text.textContent=' '+result.test+(result.note?' — '+result.note:'');
    li.append(mark,text);
    resultsList.append(li);
  }
}
function controls():void{
  const configured=Boolean(auth&&db);
  const logged=Boolean(auth?.currentUser);
  loginBtn.disabled=busy||!configured||logged;
  logoutBtn.disabled=busy||!configured||!logged;
  wrongBtn.disabled=busy||!configured||logged;
  readBtn.disabled=busy||!configured||!logged;
  anonBtn.disabled=busy||!configured||!logged;
}
async function run(action:()=>Promise<void>):Promise<void>{
  if(busy)return;
  busy=true;controls();
  try{await action();}
  catch{
    report('Erro inesperado da interface','INCONCLUSIVE','Não compartilhar credenciais ou tokens');
  }
  finally{busy=false;controls();}
}
function current():{user:NonNullable<Auth['currentUser']>; db:Firestore; who:'A'|'B'}{
  if(!auth?.currentUser||!db||!activeCoach)throw Error('S1 not signed in');
  if(auth.currentUser.uid!==uids[activeCoach])throw Error('S1 UID mismatch');
  return {user:auth.currentUser,db,who:activeCoach};
}
async function checkToken():Promise<boolean>{
  try{
    const {user}=current();
    const token=await getIdTokenResult(user,true);
    assertStagingToken(token.claims);
    if(token.signInProvider!=='password')throw Error('Unexpected login provider');
    report('Token Firebase — audiência e emissor exclusivos de staging','PASS','E-mail/senha');
    return true;
  }catch{
    report('Token Firebase — identidade do staging','FAIL','Token ou sessão incorretos');
    return false;
  }
}
async function checkGet(db:Firestore,pathUid:string,label:string,expected:'ALLOW'|'DENY'):Promise<void>{
  try{
    // Force remote read. Cached results do not demonstrate live security rules.
    const snapshot=await getDocFromServer(doc(db,'users',pathUid));
    report(label,firestoreVerdict(expected,'ALLOWED'),
      snapshot.exists()?'Regra permitiu leitura':'Regra permitiu leitura; documento inexistente');
  }catch(err){
    const verdict=isPermissionDenied(err)?'DENIED':'UNAVAILABLE';
    report(label,firestoreVerdict(expected,verdict),
      verdict==='DENIED'?'permission-denied': 'Falha de rede/configuração; não concluir segurança');
  }
}

try{
  assertLoopbackOrigin(window.location.href);
}catch{
  document.body.replaceChildren(document.createTextNode(
    'S1_ORIGIN_DENIED: este cliente só abre localmente em http://127.0.0.1:4177.'
  ));
  throw new Error('S1_ORIGIN_DENIED');
}

$<HTMLFormElement>('connectForm').addEventListener('submit',(event)=>{
  event.preventDefault();
  void run(async()=>{
    if(auth) return;
    const webKey=apiKey.value.trim();
    if(!/^AIza[0-9A-Za-z_-]{20,100}$/.test(webKey)){
      connectStatus.textContent='Formato de API Key inválido. Utilize a chave pública da aplicação Web no staging.';
      report('Conexão Firebase Staging','INCONCLUSIVE','Chave Web inválida');
      return;
    }
    const identity={
      apiKey:webKey,projectId:STAGING_PROJECT_ID,
      authDomain:STAGING_AUTH_DOMAIN,appId:STAGING_WEB_APP_ID
    };
    assertStagingIdentity(identity);
    const instance=initializeApp(identity,'vqc-s1-staging-only');
    assertStagingIdentity(instance.options);
    const a=getAuth(instance);
    // Strong isolation: no localStorage/sessionStorage/cookies for Firebase login.
    await setPersistence(a,inMemoryPersistence);
    const database=getFirestore(instance);
    app=instance;auth=a;db=database;
    apiKey.value='';
    apiKey.disabled=true;
    $<HTMLButtonElement>('connectForm').querySelector('button')!.disabled=true;
    connectStatus.textContent='Cliente pronto. Projeto fixo: '+STAGING_PROJECT_ID+'.';
    report('Conexão configurada exclusivamente para staging','PASS','Sem acesso a produção');
  });
});

$<HTMLFormElement>('loginForm').addEventListener('submit',(event)=>{
  event.preventDefault();
  void run(async()=>{
    if(!auth||auth.currentUser||!db)return;
    const role=coach.value as 'A'|'B';
    const pass=password.value;
    const loginEmail=email.value.trim();
    if(!['A','B'].includes(role)||!loginEmail||!pass)return;
    try{
      const cred=await signInWithEmailAndPassword(auth,loginEmail,pass);
      activeCoach=role;
      uids[role]=cred.user.uid;
      (role==='A'?uidA:uidB).textContent=cred.user.uid;
      sessionStatus.textContent='Sessão ativa: Treinador '+role+' — UID disponível acima.';
      report('S1 login real — Treinador '+role,'PASS','Firebase Auth staging');
      await checkToken();
    }catch{
      sessionStatus.textContent='Login não concluído. Confira conta, senha e chave Web do staging.';
      report('S1 login real — Treinador '+role,'INCONCLUSIVE','Login não autenticado');
    }finally{
      password.value='';
    }
  });
});

logoutBtn.addEventListener('click',()=>void run(async()=>{
  if(!auth)return;
  await signOut(auth);
  activeCoach=undefined;
  sessionStatus.textContent='Sessão encerrada, sem autenticação persistida.';
  report('S1 logout','PASS','Firebase inMemoryPersistence');
}));

wrongBtn.addEventListener('click',()=>void run(async()=>{
  if(!auth||auth.currentUser)return;
  const loginEmail=email.value.trim();
  if(!loginEmail){
    report('S1 senha inválida','INCONCLUSIVE','Preencha o e-mail de uma conta de teste');
    return;
  }
  const syntheticWrongPassword='DefinitelyWrongS1!'+crypto.randomUUID();
  try{
    await signInWithEmailAndPassword(auth,loginEmail,syntheticWrongPassword);
    report('S1 senha incorreta','FAIL','A senha artificial foi aceita; sessão será encerrada');
    await signOut(auth);
  }catch(err){
    report('S1 senha incorreta',isWrongPassword(err)?'PASS':'INCONCLUSIVE',
      isWrongPassword(err)?'Firebase rejeitou senha falsa':'Não é possível diferenciar rede, conta inexistente ou bloqueio');
  }
}));

readBtn.addEventListener('click',()=>void run(async()=>{
  if(!await checkToken())return;
  const {user,db:store,who}=current();
  if(!validUid(user.uid)){
    report('S1 UID de autenticação','INCONCLUSIVE','UID fora do formato esperado');
    return;
  }
  await checkGet(store,user.uid,'S1 leitura do próprio perfil — '+who,'ALLOW');
  const other=who==='A'?uids.B:uids.A;
  if(!other){
    report('S1 leitura cruzada — '+who,'PENDING','Faça login com A e B nesta sessão');
  }else if(other===user.uid||!validUid(other)){
    report('S1 leitura cruzada — '+who,'FAIL','Identidades de teste duplicadas/inválidas');
  }else{
    await checkGet(store,other,'S1 leitura cruzada — '+who+' → outro treinador','DENY');
  }
}));

anonBtn.addEventListener('click',()=>void run(async()=>{
  const {user,db:store}=current();
  const uid=user.uid;
  if(!auth)return;
  await signOut(auth);
  activeCoach=undefined;
  sessionStatus.textContent='Sessão encerrada para teste de acesso anônimo.';
  report('S1 logout antes da leitura anônima','PASS','Sem token Firebase ativo');
  await checkGet(store,uid,'S1 leitura sem autenticação','DENY');
}));

$<HTMLButtonElement>('copyReport').addEventListener('click',()=>void run(async()=>{
  const lines=[
    'VQC Gate S1 — cliente isolado',
    'Projeto: '+STAGING_PROJECT_ID,
    'Escopo: Firebase real Staging, somente leitura Firestore',
    'Dados pessoais, UIDs, e-mails, senhas e tokens: omitidos',
    ...results.map(r=>reportLine(r.test,r.status)+(r.note?' | '+r.note:''))
  ];
  await navigator.clipboard.writeText(lines.join('\n'));
  const el=$<HTMLButtonElement>('copyReport');el.textContent='Copiado';
}));

$<HTMLButtonElement>('clearReport').addEventListener('click',()=>{
  results.length=0;
  resultsList.replaceChildren(Object.assign(document.createElement('li'),{textContent:'Nenhum teste executado.'}));
});
controls();
