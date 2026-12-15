import { Architect } from '@angular-devkit/architect';
import { TestingArchitectHost } from '@angular-devkit/architect/testing';
import { schema } from '@angular-devkit/core';
import { promises as fs } from 'fs';
import { join, relative } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import genExports from './gen-exports';
import { GenExportsOptions } from './types';

describe('gen-exports builder', () => {
  const testDir = join(__dirname, 'test');
  let architect: Architect;
  let architectHost: TestingArchitectHost;
  let tmpDir: string;
  let packageJson: string;

  const initialPackage = {
    name: 'my-lib',
    version: '1.0.0',
    exports: {
      '.': './src/index.ts',
      './tags/stale': './stale.ts',
      './other': './other.ts'
    },
    sideEffects: false
  };

  const writePackage = (content: unknown) => fs.writeFile(packageJson, `${JSON.stringify(content, null, 2)}\n`);
  const readPackage = () => fs.readFile(packageJson, 'utf-8');

  let tagLibrary: string;
  let tagLibraryRel: string;

  const run = async (options: Partial<GenExportsOptions> = {}) => {
    const run = await architect.scheduleBuilder('@test:gen-exports', {
      tagLibraries: ['./test/demo-list.json'],
      packageJson: relative(architectHost.workspaceRoot, packageJson),
      ...options
    } satisfies GenExportsOptions);
    const output = await run.result;
    await run.stop();
    return output;
  };

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(join(testDir, 'tmp-exports-'));
    packageJson = join(testDir, `${relative(testDir, tmpDir)}.package.json`);
    tagLibrary = join(tmpDir, 'tags.json');
    tagLibraryRel = relative(import.meta.dirname, tagLibrary);
    await writePackage(initialPackage);
    architectHost = new TestingArchitectHost(import.meta.dirname, testDir);
    architect = new Architect(architectHost, new schema.CoreSchemaRegistry());
    architectHost.addBuilder('@test:gen-exports', genExports);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.rm(packageJson, { force: true });
  });

  it('generates managed keys, keeps unmanaged ones in place and replaces stale ones', async () => {
    const output = await run({ tagLibrary: tagLibraryRel });
    expect(output.success, output.error).toBe(true);
    const content = await readPackage();
    expect(content.replaceAll(relative(testDir, tmpDir), 'tmp')).toMatchSnapshot();
    expect(Object.keys(JSON.parse(content))).toEqual(['name', 'version', 'exports', 'sideEffects']);
    expect(Object.keys(JSON.parse(content).exports)).toEqual([
      '.',
      './tags/another-demo-tag',
      './tags/tags.json',
      './tags/test-demo-tag',
      './other'
    ]);
    expect(await fs.readFile(tagLibrary, 'utf-8')).toMatchSnapshot();
  });

  it('manages the export of the tag library file and creates its folder', async () => {
    const tagLibraryPath = relative(import.meta.dirname, join(tmpDir, 'sub', 'tags.json'));
    const output = await run({ tagLibrary: tagLibraryPath, exportsPrefix: `./${relative(testDir, tmpDir)}/sub/` });
    expect(output.success, output.error).toBe(true);
    const exports = JSON.parse(await readPackage()).exports;
    expect(exports[`./${relative(testDir, tmpDir)}/sub/tags.json`]).toEqual({
      default: `./${relative(testDir, tmpDir)}/sub/tags.json`
    });
    await fs.access(join(tmpDir, 'sub', 'tags.json'));
    expect(
      (
        await run({
          checkPackageJson: true,
          tagLibrary: tagLibraryPath,
          exportsPrefix: `./${relative(testDir, tmpDir)}/sub/`
        })
      ).success
    ).toBe(true);
  });

  it('is idempotent', async () => {
    await run();
    const before = await readPackage();
    const output = await run();
    expect(output.success, output.error).toBe(true);
    expect(await readPackage()).toBe(before);
  });

  it('checks package.json without writing or checking an outdated tag library', async () => {
    await run({ tagLibrary: tagLibraryRel });
    await fs.writeFile(tagLibrary, 'outdated');
    const before = await readPackage();
    const output = await run({ checkPackageJson: true, tagLibrary: tagLibraryRel });
    expect(output.success, output.error).toBe(true);
    expect(await readPackage()).toBe(before);
    expect(await fs.readFile(tagLibrary, 'utf-8')).toBe('outdated');
  });

  it('checks package.json when the tag library does not exist', async () => {
    await run({ tagLibrary: tagLibraryRel });
    await fs.rm(tagLibrary);
    const before = await readPackage();
    const output = await run({ checkPackageJson: true, tagLibrary: tagLibraryRel });
    expect(output.success, output.error).toBe(true);
    expect(await readPackage()).toBe(before);
    await expect(fs.access(tagLibrary)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('checks exports without imposing package.json formatting or key order', async () => {
    await run({ tagLibrary: tagLibraryRel });
    const pkg = JSON.parse(await readPackage());
    pkg.exports = Object.fromEntries(Object.entries(pkg.exports).reverse());
    const formatted = JSON.stringify(pkg);
    await fs.writeFile(packageJson, formatted);
    const output = await run({ checkPackageJson: true, tagLibrary: tagLibraryRel });
    expect(output.success, output.error).toBe(true);
    expect(await readPackage()).toBe(formatted);
  });

  it('checkPackageJson fails with the list of differences', async () => {
    const output = await run({ checkPackageJson: true, tagLibrary: tagLibraryRel });
    expect(output.success).toBe(false);
    expect(output.error).toContain('missing: ./tags/test-demo-tag');
    expect(output.error).toContain('missing: ./tags/tags.json');
    expect(output.error).toContain('stale: ./tags/stale');
    expect(output.error).toContain('Run "ng run');
    expect(JSON.parse(await readPackage())).toEqual(initialPackage);
    await expect(fs.access(tagLibrary)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('creates exports when absent and rejects non-object exports', async () => {
    await writePackage({ name: 'x' });
    expect((await run()).success).toBe(true);
    expect(Object.keys(JSON.parse(await readPackage()).exports)).toEqual([
      './tags/another-demo-tag',
      './tags/test-demo-tag'
    ]);
    await writePackage({ name: 'x', exports: './index.ts' });
    const output = await run();
    expect(output.success).toBe(false);
    expect(output.error).toContain('must be an object');
  });

  it('fails for npm package tag libraries', async () => {
    const output = await run({ tagLibraries: ['vitest/package.json'] });
    expect(output.success).toBe(false);
  });

  it('fails when a target file is missing', async () => {
    expect((await run()).success).toBe(true);
    const before = await readPackage();
    const lib = join(tmpDir, 'missing.json');
    await fs.writeFile(lib, JSON.stringify([{ tag: 'nope', importFile: './nope' }]));
    const output = await run({ tagLibraries: [lib] });
    expect(output.success).toBe(false);
    expect(output.error).toContain("tag 'nope'");
    expect(await readPackage()).toBe(before);
  });

  it('fails for an invalid exportsPrefix', async () => {
    const output = await run({ exportsPrefix: 'tags' });
    expect(output.success).toBe(false);
    expect(output.error).toContain('exportsPrefix');
  });
});
