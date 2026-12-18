import { rmSync } from 'fs';
import { join, resolve } from 'path';
import { computeImportFile } from './import';
import { processTagLibs, TagWithLibrary } from './tag-libraries';
import type { GenEntryPointsOptions, Tag } from './types';
import { createWatchBuilder } from './watch-builder';
import { watchManager, wrapFn } from './watch-manager';

// This is an Angular builder
// cf https://angular.dev/tools/cli/cli-builder#creating-a-builder

export default createWatchBuilder(({ tagLibraries, destination, skipNgPackage }: GenEntryPointsOptions, context) => {
  const processEntryPoint = wrapFn((item: TagWithLibrary): Tag => {
    const destinationFolder = join(destination, item.tag);
    watchManager.mkdirSync(destinationFolder);
    const entryFile = computeImportFile(destinationFolder, item.library, item.importFile);
    watchManager.writeFileSync(join(destinationFolder, 'index.ts'), `export * from ${JSON.stringify(entryFile)};`);
    if (!skipNgPackage) {
      watchManager.writeFileSync(
        join(destinationFolder, 'ng-package.json'),
        JSON.stringify({ lib: { entryFile: `${entryFile}.ts` } })
      );
    }
    entryPoints++;
    return { tag: item.tag, importName: item.importName, importFile: `./${item.tag}` };
  });

  const fullProcess = wrapFn(() => {
    const tags: { tag: string; importName?: string; importFile: string }[] = [];
    const tagLibs = processTagLibs(tagLibraries, context.workspaceRoot);
    for (const item of tagLibs.values()) {
      tags.push(processEntryPoint(item));
    }
    watchManager.mkdirSync(destination);
    watchManager.writeFileSync(join(destination, 'components.json'), JSON.stringify(tags, null, 2));
  });

  let entryPoints = 0;
  context.logger.warn('The gen-entrypoints builder is deprecated: use gen-exports instead.');
  destination = resolve(context.workspaceRoot, destination);
  rmSync(destination, { recursive: true, force: true });
  return () => {
    entryPoints = 0;
    context.reportRunning();
    fullProcess();
    context.logger.info(`Generated ${entryPoints} entrypoints in '${destination}'.`);
  };
});
