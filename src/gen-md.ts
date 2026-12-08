import { rmSync } from 'fs';
import matter from 'gray-matter';
import { join, resolve } from 'path';
import { generateComponent } from './gen-md-component';
import { MergedTagLibs, processTagLibs } from './tag-libraries';
import type { GenMDOptions } from './types';
import { createWatchBuilder } from './watch-builder';
import { watchManager, wrapFn } from './watch-manager';
import { createRequire } from 'module';
import { createImport } from './import';

const joinRoute = (currentRoute: string, routeName: string) =>
  currentRoute ? `${currentRoute}/${routeName}` : routeName;

const byNumber = (orderA: number | undefined | null, orderB: number | undefined | null) =>
  (typeof orderA == 'number' ? orderA : 0) - (typeof orderB == 'number' ? orderB : 0);

const getTitle = ({ title, path }: { title?: string; path: string }) =>
  title ? title : path[0].toUpperCase() + path.slice(1).replace(/-/g, ' ');

const byOrderThenTitleThenRoute = (
  a: { path: string; title?: string; order?: number },
  b: { path: string; title?: string; order?: number }
) => {
  const orderComparison = byNumber(a.order, b.order);
  if (orderComparison !== 0) {
    return orderComparison;
  }
  return getTitle(a).localeCompare(getTitle(b));
};

// This is an Angular builder
// cf https://angular.dev/tools/cli/cli-builder#creating-a-builder

export default createWatchBuilder(
  (
    {
      source: rootSourceFolder,
      destination: rootOutputFolder,
      tagLibraries: importFilesList,
      markedRenderer: markedRendererModule,
      frontmatterType
    }: GenMDOptions,
    context
  ) => {
    const angularJson = join(context.workspaceRoot, 'angular.json');
    const require = createRequire(angularJson);
    const markedRenderer = markedRendererModule ? require(markedRendererModule).default : undefined;
    if (markedRendererModule && typeof markedRenderer !== 'function') {
      throw new Error(`The module at '${markedRendererModule}' does not export a default class.`);
    }
    const processMd = wrapFn((currentRoute: string, path: string, tagLibs: MergedTagLibs, hasChildren: boolean) => {
      const sourceFolder = join(rootSourceFolder, currentRoute);
      const mdFileContent = watchManager.readFileSync(join(sourceFolder, `${path}.md`));
      const { data, content } = matter(mdFileContent);
      const hasComponent = !!content || !hasChildren;
      if (hasComponent) {
        componentFiles++;
        const outputFolder = join(rootOutputFolder, currentRoute);
        watchManager.writeFileSync(
          join(outputFolder, `${path}.component.ts`),
          generateComponent(
            content,
            joinRoute(currentRoute, path),
            sourceFolder,
            outputFolder,
            tagLibs,
            hasChildren,
            markedRenderer
          )
        );
      }
      return { metadata: (data as any) ?? {}, hasComponent };
    });

    const processFolder = wrapFn((currentRoute: string, tagLibs: MergedTagLibs) => {
      const outputFolder = join(rootOutputFolder, currentRoute);
      const folderContent = watchManager.readdirSync(join(rootSourceFolder, currentRoute));
      watchManager.mkdirSync(outputFolder);
      const routes = new Map<string, { hasMd: boolean; hasDirectory: boolean }>();
      let useData = false;
      for (const item of folderContent) {
        const name = item.name;
        const isDirectory = item.isDirectory();
        const isMdFile = item.isFile() && name.endsWith('.md');
        if (!isDirectory && !isMdFile) {
          continue;
        }
        const path = isDirectory ? name : name.substring(0, name.length - 3); // Remove .md extension
        let routeInfo = routes.get(path);
        if (!routeInfo) {
          routeInfo = { hasMd: false, hasDirectory: false };
          routes.set(path, routeInfo);
        }
        if (item.isDirectory()) {
          routeInfo.hasDirectory = true;
        } else if (item.isFile() && name.endsWith('.md')) {
          routeInfo.hasMd = true;
        }
      }
      let fileImports = '';
      let routesString = '';
      let counter = 0;
      const routesOutput: {
        title: string | undefined;
        order: number | undefined;
        path: string;
        data: any;
        contentCode: string;
      }[] = [];
      for (const [path, routeInfo] of routes) {
        let contentCode = '';
        const hasChildren = routeInfo.hasDirectory;
        const {
          metadata: { title, order, ...data },
          hasComponent
        } = routeInfo.hasMd
          ? processMd(currentRoute, path, tagLibs, hasChildren)
          : { metadata: {}, hasComponent: false };
        if (hasComponent) {
          contentCode = `loadComponent: async () => (await import(${JSON.stringify(`./${path}.component`)})).default`;
        }
        if (hasChildren) {
          processFolder(joinRoute(currentRoute, path), tagLibs);
          const importName = `route${counter++}`;
          fileImports += `import ${importName} from ${JSON.stringify(`./${path}`)};\n`;
          contentCode += `${contentCode ? ',\n    ' : ''}children: ${importName}`;
        }
        routesOutput.push({
          title,
          order,
          path,
          data,
          contentCode
        });
      }
      if (routesOutput.length > 0) {
        routesOutput.sort(byOrderThenTitleThenRoute);
        routesString = `{ path: '', pathMatch: 'full', redirectTo: ${JSON.stringify(routesOutput[0].path)} },\n  ${routesOutput
          .map(({ title, path, data, contentCode }) => {
            const stringifiedData = data ? JSON.stringify(data, null, 2) : '{}';
            const hasData = stringifiedData !== '{}';
            if (hasData) {
              useData = true;
            }
            const dataString = hasData
              ? `    data: ${stringifiedData.replace(/\n/g, '\n    ')}${frontmatterType ? ' satisfies Partial<FrontmatterType>' : ''},\n`
              : '';
            const titleString = title ? `    title: ${JSON.stringify(title)},\n` : '';
            return `{\n    path: ${JSON.stringify(path)},\n${titleString}${dataString}    ${contentCode}\n  }`;
          })
          .join(',\n  ')}`;
      }
      watchManager.writeFileSync(
        join(outputFolder, 'index.ts'),
        `${frontmatterType && useData ? createImport('FrontmatterType', outputFolder, angularJson, frontmatterType) : ''}import { Route } from '@angular/router';\n${fileImports}\nexport default [${routesString}] satisfies Route[];\n`
      );
      routeFiles++;
    });

    const fullProcess = wrapFn(() => {
      try {
        watchManager.watchRecursively(rootSourceFolder);
        const tagLibs = processTagLibs(importFilesList ?? [], context.workspaceRoot);
        processFolder('', tagLibs);
      } catch (error) {
        context.logger.error(`Error during processing: ${(error as any).message ?? error}`);
        throw error;
      }
    });

    let routeFiles = 0;
    let componentFiles = 0;
    rootSourceFolder = resolve(context.workspaceRoot, rootSourceFolder);
    rootOutputFolder = resolve(context.workspaceRoot, rootOutputFolder);
    rmSync(rootOutputFolder, { recursive: true, force: true });

    return () => {
      routeFiles = 0;
      componentFiles = 0;
      fullProcess();
      context.logger.info(
        `Generated ${componentFiles} components and ${routeFiles} route files in '${rootOutputFolder}'.`
      );
    };
  }
);
