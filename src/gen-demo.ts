import { createRequire } from 'module';
import { mkdirSync, rmSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { basename } from 'path/posix';
import { createImport } from './import';
import { createReplacer } from './replace';
import type { DemoItem, DemoList, GenDemoOptions, Tag } from './types';
import { parseJson, validateDemoList } from './validate';
import { createWatchBuilder } from './watch-builder';
import { watchManager, wrapFn } from './watch-manager';

// Escapes a value for use inside a quoted ('...', "..." or `...`) TypeScript string literal
const escapeStringLiteral = (value: string) =>
  value
    .replace(/[\\'"`]/g, '\\$&')
    .replace(/\$\{/g, '\\${')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const replaceDemoPlaceholders = createReplacer([
  '/* SELECTOR */',
  '/* ID */',
  '/* TITLE */',
  '/* TAGNAME */',
  '/* FILE-IMPORTS */',
  '/* COMPONENT-IMPORTS */',
  '<!-- TAG -->',
  '/* FILES */',
  '/* MAIN-IMPORT */',
  '/* COMPONENT-NAME */'
]);

// This is an Angular builder
// cf https://angular.dev/tools/cli/cli-builder#creating-a-builder

export default createWatchBuilder(({ source, destination, template }: GenDemoOptions, context) => {
  const processDemo = wrapFn(
    (
      {
        tag,
        sourceFolder: inputSourceFolder,
        importName,
        importFile,
        importFileFromDemo = importFile,
        title,
        componentName
      }: DemoItem,
      demoComponentTemplate: string
    ): Tag => {
      const componentTag = `${tag}-wrapped`;
      const sourceFolder = inputSourceFolder
        ? resolve(relativePath, inputSourceFolder)
        : dirname(resolve(relativePath, importFile));
      const files = watchManager.globSync('**/*.{ts,html,css,scss}', sourceFolder);
      const tpl = replaceDemoPlaceholders(demoComponentTemplate, {
        '/* SELECTOR */': `selector: ${JSON.stringify(componentTag)},`,
        '/* ID */': componentTag,
        '/* TITLE */': escapeStringLiteral(title),
        '/* TAGNAME */': tag,
        '/* FILE-IMPORTS */': createImport('ImportDemoComponent', destination, source, {
          importName,
          importFile: importFileFromDemo
        }),
        '/* COMPONENT-IMPORTS */': `ImportDemoComponent, `,
        '<!-- TAG -->': `<${tag}></${tag}>`,
        '/* FILES */': files
          .map((file) =>
            JSON.stringify({
              name: basename(file),
              code: watchManager.readFileSync(join(sourceFolder, file))
            })
              .replace(/\u2028/g, '\\u2028')
              .replace(/\u2029/g, '\\u2029')
          )
          .join(','),
        '/* MAIN-IMPORT */': `${importName ? `name: ${JSON.stringify(importName)}, ` : ''}path: ${JSON.stringify(basename(importFile))}, tag: ${JSON.stringify(tag)}`,
        '/* COMPONENT-NAME */': escapeStringLiteral(componentName)
      });
      demoFiles++;
      watchManager.writeFileSync(`${destination}/${tag}.ts`, tpl);
      return {
        tag: componentTag,
        importFile: `./${tag}`,
        importName: 'DemoTemplateComponent'
      };
    }
  );

  const fullProcess = wrapFn(() => {
    const require = createRequire(join(context.workspaceRoot, 'angular.json'));
    const demoComponentTemplate = watchManager.readFileSync(require.resolve(template));
    const demoList: DemoList = validateDemoList(parseJson(watchManager.readFileSync(source), source), source);
    const demos = demoList.map((demoItem) => processDemo(demoItem, demoComponentTemplate));
    watchManager.writeFileSync(join(destination, 'components.json'), JSON.stringify(demos, null, 2));
  });

  let demoFiles = 0;
  source = resolve(context.workspaceRoot, source);
  destination = resolve(context.workspaceRoot, destination);
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  const relativePath = dirname(source);
  return () => {
    demoFiles = 0;
    context.reportRunning();
    fullProcess();
    context.logger.info(`Generated ${demoFiles} demo components in '${destination}'.`);
  };
});
