'use strict';
const fs = require('node:fs');
const path = require('node:path');

const downloads = 'C:\\Users\\hygor\\Downloads';
const projectRoot = path.join(downloads, 'vqc');
const reportPath = path.join(projectRoot, '_consolidacao', 'lote-20261028-233239', 'verificacao-sha256.csv');
const maxReportBytes = 64 * 1024 * 1024;
const maxCsvRows = 300000;

function inaccessible(error) {
  return error && (error.code === 'EACCES' || error.code === 'EPERM');
}
function statState(target) {
  try {
    const stat = fs.statSync(target);
    return stat.isDirectory() ? 'DIRECTORY' : stat.isFile() ? 'FILE' : 'OTHER';
  } catch (error) {
    return inaccessible(error) ? 'ACCESS_DENIED' : error && error.code === 'ENOENT' ? 'MISSING' : 'UNAVAILABLE';
  }
}
function normalize(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[ _-]+/g, ' ');
}
function parseCsv(input, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field.length === 0) quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\r' || ch === '\n') {
      row.push(field); field = '';
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      if (rows.length > maxCsvRows) throw new Error('ROW_LIMIT');
    } else field += ch;
  }
  if (quoted) throw new Error('MALFORMED_CSV');
  if (field.length || row.length) {
    row.push(field);
    if (row.some((value) => value.length > 0)) rows.push(row);
  }
  if (rows.length > maxCsvRows) throw new Error('ROW_LIMIT');
  return rows;
}
function classifyStatus(value) {
  const status = normalize(value);
  if (/pendente|pending|aguardando/.test(status)) return 'pending';
  if (/falha|erro|error|failed|(^| )fail($| )|exception/.test(status)) return 'failures';
  if (/removido|removida|removal|removed|deleted|excluido|excluida/.test(status)) return 'removals';
  if (/identic|igual|identical|verified|verificado|conferido|hash ok|^ok$/.test(status)) return 'identical';
  return 'unknown';
}
function inspectReport() {
  const result = { state: 'MISSING', rows: 0, hasStatus: false, identical: 0, pending: 0, failures: 0, removals: 0, unknown: 0 };
  let stat;
  try { stat = fs.statSync(reportPath); }
  catch (error) {
    result.state = inaccessible(error) ? 'ACCESS_DENIED' : error && error.code === 'ENOENT' ? 'MISSING' : 'UNAVAILABLE';
    return result;
  }
  if (!stat.isFile()) { result.state = 'NOT_A_FILE'; return result; }
  if (stat.size > maxReportBytes) { result.state = 'SIZE_LIMIT'; return result; }
  let raw;
  try { raw = fs.readFileSync(reportPath, 'utf8'); }
  catch (error) {
    result.state = inaccessible(error) ? 'ACCESS_DENIED' : 'READ_ERROR';
    return result;
  }
  try {
    const firstLine = raw.split(/\r?\n/, 1)[0] || '';
    const commas = (firstLine.match(/,/g) || []).length;
    const semicolons = (firstLine.match(/;/g) || []).length;
    const rows = parseCsv(raw, semicolons > commas ? ';' : ',');
    if (rows.length === 0) { result.state = 'EMPTY'; return result; }
    const headers = rows[0].map(normalize);
    const statusIndex = headers.findIndex((name) => /^(status|status final|resultado|resultado final|situacao|situacao final|verification|verificacao|verificacao final)$/.test(name));
    result.hasStatus = statusIndex >= 0;
    result.rows = Math.max(0, rows.length - 1);
    for (const record of rows.slice(1)) {
      const category = statusIndex < 0 ? 'unknown' : classifyStatus(record[statusIndex]);
      result[category] += 1;
    }
    result.state = 'READ';
  } catch (error) {
    result.state = error && error.message === 'ROW_LIMIT' ? 'ROW_LIMIT' : 'PARSE_ERROR';
  }
  return result;
}
function scanForGraph(root) {
  const rootState = statState(root);
  if (rootState !== 'DIRECTORY') return { state: rootState, count: 0, denied: 0, limited: false };
  const blocked = /(^|[ ._-])(gold|holdout|media|video|videos|footage|film|recording|recordings|raw|drone|all[ -]?22)([ ._-]|$)/i;
  const queue = [{ target: root, depth: 0 }];
  let cursor = 0;
  let visited = 0;
  let entriesVisited = 0;
  let count = 0;
  let denied = 0;
  let limited = false;
  while (cursor < queue.length) {
    const current = queue[cursor++];
    if (visited >= 20000 || entriesVisited >= 50000) { limited = true; break; }
    visited += 1;
    let directory;
    try {
      directory = fs.opendirSync(current.target);
      let entry;
      while ((entry = directory.readSync()) !== null) {
        entriesVisited += 1;
        if (entriesVisited > 50000) { limited = true; break; }
        if (entry.isDirectory()) {
          if (current.depth < 5 && !entry.name.startsWith('.') &&
              entry.name.toLowerCase() !== 'node_modules' &&
              entry.name.toLowerCase() !== '_centralizado' &&
              entry.name.toLowerCase() !== '_consolidacao' &&
              !blocked.test(entry.name)) {
            queue.push({ target: path.join(current.target, entry.name), depth: current.depth + 1 });
          }
        } else if (entry.isFile() && entry.name.toLowerCase() === 'graph.html') {
          count += 1;
        }
        if (count >= 1000) { limited = true; break; }
      }
    } catch (error) {
      if (inaccessible(error)) denied += 1;
    } finally {
      if (directory) {
        try { directory.closeSync(); } catch (_) {}
      }
    }
    if (limited) break;
  }
  return { state: 'SCANNED', count, denied, limited };
}
function locateDirectory(candidates) {
  let uncertain = false;
  for (const target of candidates) {
    const state = statState(target);
    if (state === 'DIRECTORY') return { target, state: 'YES' };
    if (state === 'ACCESS_DENIED' || state === 'UNAVAILABLE' || state === 'OTHER') uncertain = true;
  }
  return { target: null, state: uncertain ? 'UNKNOWN' : 'NO' };
}
function gitMarker(clone) {
  if (!clone.target) return 'NOT_APPLICABLE';
  const gitState = statState(path.join(clone.target, '.git'));
  return gitState === 'DIRECTORY' || gitState === 'FILE' ? 'YES' : gitState === 'MISSING' ? 'NO' : 'UNKNOWN';
}
function gitMarker(clonePath) {
  const state = statState(clonePath);
  if (state !== 'DIRECTORY') return state === 'MISSING' ? 'NO' : 'UNKNOWN';
  const gitState = statState(path.join(clonePath, '.git'));
  return gitState === 'DIRECTORY' || gitState === 'FILE' ? 'YES' : gitState === 'MISSING' ? 'NO' : 'UNKNOWN';
}
function safeOutput(key, value) {
  process.stdout.write(key + '=' + String(value) + '\n');
}

try {
  const report = inspectReport();
  const graphRoots = [
    scanForGraph(projectRoot),
    scanForGraph(path.join(downloads, 'VQC-local-reports'))
  ];
  const p8Candidates = [path.join(projectRoot, 'vqc-football-analytics'), path.join(downloads, 'vqc-football-analytics')];
  const v73Candidates = [path.join(projectRoot, 'VQC-7.2.1-GitHub'), path.join(downloads, 'VQC-7.2.1-GitHub')];
  const p8Clone = locateDirectory([path.join(projectRoot, 'vqc-football-analytics'), path.join(downloads, 'vqc-football-analytics')]);
  const v73Clone = locateDirectory([path.join(projectRoot, 'VQC-7.2.1-GitHub'), path.join(downloads, 'VQC-7.2.1-GitHub')]);
  const superpowersPaths = [p8Clone, v73Clone].map((clone) => clone.target
    ? statState(path.join(clone.target, 'docs', 'superpowers'))
    : clone.state === 'NO' ? 'MISSING' : 'UNKNOWN');
  const superpowers = superpowersPaths.includes('DIRECTORY') ? 'YES'
    : superpowersPaths.every((state) => state === 'MISSING') ? 'NO' : 'UNKNOWN';
  const rootsScanned = graphRoots.filter((item) => item.state === 'SCANNED').length;
  const rootsDenied = graphRoots.filter((item) => item.state === 'ACCESS_DENIED').length + graphRoots.reduce((sum, item) => sum + item.denied, 0);

  safeOutput('VQC_LOCAL_AUDIT_V1', 'START');
  safeOutput('REPORT_STATE', report.state);
  safeOutput('REPORT_ROWS', report.rows);
  safeOutput('REPORT_STATUS_COLUMN', report.hasStatus ? 'YES' : 'NO');
  safeOutput('REPORT_IDENTICAL', report.identical);
  safeOutput('REPORT_PENDING', report.pending);
  safeOutput('REPORT_FAILURES', report.failures);
  safeOutput('REPORT_REMOVALS', report.removals);
  safeOutput('REPORT_UNKNOWN_STATUS', report.unknown);
  safeOutput('P8_CLONE_PRESENT', p8Clone.state);
  safeOutput('P8_GIT_METADATA', gitMarker(p8Clone));
  safeOutput('V73_CLONE_PRESENT', v73Clone.state);
  safeOutput('V73_GIT_METADATA', gitMarker(v73Clone));
  safeOutput('SUPERPOWERS_DOCS_PRESENT', superpowers);
  safeOutput('GRAPH_SEARCH_ROOTS_SCANNED', rootsScanned);
  safeOutput('GRAPH_SEARCH_ROOTS_DENIED', rootsDenied);
  safeOutput('GRAPH_HTML_COUNT', graphRoots.reduce((sum, item) => sum + item.count, 0));
  safeOutput('GRAPH_SEARCH_LIMIT_REACHED', graphRoots.some((item) => item.limited) ? 'YES' : 'NO');
  safeOutput('VQC_LOCAL_AUDIT_COMPLETE', 'YES');
} catch (_) {
  safeOutput('VQC_LOCAL_AUDIT_COMPLETE', 'ERROR');
  process.exitCode = 0;
}
