import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../../src/index';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('VERSION', () => {
  it('correspond à la version de package.json', () => {
    expect(VERSION).toBe(pkg.version);
  });
});
