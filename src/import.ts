import { dirname, relative, resolve, sep, isAbsolute, posix } from 'path';

const localImportRegex = /^\.\.?\//;
const backslashRegex = /\\/g;

export const isLocalImport = (importFile: string) => {
  return localImportRegex.test(importFile);
};

export const computeImportFile = (localFolder: string, sourceFile: string | undefined, importFile: string) => {
  let adaptedImportFile = importFile;
  if (sourceFile && isLocalImport(importFile)) {
    if (isAbsolute(sourceFile)) {
      const absolutePath = resolve(dirname(sourceFile), importFile);
      const relativePath = relative(localFolder, absolutePath);
      adaptedImportFile = sep === '\\' ? relativePath.replace(backslashRegex, '/') : relativePath;
    } else {
      adaptedImportFile = posix.join(posix.dirname(sourceFile), importFile);
    }
  }
  return adaptedImportFile;
};

export const createImport = (
  localImportName: string,
  localFolder: string,
  sourceFile: string | undefined,
  { importName, importFile }: { importName?: string; importFile: string }
) => {
  const adaptedImportFile = computeImportFile(localFolder, sourceFile, importFile);
  return `import ${importName ? `{ ${importName} as ${localImportName} }` : localImportName} from ${JSON.stringify(adaptedImportFile)};\n`;
};
