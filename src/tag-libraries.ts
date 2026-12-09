import { createRequire } from 'module';
import { join } from 'path';
import { isLocalImport } from './import';
import type { Tag, TagLibrary, TagLibraryRef } from './types';
import { parseJson, validateTagLibrary } from './validate';
import { watchManager, wrapFn } from './watch-manager';

export interface TagWithLibrary extends Tag {
  library?: string;
}

export type MergedTagLibs = Map<string, TagWithLibrary>;

const addLibrary = (tags: MergedTagLibs, libraryContent: TagLibrary, library?: string) => {
  for (const tag of libraryContent) {
    const existingTag = tags.get(tag.tag);
    if (existingTag) {
      console.warn(`Duplicate tag found: ${tag.tag} both in ${existingTag.library} and ${library}`);
      continue;
    }
    tags.set(tag.tag, {
      library,
      tag: tag.tag,
      importName: tag.importName,
      importFile: tag.importFile
    });
  }
};

export const processTagLibs = wrapFn((libraries: TagLibraryRef[], workspaceRoot: string): MergedTagLibs => {
  const require = createRequire(join(workspaceRoot, 'angular.json'));
  const tags = new Map<string, Tag>();
  for (let library of libraries) {
    if (typeof library === 'string') {
      library = { importPath: library };
    }
    const libraryAbsolutePath = require.resolve(library.resolvedPath ?? library.importPath);
    const libraryContent = validateTagLibrary(
      parseJson(watchManager.readFileSync(libraryAbsolutePath), libraryAbsolutePath),
      libraryAbsolutePath
    );
    addLibrary(tags, libraryContent, isLocalImport(library.importPath) ? libraryAbsolutePath : library.importPath);
  }
  return tags;
});
