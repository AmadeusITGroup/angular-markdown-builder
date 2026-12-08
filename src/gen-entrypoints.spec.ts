import { Architect } from '@angular-devkit/architect';
import { TestingArchitectHost } from '@angular-devkit/architect/testing';
import { schema } from '@angular-devkit/core';
import { promises as fs } from 'fs';
import { join, relative } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import genEntrypoints from './gen-entrypoints';
import { getDirectorySnapshot } from './test/test-utils';
import { GenEntryPointsOptions } from './types';

describe('gen-demo builder', () => {
  const testDir = join(__dirname, 'test');
  const tmpDir = join(testDir, 'tmp.gen');
  let architect: Architect;
  let architectHost: TestingArchitectHost;
  let destination: string;

  beforeEach(async () => {
    const registry = new schema.CoreSchemaRegistry();
    await fs.mkdir(tmpDir, { recursive: true });
    destination = await fs.mkdtemp(join(tmpDir, 'gen-demo-'));
    architectHost = new TestingArchitectHost(import.meta.dirname, testDir);
    architect = new Architect(architectHost, registry);
    architectHost.addBuilder('@design-factory/df-portal-common:gen-entrypoints', genEntrypoints);
  });

  afterEach(async () => {
    await fs.rm(destination, { recursive: true, force: true });
  });

  it('works', async () => {
    const run = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-entrypoints', {
      tagLibraries: ['./test/demo-list.json'],
      destination: relative(architectHost.workspaceRoot, destination)
    } satisfies GenEntryPointsOptions);
    const output = await run.result;
    await run.stop();
    expect(output.success, output.error).toBe(true);
    const files = getDirectorySnapshot(destination);
    expect(files).toMatchSnapshot();
  });

  it('does not generate ng-package.json files with skipNgPackage', async () => {
    const run = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-entrypoints', {
      tagLibraries: ['./test/demo-list.json'],
      destination: relative(architectHost.workspaceRoot, destination),
      skipNgPackage: true
    } satisfies GenEntryPointsOptions);
    const output = await run.result;
    await run.stop();
    expect(output.success, output.error).toBe(true);
    const files = Object.keys(getDirectorySnapshot(destination));
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((f) => f.endsWith('index.ts'))).toBe(true);
    expect(files.some((f) => f.endsWith('ng-package.json'))).toBe(false);
  });
});
