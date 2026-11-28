// Exécuté sur le dist construit, de Node 14.18 à 24. Uniquement node:assert.
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { VERSION } from '@abecedaire/passerelle-sdk';
import * as webhooks from '@abecedaire/passerelle-sdk/webhooks';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');

assert.strictEqual(typeof VERSION, 'string');
assert.strictEqual(VERSION, pkg.version);
assert.strictEqual(typeof webhooks, 'object');

console.log('smoke ESM OK (node ' + process.version + ')');
