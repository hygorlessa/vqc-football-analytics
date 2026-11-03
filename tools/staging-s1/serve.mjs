/**
 * Read-only, loopback-only server for prebuilt Gate S1 artifact.
 * No dependencies, no credential storage, no cloud mutation.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
const port=4177;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.ico':'image/x-icon'};
const policy=[
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com wss://firestore.googleapis.com",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ');
const server=http.createServer((req,res)=>{
  const local=['127.0.0.1:4177','localhost:4177'].includes(req.headers.host||'');
  const okMethod=req.method==='GET'||req.method==='HEAD';
  const url=new URL(req.url||'/', 'http://127.0.0.1:4177');
  const rel=url.pathname==='/'?'/index.html':url.pathname;
  let file='';
  try {file=path.resolve(root,'.'+decodeURIComponent(rel));}catch{}
  if(!local||!okMethod||!file.startsWith(root+path.sep)) {
    res.writeHead(403,{'Cache-Control':'no-store'});res.end('Forbidden');return;
  }
  fs.stat(file,(error,stat)=>{
    if(error||!stat?.isFile()){res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found');return;}
    res.writeHead(200,{
      'Content-Type':mime[path.extname(file)]||'application/octet-stream',
      'Content-Security-Policy':policy,
      'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff',
      'X-Frame-Options':'DENY',
      'Referrer-Policy':'no-referrer'
    });
    if(req.method==='HEAD')res.end();
    else fs.createReadStream(file).pipe(res);
  });
});
server.listen(port,'127.0.0.1',()=>{
  process.stdout.write('VQC S1 local: http://127.0.0.1:'+port+'\\n');
});
