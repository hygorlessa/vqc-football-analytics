/** Offline test fallback when npm dependencies cannot be installed; NOT a replacement for typecheck/build. */
const fs = require('node:fs');
const cp = require('node:child_process');
const Module = require('node:module');
const path = require('node:path');
let ts;
try { ts = require('typescript'); }
catch { ts = require(path.join(cp.execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim(),'typescript')); }
const transpile = (mod, filename) => {
  const input=fs.readFileSync(filename,'utf8');
  const result=ts.transpileModule(input, {fileName:filename, reportDiagnostics:true,
    compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, esModuleInterop:true, jsx:ts.JsxEmit.ReactJSX }});
  const syntax=result.diagnostics?.filter((d)=>d.category===ts.DiagnosticCategory.Error) || [];
  if (syntax.length) throw new Error(`TypeScript transpile errors in ${filename}: ${syntax.map((d)=>ts.flattenDiagnosticMessageText(d.messageText,' ')).join(', ')}`);
  mod._compile(result.outputText,filename);
};
require.extensions['.ts']=transpile;
require.extensions['.tsx']=transpile;
