#!/usr/bin/env python3
"""VQC 7.3.3 local-only blinded coach annotation UI. No cloud, no external scripts."""
import argparse
import hashlib
import http.server
import json
import pathlib
import secrets
import socket
import threading
import webbrowser

from importlib.util import module_from_spec, spec_from_file_location

HERE = pathlib.Path(__file__).resolve().parent
spec = spec_from_file_location("vqc_local_detector_util", HERE / "detect-players-offline.py")
detector = module_from_spec(spec)
spec.loader.exec_module(detector)

HTML = r"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VQC · Anotação humana offline</title>
<style>
body{background:#111827;color:#eef2ff;font-family:system-ui,sans-serif;margin:0}
main{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:21px}
p,small{color:#cbd5e1}canvas{display:block;width:100%;height:auto;touch-action:none;background:#172034;border:1px solid #475569;cursor:crosshair}
fieldset{border:1px solid #374151;border-radius:8px;margin:12px 0;padding:12px}
label{display:inline-block;margin:5px}input,select,button{font-size:15px;padding:8px;border-radius:6px;border:1px solid #475569;background:#f8fafc;color:#111827}
button{cursor:pointer;margin:4px}button:disabled{opacity:.5}#msg{white-space:pre-wrap;color:#fdba74}
#boxes button{font-size:12px;padding:4px}#boxes{display:flex;flex-direction:column;gap:6px}
#boxes>div{padding:5px;border:1px solid #475569;border-radius:6px}
#boxes input{max-width:150px;font-size:13px;padding:5px}
.copy-note{color:#fdba74;font-size:13px}
button.primary{background:#bae6fd}#counter{font-weight:bold}
</style></head><body><main>
<h1>VQC · Gold Label Humano | Desenvolvimento</h1>
<p>Somente neste computador (127.0.0.1). Não veja as predições do detector antes de anotar. Arraste um retângulo sobre cada pessoa visível no quadro. Confirme também quadros vazios. Não use filmes HOLDOUT.</p>
<div><button id="prev">◀ Anterior</button> <span id="counter"></span> <button id="next">Próximo ▶</button></div>
<canvas id="canvas"></canvas>
<fieldset><legend>Anotação do próximo retângulo</legend>
<label>ID do atleta (opcional, apenas se for realmente o mesmo): <input id="athlete" placeholder="ex.: WR_A ou vazio"></label>
<label>Visibilidade: <select id="visibility"><option>CLEAR</option><option>PARTIAL</option><option>HEAVILY_OCCLUDED</option></select></label>
<label>Câmera: <select id="camera"><option>UNKNOWN</option><option>STATIC</option><option>PAN</option><option>ZOOM</option><option>CUT</option></select></label>
<p><small>ID em branco significa identidade DESCONHECIDA. O retângulo é uma observação humana, não uma classificação tática.</small></p>
<div id="boxes"></div>
<button id="confirm" class="primary">Confirmar revisão deste quadro</button>
<fieldset><legend>Reutilizar alinhamento estático — opcional</legend>
<p><small>Desenhe e confirme um frame com câmera STATIC. Replique as posições E os IDs dos atletas como rascunho nos quadros vazios. Cada identidade copiada é apenas uma SUGESTÃO até sua confirmação humana naquele quadro. Confira o jogador, reposicione/redesenhe quando necessário e confirme cada quadro; copiar não prova ausência de motion.</small></p>
<button id="copy" type="button">Replicar caixas para os demais frames vazios</button>
<p class="copy-note" id="copyStatus"></p>
<label id="copyCheckRow" style="display:none"><input type="checkbox" id="copyVerified"> Conferi visualmente TODAS as caixas copiadas neste frame; geometria, pessoas e câmera estão corretas.</label>
<label id="copyIdentityCheckRow" style="display:none"><input type="checkbox" id="copyIdentityVerified"> Conferi individualmente os IDs copiados neste frame e confirmei que correspondem aos MESMOS atletas; corrigi ou apaguei IDs incertos.</label>
</fieldset>
</fieldset>
<fieldset><legend>Fechamento do lote</legend>
<label>Identificação do revisor: <input id="reviewer" placeholder="ex.: staff-01"></label>
<button id="save" class="primary">Salvar GOLD JSON local (todos os quadros revisados)</button>
<p id="msg"></p></fieldset>
</main><script>
'use strict';
const TOKEN=__TOKEN__;
let manifest=null,current=0,image=new Image(),drag=null,nextAnnotation=1;
let reviewed=[],boxes=[],cameras=[],copyVerified=[],copyIdentityVerified=[];
const canvas=document.getElementById('canvas'),ctx=canvas.getContext('2d');
const $=id=>document.getElementById(id);
function cbox(x,y,w,h){return {x:+x.toFixed(6),y:+y.toFixed(6),width:+w.toFixed(6),height:+h.toFixed(6)}}
function paint(){
 if(!image.complete||!image.naturalWidth)return;
 canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
 ctx.drawImage(image,0,0);
 ctx.lineWidth=Math.max(2,canvas.width/300);
 for(const item of boxes[current]){
   const b=item.box;ctx.strokeStyle=item.annotationMethod==='COPIED_PENDING_REVIEW'?'#fb923c':'#facc15';
   ctx.setLineDash(item.annotationMethod==='COPIED_PENDING_REVIEW'?[8,5]:[]);
   ctx.strokeRect(b.x*canvas.width,b.y*canvas.height,b.width*canvas.width,b.height*canvas.height);
   ctx.setLineDash([]);
   ctx.font=Math.max(14,canvas.width/55)+'px sans-serif';ctx.fillStyle='#facc15';
   ctx.fillText(item.athleteId||'?',b.x*canvas.width,Math.max(16,b.y*canvas.height-3));
 }
 if(drag){ctx.strokeStyle='#4ade80';ctx.strokeRect(drag.x,drag.y,drag.w,drag.h);}
}
function controls(){
 $('counter').textContent='Quadro '+(current+1)+' / '+manifest.frames.length+' · '+reviewed.filter(Boolean).length+' revisados';
 $('prev').disabled=current===0;$('next').disabled=current===manifest.frames.length-1;
 $('confirm').textContent=reviewed[current]?'Revisado ✓ (reconfirmar)':'Confirmar revisão deste quadro';
 $('camera').value=cameras[current];
 $('copy').disabled=!reviewed[current]||cameras[current]!=='STATIC'||boxes[current].length===0;
 const hasCopies=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_'));
 $('copyCheckRow').style.display=hasCopies?'block':'none';
 const copiedWithIds=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_')&&b.athleteId);
 $('copyIdentityCheckRow').style.display=copiedWithIds?'block':'none';
 $('copyVerified').checked=copyVerified[current]||false;
 $('copyIdentityVerified').checked=copyIdentityVerified[current]||false;
 $('copyStatus').textContent=hasCopies?'CAIXAS E IDs COPIADOS COMO RASCUNHO: confira cada jogador e ID neste quadro antes de confirmar. Corrija ou apague IDs incertos.':'Ao copiar, posições e IDs acompanham como rascunhos; a identidade só é confirmada por você em cada frame.';
 const list=$('boxes');list.replaceChildren();
 boxes[current].forEach((a,i)=>{
   const wrap=document.createElement('div');
   const tag=document.createElement('span');
   tag.textContent='Caixa '+(i+1)+(a.annotationMethod?.startsWith('COPIED_')?' · CÓPIA':' · MANUAL')+' · ';
   const input=document.createElement('input');
   input.placeholder='ID humano ou vazio';input.value=a.athleteId||'';
   input.setAttribute('aria-label','ID do atleta na caixa '+(i+1));
   input.onchange=()=>{
     const raw=input.value.trim();
     if(raw.length>80||(raw&&boxes[current].some((other,j)=>j!==i&&other.athleteId===raw))){
       $('msg').textContent='ID inválido/duplicado. Corrija a identificação.';input.value=a.athleteId||'';return;
     }
     a.athleteId=raw||null;
     const isCopied=a.annotationMethod?.startsWith('COPIED_');
     if(isCopied)a.annotationMethod='COPIED_PENDING_REVIEW';
     a.identityConfidence=isCopied?'UNKNOWN':raw?'COACH_CONFIRMED':'UNKNOWN';
     reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;
     controls();paint();
   };
   const btn=document.createElement('button');
   btn.textContent='Excluir e redesenhar '+(i+1);
   btn.onclick=()=>{boxes[current].splice(i,1);reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;controls();paint();};
   wrap.append(tag,input,btn);list.append(wrap);
 });
}
function go(i){
 current=i;controls();image=new Image();
 image.onload=()=>paint();image.onerror=()=>{$('msg').textContent='Falha ao abrir JPEG';};
 image.src='/frame/'+i;
}
function xy(event){
 const r=canvas.getBoundingClientRect();
 return {x:Math.max(0,Math.min(canvas.width,(event.clientX-r.left)*canvas.width/r.width)),
         y:Math.max(0,Math.min(canvas.height,(event.clientY-r.top)*canvas.height/r.height))};
}
let origin=null;
canvas.addEventListener('pointerdown',e=>{origin=xy(e);canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener('pointermove',e=>{
 if(!origin)return;const p=xy(e);
 drag={x:Math.min(origin.x,p.x),y:Math.min(origin.y,p.y),w:Math.abs(p.x-origin.x),h:Math.abs(p.y-origin.y)};
 paint();
});
canvas.addEventListener('pointerup',e=>{
 if(!origin)return;const p=xy(e);
 const x=Math.min(origin.x,p.x),y=Math.min(origin.y,p.y),w=Math.abs(p.x-origin.x),h=Math.abs(p.y-origin.y);
 origin=null;drag=null;
 if(w<4||h<4){paint();return;}
 const rawId=$('athlete').value.trim();
 if(rawId.length>80){$('msg').textContent='ID muito longo';paint();return;}
 if(rawId&&boxes[current].some(a=>a.athleteId===rawId)){
   $('msg').textContent='ID duplicado no mesmo frame. Use outro ID ou apague a caixa.';
   paint();return;
 }
 boxes[current].push({annotationId:'manual-'+String(nextAnnotation++),athleteId:rawId||null,
   identityConfidence:rawId?'COACH_CONFIRMED':'UNKNOWN',
   visibility:$('visibility').value,annotationMethod:'MANUAL',
   box:cbox(x/canvas.width,y/canvas.height,w/canvas.width,h/canvas.height)});
 reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;controls();paint();
});
$('camera').onchange=()=>{cameras[current]=$('camera').value;reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;controls();};
$('copyVerified').onchange=()=>{copyVerified[current]=$('copyVerified').checked;reviewed[current]=false;controls();};
$('copyIdentityVerified').onchange=()=>{copyIdentityVerified[current]=$('copyIdentityVerified').checked;reviewed[current]=false;controls();};
$('prev').onclick=()=>go(Math.max(0,current-1));
$('next').onclick=()=>go(Math.min(manifest.frames.length-1,current+1));
$('copy').onclick=()=>{
 if(!reviewed[current]||cameras[current]!=='STATIC'||boxes[current].length===0){
   $('msg').textContent='Confirme primeiro um frame com caixas e câmera STATIC.';return;
 }
 const targets=manifest.frames.map((_,i)=>i).filter(i=>i!==current&&!reviewed[i]&&boxes[i].length===0&&!['PAN','ZOOM','CUT'].includes(cameras[i]));
 if(!targets.length){$('msg').textContent='Sem frames vazios elegíveis; nenhum dado foi sobrescrito.';return;}
 if(!window.confirm('Copiar '+boxes[current].length+' caixas e respectivos IDs para '+targets.length+' frames como RASCUNHO? Todos ficarão NÃO REVISADOS. Confirme os MESMOS atletas visualmente em cada imagem antes de salvar.'))return;
 for(const i of targets){
   boxes[i]=boxes[current].map(b=>({
     annotationId:'copy-'+String(nextAnnotation++),
     athleteId:b.athleteId||null,identityConfidence:'UNKNOWN',visibility:b.visibility,
     annotationMethod:'COPIED_PENDING_REVIEW',copiedFromFrameIndex:current,
     box:{...b.box}
   }));
   reviewed[i]=false;copyVerified[i]=false;copyIdentityVerified[i]=false;
 }
 $('msg').textContent='Caixas e IDs copiados para '+targets.length+' frames como rascunhos (IDs ainda NÃO CONFIRMADOS). Revise cada atleta individualmente. Frames já anotados foram preservados.';
 controls();
};
$('confirm').onclick=()=>{
 const copied=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_'));
 if(copied&&(cameras[current]!=='STATIC'||!copyVerified[current])){
   $('msg').textContent='Para confirmar caixas copiadas: confira a geometria de cada uma, selecione câmera STATIC e marque a revisão de caixas.';return;
 }
 const identifiedCopies=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_')&&b.athleteId);
 if(identifiedCopies&&!copyIdentityVerified[current]){
   $('msg').textContent='Os IDs copiados são provisórios. Confira o MESMO atleta em cada caixa, corrija ou apague IDs incertos e marque a confirmação de identidades copiadas.';return;
 }
 boxes[current].forEach(b=>{
   if(b.annotationMethod==='COPIED_PENDING_REVIEW'){
     b.annotationMethod='COPIED_VERIFIED';
     b.identityConfidence=b.athleteId?'COACH_CONFIRMED':'UNKNOWN';
   }
 });
 reviewed[current]=true;controls();$('msg').textContent='Quadro '+(current+1)+' confirmado pelo revisor.';
};
$('save').onclick=async()=>{
 const reviewerId=$('reviewer').value.trim();
 if(reviewerId.length<2||reviewerId.length>120){$('msg').textContent='Identifique o revisor (2-120 caracteres).';return;}
 if(reviewed.some(v=>!v)){$('msg').textContent='Todos os quadros devem ser marcados como revisados, inclusive vazios.';return;}
 if(boxes.some(frame=>frame.some(b=>b.annotationMethod==='COPIED_PENDING_REVIEW'))){
   $('msg').textContent='Existem cópias pendentes de revisão; não é permitido salvar.';return;
 }
 const gold={version:'VQC-7.3.3-COACH-GOLD-01',datasetSplit:'DEVELOPMENT',
   provenance:'HUMAN_COACH_ANNOTATION',snapId:manifest.snapId,
   evidenceVersion:manifest.evidenceVersion,analysisRunId:manifest.analysisRunId,
   sourceVideoSha256:manifest.sourceVideoSha256,reviewerId,
   frames:manifest.frames.map((f,i)=>({frameIndex:f.index,frameSha256:f.sha256,
     timestampSeconds:f.timestampSeconds,reviewStatus:'COACH_REVIEWED',
     cameraState:cameras[i],boxes:boxes[i]}))};
 try{
   const response=await fetch('/api/save',{method:'POST',headers:{'Content-Type':'application/json','X-VQC-Token':TOKEN},body:JSON.stringify(gold)});
   const result=await response.json();
   $('msg').textContent=response.ok?'Salvo localmente: '+result.file:'Erro ao salvar: '+result.error;
 }catch(e){$('msg').textContent='Falha local: '+String(e);}
};
fetch('/api/manifest').then(r=>{if(!r.ok)throw Error('Manifesto inválido');return r.json();}).then(m=>{
 manifest=m;reviewed=m.frames.map(()=>false);boxes=m.frames.map(()=>[]);cameras=m.frames.map(()=>'UNKNOWN');copyVerified=m.frames.map(()=>false);copyIdentityVerified=m.frames.map(()=>false);go(0);
}).catch(e=>{$('msg').textContent=String(e);});
</script></body></html>"""


def validate_gold(gold: dict, manifest: dict):
    if not isinstance(gold, dict):
        raise ValueError("GOLD must be an object")
    fields = {"version","datasetSplit","provenance","snapId","evidenceVersion","analysisRunId",
              "sourceVideoSha256","reviewerId","frames"}
    if set(gold) != fields or gold["version"] != "VQC-7.3.3-COACH-GOLD-01" or gold["datasetSplit"] != "DEVELOPMENT" or gold["provenance"] != "HUMAN_COACH_ANNOTATION":
        raise ValueError("Invalid GOLD contract or attempted HOLDOUT")
    for field in ("snapId","evidenceVersion","analysisRunId","sourceVideoSha256"):
        if gold[field] != manifest[field]:
            raise ValueError("GOLD provenance mismatch: " + field)
    reviewer=gold["reviewerId"]
    if not isinstance(reviewer,str) or not 2<=len(reviewer)<=120:
        raise ValueError("Missing coach reviewer ID")
    frames=gold["frames"]
    if not isinstance(frames,list) or len(frames)!=manifest["frameCount"]:
        raise ValueError("All frames must be reviewed")
    for ref, frame in zip(manifest["frames"],frames):
        if not isinstance(frame,dict) or set(frame)!={"frameIndex","frameSha256","timestampSeconds","reviewStatus","cameraState","boxes"}:
            raise ValueError("Malformed frame annotation")
        if (frame["frameIndex"]!=ref["index"] or frame["frameSha256"]!=ref["sha256"] or
            frame["timestampSeconds"]!=ref["timestampSeconds"] or frame["reviewStatus"]!="COACH_REVIEWED" or
            frame["cameraState"] not in ("UNKNOWN","STATIC","PAN","ZOOM","CUT")):
            raise ValueError("Frame reference/review mismatch")
        box_list=frame["boxes"]
        if not isinstance(box_list,list) or len(box_list)>80:
            raise ValueError("Too many annotations")
        used_ids=set();athletes=set()
        for box in box_list:
            base_fields={"annotationId","athleteId","identityConfidence","visibility","box"}
            optional_fields={"annotationMethod","copiedFromFrameIndex"}
            if not isinstance(box,dict) or not base_fields.issubset(box) or not set(box).issubset(base_fields|optional_fields):
                raise ValueError("Malformed box")
            method=box.get("annotationMethod","MANUAL")
            if method not in ("MANUAL","COPIED_VERIFIED"):
                raise ValueError("Unverified or invalid copied annotation method")
            if method=="COPIED_VERIFIED":
                src=box.get("copiedFromFrameIndex")
                if (not isinstance(src,int) or isinstance(src,bool) or
                    not 0<=src<manifest["frameCount"] or src==frame["frameIndex"]):
                    raise ValueError("Copied box needs a different source frame")
                if frame["cameraState"]!="STATIC" or frames[src]["cameraState"]!="STATIC":
                    raise ValueError("Copied box requires STATIC camera at source and destination")
            elif "copiedFromFrameIndex" in box:
                raise ValueError("Manual boxes cannot claim copied source")
            annotation_id=box["annotationId"]
            if not isinstance(annotation_id,str) or not 1<=len(annotation_id)<=120 or annotation_id in used_ids:
                raise ValueError("Duplicate/invalid annotation ID")
            used_ids.add(annotation_id)
            athlete=box["athleteId"]
            if athlete is not None:
                if not isinstance(athlete,str) or not 1<=len(athlete)<=80 or athlete in athletes:
                    raise ValueError("Duplicate/invalid athlete ID")
                athletes.add(athlete)
            if box["identityConfidence"] != ("COACH_CONFIRMED" if athlete else "UNKNOWN"):
                raise ValueError("Identity confirmation mismatch")
            if box["visibility"] not in ("CLEAR","PARTIAL","HEAVILY_OCCLUDED"):
                raise ValueError("Unknown visibility")
            b=box["box"]
            if not isinstance(b,dict) or set(b)!={"x","y","width","height"}:
                raise ValueError("Malformed bounding box")
            if any(not isinstance(b[k],(int,float)) or isinstance(b[k],bool) or
                   not (0<=b[k]<=1) for k in b):
                raise ValueError("Box coordinates outside 0-1")
            if b["width"]<=0 or b["height"]<=0 or b["x"]+b["width"]>1.0000001 or b["y"]+b["height"]>1.0000001:
                raise ValueError("Box exceeds frame")


def run(manifest_path: pathlib.Path, output: pathlib.Path, port: int):
    manifest_path=manifest_path.resolve(strict=True)
    manifest=detector.read_manifest(manifest_path)
    if manifest.get("datasetSplit")=="HOLDOUT":
        raise ValueError("Cannot annotate reserved HOLDOUT with development tooling")
    base=manifest_path.parent
    output=output.resolve(strict=False)
    if output.exists() or not output.parent.is_dir():
        raise ValueError("Output file must be a NEW JSON path in an existing directory")
    # Verify all frames BEFORE serving any content.
    for frame in manifest["frames"]:
        detector.verified_jpeg(base,frame)
    token=secrets.token_urlsafe(32)

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self,status:int,content:bytes,mime:str):
            self.send_response(status)
            self.send_header("Content-Type",mime)
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'")
            self.send_header("Content-Length",str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def trusted_host(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

        def do_GET(self):
            if not self.trusted_host():
                self.reply(403,b"Local host only","text/plain")
                return
            if self.path=="/":
                html=HTML.replace("__TOKEN__",json.dumps(token)).encode("utf-8")
                self.reply(200,html,"text/html; charset=utf-8")
            elif self.path=="/api/manifest":
                self.reply(200,json.dumps(manifest).encode(),"application/json")
            elif self.path.startswith("/frame/"):
                try:
                    index=int(self.path[len("/frame/"):])
                    if index < 0 or index >= manifest["frameCount"]:
                        raise ValueError("Frame index outside manifest")
                    data=detector.verified_jpeg(base,manifest["frames"][index])
                    self.reply(200,data,"image/jpeg")
                except (ValueError,IndexError,OSError):
                    self.reply(404,b"Missing/altered image","text/plain")
            else:
                self.reply(404,b"Not found","text/plain")

        def do_POST(self):
            length=self.headers.get("Content-Length","")
            if not self.trusted_host() or self.path!="/api/save" or self.headers.get("X-VQC-Token")!=token or self.headers.get("Origin")!=f"http://127.0.0.1:{self.server.server_port}":
                self.reply(403,b'{"error":"Invalid local origin or access token"}',"application/json")
                return
            try:
                size=int(length)
                if not 10<=size<=500_000:raise ValueError("Unexpected annotation size")
                raw=self.rfile.read(size)
                gold=json.loads(raw)
                validate_gold(gold,manifest)
                for frame in manifest["frames"]:detector.verified_jpeg(base,frame)
                with output.open("x",encoding="utf-8") as dest:
                    json.dump(gold,dest,indent=2,allow_nan=False)
                    dest.write("\n")
                self.reply(201,json.dumps({"file":str(output)}).encode(),"application/json")
            except (ValueError,TypeError,KeyError,OSError) as error:
                self.reply(422,json.dumps({"error":str(error)}).encode(),"application/json")

        def log_message(self,format,*args):
            # No names, media filenames or tokens in logs.
            return

    with http.server.ThreadingHTTPServer(("127.0.0.1",port),Handler) as server:
        address=f"http://127.0.0.1:{server.server_port}/"
        print("VQC coach annotation listening ONLY on "+address,flush=True)
        print("Press Ctrl+C after saving the new GOLD JSON.",flush=True)
        webbrowser.open(address)
        server.serve_forever()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest",required=True)
    parser.add_argument("--out",required=True,help="New GOLD JSON file: must not exist")
    parser.add_argument("--port",type=int,default=0,help="localhost only; 0 selects free ephemeral port")
    args=parser.parse_args()
    if not 0<=args.port<=65535:parser.error("Invalid local port")
    try:
        run(pathlib.Path(args.manifest),pathlib.Path(args.out),args.port)
    except KeyboardInterrupt:
        print("Annotation server stopped.")
    except Exception as error:
        parser.exit(1,"Annotation UI unavailable: "+str(error)+"\n")


if __name__=="__main__":
    main()
