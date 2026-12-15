import { BuilderOutput, createBuilder } from '@angular-devkit/architect';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'path';
import { computeImportFile } from './import';
import { processTagLibs } from './tag-libraries';
import type { GenExportsOptions, Tag } from './types';

// This is an Angular builder
// cf https://angular.dev/tools/cli/cli-builder#creating-a-builder

const tsExtensionRegex = /\.m?ts$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const describeDifferences = (expected: Record<string, unknown>, actual: Record<string, unknown>) => {
  const differences: string[] = [];
  for (const key of Object.keys(expected)) {
    if (!Object.hasOwn(actual, key)) {
      differences.push(`missing: ${key}`);
    } else if (JSON.stringify(expected[key]) !== JSON.stringify(actual[key])) {
      differences.push(`different: ${key}`);
    }
  }
  for (const key of Object.keys(actual)) {
    if (!Object.hasOwn(expected, key)) {
      differences.push(`stale: ${key}`);
    }
  }
  return differences;
};

export default createBuilder(
  (
    { tagLibraries, packageJson, exportsPrefix = './tags/', tagLibrary, checkPackageJson = false }: GenExportsOptions,
    context
  ): BuilderOutput => {
    const packageJsonPath = resolve(context.workspaceRoot, packageJson);
    const destinationDir = dirname(packageJsonPath);
    const tagLibraryPath = tagLibrary ? resolve(context.workspaceRoot, tagLibrary) : undefined;
    const updateCommand = `ng run ${context.target ? `${context.target.project}:${context.target.target}` : '<project>:<target>'}`;

    const computeExports = () => {
      const managed: Record<string, string | { default: string }> = {};
      const tags: Tag[] = [];
      const tagLibs = processTagLibs(tagLibraries, context.workspaceRoot);
      for (const item of tagLibs.values()) {
        if (!item.library || !isAbsolute(item.library)) {
          throw new Error(
            `Tag '${item.tag}' comes from the npm package library '${item.library}': a package cannot export a file it does not own, only local tag libraries are supported.`
          );
        }
        let file = computeImportFile(destinationDir, item.library, item.importFile);
        if (!tsExtensionRegex.test(file)) {
          file += '.ts';
        }
        if (file.startsWith('../') || isAbsolute(file)) {
          throw new Error(
            `The file '${file}' of tag '${item.tag}' (library '${item.library}') is outside of the directory of '${packageJson}'.`
          );
        }
        if (!existsSync(resolve(destinationDir, file))) {
          throw new Error(
            `The file '${file}' of tag '${item.tag}' (library '${item.library}') does not exist (relative to '${destinationDir}').`
          );
        }
        managed[`${exportsPrefix}${item.tag}`] = file.startsWith('./') ? file : `./${file}`;
        tags.push({ tag: item.tag, importName: item.importName, importFile: `./${item.tag}` });
      }
      if (tagLibraryPath) {
        const key = `${exportsPrefix}${basename(tagLibraryPath)}`;
        if (Object.hasOwn(managed, key)) {
          throw new Error(
            `The tag library export '${key}' conflicts with the export of the tag '${basename(tagLibraryPath)}'.`
          );
        }
        const file = relative(destinationDir, tagLibraryPath).replace(/\\/g, '/');
        if (file.startsWith('../') || isAbsolute(file)) {
          throw new Error(`The tagLibrary '${tagLibrary}' is outside of the directory of '${packageJson}'.`);
        }
        managed[key] = { default: `./${file}` };
      }
      return { managed, tags };
    };

    const computePackageJson = (managed: Record<string, string | { default: string }>) => {
      const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf-8'));
      const currentExports = pkg.exports;
      if (currentExports !== undefined && !isPlainObject(currentExports)) {
        throw new Error(`The "exports" field of '${packageJson}' must be an object.`);
      }
      const entries = Object.entries(currentExports ?? {});
      if (entries.length > 0 && entries.every(([key]) => !key.startsWith('.'))) {
        throw new Error(`The "exports" field of '${packageJson}' only contains conditions and no subpath.`);
      }
      const sortedManaged = Object.entries(managed).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const isManaged = (key: string) => key.startsWith(exportsPrefix);
      const firstManaged = entries.findIndex(([key]) => isManaged(key));
      const result: [string, unknown][] = [];
      entries.forEach(([key, value], index) => {
        if (index === firstManaged) {
          result.push(...sortedManaged);
        }
        if (!isManaged(key)) {
          result.push([key, value]);
        }
      });
      if (firstManaged < 0) {
        result.push(...sortedManaged);
      }
      const newExports = Object.fromEntries(result);
      const newPkg = { ...pkg, exports: newExports };
      return {
        content: `${JSON.stringify(newPkg, null, 2)}\n`,
        differences: describeDifferences(newExports, currentExports ?? {})
      };
    };

    try {
      context.reportRunning();
      if (!exportsPrefix.startsWith('./') || !exportsPrefix.endsWith('/')) {
        throw new Error(
          `Invalid exportsPrefix ${JSON.stringify(exportsPrefix)}: it must start with "./" and end with "/".`
        );
      }
      const { managed, tags } = computeExports();
      const count = tags.length;
      const { content, differences } = computePackageJson(managed);
      if (checkPackageJson) {
        if (differences.length > 0) {
          throw new Error(
            `'${packageJson}' is not up to date:\n${differences.map((p) => `  - ${p}`).join('\n')}\nRun "${updateCommand}" to update.`
          );
        }
        context.logger.info(`Checked ${count} exports in '${packageJsonPath}'.`);
        return { success: true };
      }
      writeFileSync(packageJsonPath, content);
      if (tagLibraryPath) {
        mkdirSync(dirname(tagLibraryPath), { recursive: true });
        writeFileSync(tagLibraryPath, `${JSON.stringify(tags, null, 2)}\n`);
      }
      context.logger.info(`Generated ${count} exports in '${packageJsonPath}'.`);
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
);
