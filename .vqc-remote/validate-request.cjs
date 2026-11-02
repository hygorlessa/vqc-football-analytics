'use strict';
// VQC remote-control contract: no arbitrary shell commands or environment inspection.
const fs = require('node:fs');
const path = require('node:path');

const requestPath = path.join(__dirname, 'request.json');
const raw = fs.readFileSync(requestPath, 'utf8');
const request = JSON.parse(raw);

const allowedTasks = new Set(['health', 'local-audit', 'lint', 'verify', 'build', 'core']);
const allowedKeys = new Set(['version', 'request_id', 'task', 'source_sha']);
const keys = Object.keys(request);

if (keys.some((key) => !allowedKeys.has(key)) || keys.length !== allowedKeys.size) {
  throw new Error('VQC_REMOTE_REQUEST_SCHEMA_REJECTED');
}
if (request.version !== 1) {
  throw new Error('VQC_REMOTE_REQUEST_VERSION_REJECTED');
}
if (typeof request.request_id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,48}$/.test(request.request_id)) {
  throw new Error('VQC_REMOTE_REQUEST_ID_REJECTED');
}
if (!allowedTasks.has(request.task)) {
  throw new Error('VQC_REMOTE_TASK_NOT_ALLOWLISTED');
}
if (request.task === 'health' || request.task === 'local-audit') {
  if (request.source_sha !== null) {
    throw new Error('VQC_REMOTE_HEALTH_REQUIRES_NULL_SHA');
  }
} else if (typeof request.source_sha !== 'string' ||
           !/^[a-f0-9]{40}$/.test(request.source_sha)) {
  throw new Error('VQC_REMOTE_SOURCE_SHA_REJECTED');
}
// Explicit source allowlist for the current reviewed development snapshot.
// Add future hashes only after code review; the request JSON alone cannot approve code.
const approvedSourceShas = new Set([
  '3a29f8146434c2d31596883b0ed6e54ec5a81a02',
  '6f3b13f1d75842483d88b7ac29c4903ac139af26',
  '23b8ddf7d004c2bbaf58ef7b2ed5bad4225587b1',
  '21302006d90eb18d8abeb7d33ba0e7d19bea68f3'
]);
if (request.task !== 'health' && request.task !== 'local-audit' && !approvedSourceShas.has(request.source_sha)) {
  throw new Error('VQC_REMOTE_SOURCE_NOT_APPROVED');
}
if (!process.env.GITHUB_OUTPUT) {
  throw new Error('VQC_REMOTE_GITHUB_OUTPUT_UNAVAILABLE');
}
fs.appendFileSync(process.env.GITHUB_OUTPUT,
  'task=' + request.task + '\n' +
  'source_sha=' + (request.source_sha || '') + '\n',
  {encoding:'utf8'});
console.log('VQC_REMOTE_REQUEST_OK ' + JSON.stringify(request));
