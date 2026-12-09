import { Architect } from '@angular-devkit/architect';
import { TestingArchitectHost } from '@angular-devkit/architect/testing';
import { logging, schema } from '@angular-devkit/core';
import { promises as fs } from 'fs';
import { join, relative } from 'path';
import { firstValueFrom, skip } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import genDemo from './gen-demo';
import { diff, getDirectorySnapshot } from './test/test-utils';
import { GenDemoOptions } from './types';
import { watchManager } from './watch-manager';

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
    architectHost.addBuilder('@design-factory/df-portal-common:gen-demo', genDemo);
  });

  afterEach(async () => {
    await fs.rm(destination, { recursive: true, force: true });
  });

  it('inserts values literally and escapes string literals', async () => {
    const source = join(destination, 'source');
    await fs.mkdir(join(source, 'demos', 'special'), { recursive: true });
    await fs.cp(join(testDir, 'demos', 'demo.template.ts'), join(source, 'demos', 'demo.template.ts'));
    await fs.writeFile(
      join(source, 'demos', 'special', 'special.component.ts'),
      "export default class A {} // $& $$ $' $`\n"
    );
    await fs.writeFile(
      join(source, 'demo-list.json'),
      JSON.stringify([
        {
          tag: 'special-tag',
          importFile: './demos/special/special.component.ts',
          title: "It's $& a \\ title",
          componentName: "Comp $$ 'x'"
        }
      ])
    );
    const output = join(destination, 'output');
    const run = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-demo', {
      source: relative(architectHost.workspaceRoot, join(source, 'demo-list.json')),
      destination: relative(architectHost.workspaceRoot, output),
      template: `./${relative(architectHost.workspaceRoot, join(source, 'demos', 'demo.template.ts'))}`
    } satisfies GenDemoOptions);
    const result = await run.result;
    await run.stop();
    expect(result.success, result.error).toBe(true);
    const generated = await fs.readFile(join(output, 'special-tag.ts'), 'utf8');
    expect(generated).toContain(String.raw`input('It\'s $& a \\ title')`);
    expect(generated).toContain(String.raw`componentName = 'Comp $$ \'x\'';`);
    expect(generated).toContain(JSON.stringify("export default class A {} // $& $$ $' $`\n"));
  });

  it('does not replace placeholders found in inserted values', async () => {
    const source = join(destination, 'source');
    await fs.mkdir(join(source, 'demos', 'special'), { recursive: true });
    await fs.cp(join(testDir, 'demos', 'demo.template.ts'), join(source, 'demos', 'demo.template.ts'));
    const demoCode = 'export default class A {} // /* COMPONENT-NAME */ /* MAIN-IMPORT */\n';
    await fs.writeFile(join(source, 'demos', 'special', 'special.component.ts'), demoCode);
    await fs.writeFile(
      join(source, 'demo-list.json'),
      JSON.stringify([
        {
          tag: 'special-tag',
          importFile: './demos/special/special.component.ts',
          title: '/* FILES */',
          componentName: 'RealName'
        }
      ])
    );
    const output = join(destination, 'output');
    const run = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-demo', {
      source: relative(architectHost.workspaceRoot, join(source, 'demo-list.json')),
      destination: relative(architectHost.workspaceRoot, output),
      template: `./${relative(architectHost.workspaceRoot, join(source, 'demos', 'demo.template.ts'))}`
    } satisfies GenDemoOptions);
    const result = await run.result;
    await run.stop();
    expect(result.success, result.error).toBe(true);
    const generated = await fs.readFile(join(output, 'special-tag.ts'), 'utf8');
    expect(generated).toContain(`componentName = 'RealName';`);
    expect(generated).toContain(JSON.stringify(demoCode));
    expect(generated).toContain(`input('/* FILES */')`);
  });

  it('works', async () => {
    const source = join(destination, 'source');
    await fs.mkdir(source);
    await fs.cp(join(testDir, 'demos'), join(source, 'demos'), { recursive: true });
    await fs.cp(join(testDir, 'demo-list.json'), join(source, 'demo-list.json'), { recursive: true });

    const refOutput = join(destination, 'output-ref');
    const refRun = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-demo', {
      source: relative(architectHost.workspaceRoot, join(source, 'demo-list.json')),
      destination: relative(architectHost.workspaceRoot, refOutput),
      template: `./${relative(architectHost.workspaceRoot, join(source, 'demos', 'demo.template.ts'))}`
    } satisfies GenDemoOptions);
    const output = await refRun.result;
    await refRun.stop();
    expect(output.success, output.error).toBe(true);
    const refFiles = getDirectorySnapshot(refOutput);
    expect(refFiles).toMatchSnapshot();

    const spyGlobSync = vi.spyOn(watchManager, 'globSync');
    const spyReadFileSync = vi.spyOn(watchManager, 'readFileSync');
    const spyWriteFileSync = vi.spyOn(watchManager, 'writeFileSync');

    let step = 0;
    const watchOutput = join(destination, 'output-watch');
    const watchRun = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-demo', {
      source: relative(architectHost.workspaceRoot, join(source, 'demo-list.json')),
      destination: relative(architectHost.workspaceRoot, watchOutput),
      template: `./${relative(architectHost.workspaceRoot, join(source, 'demos', 'demo.template.ts'))}`,
      watch: true
    } satisfies GenDemoOptions);
    const watchRunResult = await watchRun.result;
    expect(watchRunResult.success, watchRunResult.error).toBe(true);
    const watchRunFiles = getDirectorySnapshot(watchOutput);
    expect(watchRunFiles).toEqual(refFiles); // first run should be identical to non-watch run

    spyGlobSync.mockClear();
    spyReadFileSync.mockClear();
    spyWriteFileSync.mockClear();

    // change source file:
    await fs.writeFile(join(source, 'demos', 'another-demo', 'anotherdemo.component.ts'), '// modified source code');
    const changeSourceResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
    expect(changeSourceResult.success, changeSourceResult.error).toBe(true);
    expect(spyGlobSync).toHaveBeenCalledTimes(1);
    expect(spyReadFileSync).toHaveBeenCalledTimes(3);
    expect(spyWriteFileSync).toHaveBeenCalledTimes(1);
    const changeSourceFiles = getDirectorySnapshot(watchOutput);
    const changeSourceDiff = diff(watchRunFiles, changeSourceFiles);
    expect(Object.keys(changeSourceDiff)).toEqual(['another-demo-tag.ts']);
    expect(changeSourceDiff).toMatchSnapshot();

    spyGlobSync.mockClear();
    spyReadFileSync.mockClear();
    spyWriteFileSync.mockClear();

    // add ignored file:
    await fs.writeFile(join(source, 'demos', 'another-demo', 'ignored-file.log'), 'This file should be ignored');
    // this change should not even trigger a re-build
    await new Promise((r) => setTimeout(r, 500));
    expect(spyGlobSync).not.toHaveBeenCalled();
    expect(spyReadFileSync).not.toHaveBeenCalled();
    expect(spyWriteFileSync).not.toHaveBeenCalled();
    const addIgnoredFileFiles = getDirectorySnapshot(watchOutput);
    expect(addIgnoredFileFiles).toEqual(changeSourceFiles);

    spyGlobSync.mockClear();
    spyReadFileSync.mockClear();
    spyWriteFileSync.mockClear();

    // add source file:
    await fs.writeFile(join(source, 'demos', 'another-demo', 'another-file.ts'), '// new file');
    const addSourceResult = await firstValueFrom(watchRun.output.pipe(skip(step + 1)));
    expect(addSourceResult.success, addSourceResult.error).toBe(true);
    expect(spyGlobSync).toHaveBeenCalledTimes(1);
    expect(spyReadFileSync).toHaveBeenCalledTimes(4);
    expect(spyWriteFileSync).toHaveBeenCalledTimes(1);
    const addSourceFiles = getDirectorySnapshot(watchOutput);
    const addSourceDiff = diff(changeSourceFiles, addSourceFiles);
    expect(Object.keys(addSourceDiff)).toEqual(['another-demo-tag.ts']);
    expect(addSourceDiff).toMatchSnapshot();

    await watchRun.stop();
    // check that stopping does not change the output
    const afterStopFiles = getDirectorySnapshot(watchOutput);
    expect(afterStopFiles).toEqual(addSourceFiles);
  });

  it('reports demo list validation errors in watch mode and recovers once fixed', async () => {
    const source = join(destination, 'source');
    await fs.mkdir(source);
    await fs.cp(join(testDir, 'demos'), join(source, 'demos'), { recursive: true });
    const demoListPath = join(source, 'demo-list.json');
    const validContent = await fs.readFile(join(testDir, 'demo-list.json'), 'utf-8');
    const demoList = JSON.parse(validContent);
    await fs.writeFile(demoListPath, JSON.stringify([{ ...demoList[0], title: undefined, tag: 3 }]));
    const logger = new logging.Logger('test');
    const loggedErrors: string[] = [];
    logger.subscribe((entry) => {
      if (entry.level === 'error') {
        loggedErrors.push(entry.message);
      }
    });

    const watchRun = await architect.scheduleBuilder(
      '@design-factory/df-portal-common:gen-demo',
      {
        source: relative(architectHost.workspaceRoot, demoListPath),
        destination: relative(architectHost.workspaceRoot, join(destination, 'output')),
        template: `./${relative(architectHost.workspaceRoot, join(source, 'demos', 'demo.template.ts'))}`,
        watch: true
      } satisfies GenDemoOptions,
      { logger }
    );
    const firstResult = await watchRun.result;
    expect(firstResult.success).toBe(false);
    expect(loggedErrors).toHaveLength(1);
    expect(loggedErrors[0]).toBe(firstResult.error);
    expect(firstResult.error).toContain('Invalid demo list in');
    expect(firstResult.error).toContain('missing required property "title"');
    expect(firstResult.error).toContain('must be of type string but found number');

    await fs.writeFile(demoListPath, JSON.stringify([{ ...demoList[0], title: undefined }]));
    const secondResult = await firstValueFrom(watchRun.output.pipe(skip(1)));
    expect(secondResult.success).toBe(false);
    expect(secondResult.error).not.toContain('found number');
    expect(secondResult.error).toContain('missing required property "title"');
    expect(loggedErrors).toHaveLength(2);
    expect(loggedErrors[1]).toBe(secondResult.error);

    await fs.writeFile(demoListPath, validContent);
    const fixedResult = await firstValueFrom(watchRun.output.pipe(skip(2)));
    expect(fixedResult.success, fixedResult.error).toBe(true);
    expect(loggedErrors).toHaveLength(2); // nothing logged on success
    await watchRun.stop();
  });
});
