'use strict';

// Exécuté sur le dist construit, de Node 14.18 à 24. Uniquement node:assert.
const assert = require('node:assert');
const sdk = require('@abecedaire/passerelle-sdk');
const webhooks = require('@abecedaire/passerelle-sdk/webhooks');
const pkg = require('../../package.json');

assert.strictEqual(typeof sdk.VERSION, 'string');
assert.strictEqual(sdk.VERSION, pkg.version);
assert.strictEqual(typeof webhooks, 'object');

const path = require('node:path');
const fs = require('node:fs');
const relay = require('../../webhooks/package.json');
const relayDir = path.join(__dirname, '../../webhooks');
for (const field of ['main', 'module', 'types']) {
  const target = path.resolve(relayDir, relay[field]);
  assert.ok(
    fs.existsSync(target),
    'webhooks/package.json: ' + field + ' introuvable (' + target + ')',
  );
}

console.log('smoke CJS OK (node ' + process.version + ')');
