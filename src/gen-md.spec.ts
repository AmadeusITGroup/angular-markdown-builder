import { Architect } from '@angular-devkit/architect';
import { TestingArchitectHost } from '@angular-devkit/architect/testing';
import { schema } from '@angular-devkit/core';
import { promises as fs } from 'fs';
import { join, relative } from 'path';
import { firstValueFrom, skip } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import genMd from './gen-md';
import { diff, getDirectorySnapshot } from './test/test-utils';
import { GenMDOptions } from './types';
import { watchManager } from './watch-manager';

describe('gen-md builder', () => {
  const testDir = join(__dirname, 'test');
  const tmpDir = join(testDir, 'tmp.gen');
  let architect: Architect;
  let architectHost: TestingArchitectHost;
  let destination: string;

  beforeEach(async () => {
    const registry = new schema.CoreSchemaRegistry();
    await fs.mkdir(tmpDir, { recursive: true });
    destination = await fs.mkdtemp(join(tmpDir, 'gen-md-'));
    architectHost = new TestingArchitectHost(import.meta.dirname, testDir);
    architect = new Architect(architectHost, registry);
    architectHost.addBuilder('@design-factory/df-portal-common:gen-md', genMd);
  });

  afterEach(async () => {
    await fs.rm(destination, { recursive: true, force: true });
  });

  it('resolves included code relative to each markdown file and watches it', async () => {
    const source = join(destination, 'source');
    const output = join(destination, 'generated');
    await fs.mkdir(join(source, 'nested'), { recursive: true });
    await fs.writeFile(join(source, 'page.md'), '<source md-code src="./example.ts">');
    await fs.writeFile(join(source, 'example.ts'), 'const local = 1;');
    await fs.writeFile(join(source, 'nested', 'page.md'), '<source md-code src="../../shared.ts">');
    const shared = join(destination, 'shared.ts');
    await fs.writeFile(shared, 'const shared = 1;');

    const run = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-md', {
      source: relative(architectHost.workspaceRoot, source),
      destination: relative(architectHost.workspaceRoot, output),
      watch: true
    } satisfies GenMDOptions);
    try {
      const result = await run.result;
      expect(result.success, result.error).toBe(true);
      expect(await fs.readFile(join(output, 'page.component.ts'), 'utf8')).toContain('const local = 1;');
      expect(await fs.readFile(join(output, 'nested', 'page.component.ts'), 'utf8')).toContain('const shared = 1;');

      const update = firstValueFrom(run.output.pipe(skip(1)));
      await fs.writeFile(shared, 'const shared = 2;');
      const updatedResult = await update;
      expect(updatedResult.success, updatedResult.error).toBe(true);
      expect(await fs.readFile(join(output, 'nested', 'page.component.ts'), 'utf8')).toContain('const shared = 2;');
    } finally {
      await run.stop();
    }
  });

  const testCases: {
    name: string;
    options?: Partial<GenMDOptions>;
  }[] = [
    {
      name: 'works'
    },
    {
      name: 'works with front-matter type',
      options: {
        frontmatterType: {
          importFile: './test/metadataInterface',
          importName: 'MyFrontMatterMetadata'
        }
      }
    }
  ];

  for (const testCase of testCases) {
    it(testCase.name, async () => {
      const commonOptions: Partial<GenMDOptions> = {
        markedRenderer: `./${relative(architectHost.workspaceRoot, join(testDir, 'customRenderer'))}`,
        tagLibraries: [`./${relative(architectHost.workspaceRoot, join(testDir, 'components.json'))}`],
        ...testCase.options
      };
      const refOutput = join(destination, 'output-ref');
      const refRun = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-md', {
        ...commonOptions,
        source: './test/pages',
        destination: relative(architectHost.workspaceRoot, refOutput)
      } satisfies GenMDOptions);
      const refRunResult = await refRun.result;
      await refRun.stop();
      expect(refRunResult.success, refRunResult.error).toBe(true);
      const refFiles = getDirectorySnapshot(refOutput);
      expect(refFiles).toMatchSnapshot();

      const spyWriteFileSync = vi.spyOn(watchManager, 'writeFileSync');
      const spyReadFileSync = vi.spyOn(watchManager, 'readFileSync');
      const spyReaddirSync = vi.spyOn(watchManager, 'readdirSync');

      let step = 0;
      const watchSource = join(destination, 'source-watch');
      await fs.cp(join(testDir, 'pages'), watchSource, { recursive: true });
      const watchOutput = join(destination, 'output-watch');
      const tagLibPath = join(destination, 'components.json');
      await fs.writeFile(tagLibPath, '[]');
      const watchRun = await architect.scheduleBuilder('@design-factory/df-portal-common:gen-md', {
        ...commonOptions,
        source: relative(architectHost.workspaceRoot, watchSource),
        destination: relative(architectHost.workspaceRoot, watchOutput),
        tagLibraries: [...(commonOptions.tagLibraries ?? []), `./${relative(architectHost.workspaceRoot, tagLibPath)}`],
        watch: true
      } satisfies GenMDOptions);
      const watchRunResult = await watchRun.result;
      expect(watchRunResult.success, watchRunResult.error).toBe(true);
      const watchRunFiles = getDirectorySnapshot(watchOutput);
      expect(watchRunFiles).toEqual(refFiles); // first run should be identical to non-watch run

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // add a file
      await fs.writeFile(join(watchSource, 'newpage.md'), '# new page');
      const addFileResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(addFileResult.success, addFileResult.error).toBe(true);
      expect(spyReaddirSync).toHaveBeenCalledOnce();
      expect(spyReadFileSync).toHaveBeenCalledExactlyOnceWith(join(watchSource, 'newpage.md'));
      expect(spyWriteFileSync).toHaveBeenCalledTimes(2);
      const addFileFiles = getDirectorySnapshot(watchOutput);
      const addFileDiff = diff(refFiles, addFileFiles);
      expect(Object.keys(addFileDiff).sort()).toEqual(['index.ts', 'newpage.component.ts']);
      expect(addFileDiff).toMatchSnapshot();

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // modify a file
      await fs.writeFile(join(watchSource, 'newpage.md'), '# new page\n\nModified content');
      const modifyFileResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(modifyFileResult.success, modifyFileResult.error).toBe(true);
      expect(spyReaddirSync).not.toHaveBeenCalled();
      expect(spyReadFileSync).toHaveBeenCalledExactlyOnceWith(join(watchSource, 'newpage.md'));
      expect(spyWriteFileSync).toHaveBeenCalledTimes(1);
      const modifyFileFiles = getDirectorySnapshot(watchOutput);
      const modifyFileDiff = diff(addFileFiles, modifyFileFiles);
      expect(Object.keys(modifyFileDiff)).toEqual(['newpage.component.ts']);
      expect(modifyFileDiff).toMatchSnapshot();

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // re-write file without changes
      await fs.writeFile(join(watchSource, 'newpage.md'), '# new page\n\nModified content');
      const rewriteFileResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(rewriteFileResult.success, rewriteFileResult.error).toBe(true);
      expect(spyReaddirSync).not.toHaveBeenCalled();
      expect(spyReadFileSync).toHaveBeenCalledExactlyOnceWith(join(watchSource, 'newpage.md'));
      expect(spyWriteFileSync).not.toHaveBeenCalled();
      const rewriteFileFiles = getDirectorySnapshot(watchOutput);
      expect(rewriteFileFiles).toEqual(modifyFileFiles);

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // change the metadata of a file
      await fs.writeFile(join(watchSource, 'newpage.md'), '---\ntitle: New page\n---\n# new page\n\nModified content');
      const modifyFileMetadataResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(modifyFileMetadataResult.success, modifyFileMetadataResult.error).toBe(true);
      expect(spyReaddirSync).toHaveBeenCalledOnce();
      expect(spyReadFileSync).toHaveBeenCalledExactlyOnceWith(join(watchSource, 'newpage.md'));
      expect(spyWriteFileSync).toHaveBeenCalledTimes(1);
      const modifyFileMetadataFiles = getDirectorySnapshot(watchOutput);
      const modifyFileMetadataDiff = diff(modifyFileFiles, modifyFileMetadataFiles);
      expect(Object.keys(modifyFileMetadataDiff)).toEqual(['index.ts']);
      expect(modifyFileMetadataDiff).toMatchSnapshot();

      // use a component that is not in the built-in library (should result in an error)
      await fs.writeFile(join(watchSource, 'newpage.md'), '---\ntitle: New page\n---\n# new page\n\n<my-component />');
      const useUnknownComponentResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(useUnknownComponentResult.success).toBe(false);
      expect(useUnknownComponentResult.error).toBe("Unknown '<my-component>' element in route 'newpage'.");

      // add the component in the tag library
      await fs.writeFile(
        tagLibPath,
        JSON.stringify([{ tag: 'my-component', importFile: '@my-lib/my-import/path' }], null, 2)
      );
      const changeTagLibResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(changeTagLibResult.success, changeTagLibResult.error).toBe(true);
      const changeTagLibFiles = getDirectorySnapshot(watchOutput);
      const changeTagLibDiff = diff(modifyFileMetadataFiles, changeTagLibFiles);
      expect(Object.keys(changeTagLibDiff)).toEqual(['newpage.component.ts']);
      expect(changeTagLibDiff).toMatchSnapshot();

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // remove a file (going back to original state)
      await fs.rm(join(watchSource, 'newpage.md'));
      const removeFileResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(removeFileResult.success, removeFileResult.error).toBe(true);
      expect(spyReaddirSync).toHaveBeenCalledOnce();
      expect(spyReadFileSync).not.toHaveBeenCalled();
      expect(spyWriteFileSync).toHaveBeenCalledTimes(1);
      const removeFileFiles = getDirectorySnapshot(watchOutput);
      expect(removeFileFiles).toEqual(refFiles);

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // rename a folder
      await fs.rename(join(watchSource, 'subdirectory'), join(watchSource, 'subdirectory2'));
      const renameFolderResult = await firstValueFrom(watchRun.output.pipe(skip(++step)));
      expect(renameFolderResult.success, renameFolderResult.error).toBe(true);
      expect(spyReaddirSync).toHaveBeenCalledTimes(2);
      expect(spyReadFileSync).toHaveBeenCalledTimes(2);
      expect(spyWriteFileSync).toHaveBeenCalledTimes(4);
      const renameFolderFiles = getDirectorySnapshot(watchOutput);
      expect(renameFolderFiles['subdirectory2/index.ts']).toBe(refFiles['subdirectory/index.ts']);
      expect(renameFolderFiles['subdirectory2/subroute1.component.ts']).toBe(
        refFiles['subdirectory/subroute1.component.ts'].replace('subdirectory', 'subdirectory2')
      );
      expect(renameFolderFiles['subdirectory/index.ts']).toBeUndefined();
      expect(renameFolderFiles['subdirectory/subroute1.component.ts']).toBeUndefined();
      const renameFolderDiff = diff(refFiles, renameFolderFiles);
      delete renameFolderDiff['subdirectory/index.ts'];
      delete renameFolderDiff['subdirectory/subroute1.component.ts'];
      delete renameFolderDiff['subdirectory2/index.ts'];
      delete renameFolderDiff['subdirectory2/subroute1.component.ts'];
      expect(renameFolderDiff).toMatchSnapshot();

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      // rename the folder back to original state
      await fs.rename(join(watchSource, 'subdirectory2'), join(watchSource, 'subdirectory'));
      const renameBackFolderResult = await firstValueFrom(watchRun.output.pipe(skip(step + 1)));
      expect(renameBackFolderResult.success, renameBackFolderResult.error).toBe(true);
      expect(spyReaddirSync).toHaveBeenCalledTimes(2);
      expect(spyReadFileSync).toHaveBeenCalledTimes(2);
      expect(spyWriteFileSync).toHaveBeenCalledTimes(3);
      const renameBackFolderFiles = getDirectorySnapshot(watchOutput);
      expect(renameBackFolderFiles).toEqual(refFiles);

      spyWriteFileSync.mockClear();
      spyReadFileSync.mockClear();
      spyReaddirSync.mockClear();

      await watchRun.stop();
      // check that stopping does not change the output
      const afterStopFiles = getDirectorySnapshot(watchOutput);
      expect(afterStopFiles).toEqual(refFiles);
    });
  }
});
