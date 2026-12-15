# @amadeus-it-group/angular-markdown-builder

[![npm version](https://img.shields.io/npm/v/@amadeus-it-group/angular-markdown-builder.svg)](https://www.npmjs.com/package/@amadeus-it-group/angular-markdown-builder)
[![CI](https://github.com/AmadeusITGroup/angular-markdown-builder/actions/workflows/ci.yaml/badge.svg)](https://github.com/AmadeusITGroup/angular-markdown-builder/actions/workflows/ci.yaml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/AmadeusITGroup/angular-markdown-builder/blob/main/LICENSE)

This package provides Angular builders that are used in the Design Factory documentation portal and can help build other portals, especially those showcasing component libraries.

## Installation

```bash
npm install @amadeus-it-group/angular-markdown-builder
```

The package declares `@angular/common`, `@angular/core`, `@angular/router` and `@angular-devkit/architect` as peer dependencies. Generated components are standalone and use `RouterLink` / `RouterOutlet` from `@angular/router` when needed.

The `source` and `destination` paths are relative to the workspace root (the folder containing `angular.json`). Options that refer to modules, such as `template`, `markedRenderer` and tag libraries, are resolved from that root using Node.js: prefix local paths with `./` or `../`.

**Warning:** each builder deletes its entire `destination` folder at startup and regenerates it. Use a dedicated output folder that does not contain source or hand-written files (and consider adding it to `.gitignore`).

The package also ships JSON schemas in `dist/` for the builder options, demo lists and tag libraries.

## Markdown integration (`gen-md` builder)

The key feature of this package is to facilitate the use of markdown files in an Angular application. It provides a `gen-md` builder to generate Angular components and routes from markdown files and directories, allowing easy integration of documentation and other markdown content within an Angular project.

### Builder configuration

To use the `gen-md` builder, you need to specify the `source` directory containing your markdown files and the `destination` directory where the generated Angular components and routes will be placed. You can also specify tag libraries to enable custom tags in your markdown files. The expected format of these tag libraries is [described later](#tag-libraries). You can also specify a custom [marked](https://marked.js.org/) renderer if needed, as described [here](#custom-marked-renderer).

Here is an example configuration for the `gen-md` builder in your `angular.json` file:

```jsonc
{
  // ...
  "projects": {
    // ...
    "your-project": {
      // ...
      "architect": {
        // ...
        "generate-md": {
          "builder": "@amadeus-it-group/angular-markdown-builder:gen-md",
          "options": {
            // Path to the directory containing source markdown files:
            "source": "projects/your-project/src/pages",
            // Path to the directory that will contain
            // generated Angular components and routes:
            "destination": "projects/your-project/src/pages.gen",
            // Optional tag libraries to enable custom tags in markdown files:
            "tagLibraries": [
              // Your own tag libraries:
              "./projects/your-project/src/demo/demo-list.json",
              "./projects/your-project/src/demo.gen/components.json",
              // Design Factory common components from the df-portal-common package:
              "@design-factory/df-portal-common/tags/components.json"
            ],
            // Marked renderer to use (optional):
            "markedRenderer": "@design-factory/df-portal-common/markedRenderer",
            // Typescript type to validate Frontmatter metadata (optional):
            "frontmatterType": {
              "importName": "PageMetadata",
              "importFile": "./projects/your-project/pageMetadataType"
            }
          }
        }
      }
    }
  }
}
```

You can then run the builder using the Angular CLI:

```bash
ng run your-project:generate-md
```

If your source markdown directory has the following structure:

```
src/pages
├── overview.md
├── components.md
└── components
    ├── overview.md
    ├── button.md
    └── card.md
```

The builder will generate Angular components and routes in the specified destination directory, resulting in a structure like this:

```
src/pages.gen
├── index.ts
├── overview.component.ts
├── components.component.ts
└── components
    ├── index.ts
    ├── overview.component.ts
    ├── button.component.ts
    └── card.component.ts
```

Files named `index.ts` export the routes for their respective directories, which allows easy [integration with Angular Router](#integration-with-angular-router).

Only `.md` files and directories are processed, other files are ignored. Each generated component is a standalone component (exported as default, lazy-loaded with `loadComponent`) whose selector is `md-route-<route>` (with `/` replaced by `-`). Directories without a matching markdown file still produce child routes.

### Integration with Angular Router

The `gen-md` builder generates Angular components and routes based on the structure of your markdown files. You can integrate the generated routes into your Angular application's routing module.

Here is an example of how to include the generated routes in your `app.routes.ts` file:

```typescript
import { Routes } from '@angular/router';
// ...
import markdownRoutes from './pages.gen'; // import generated routes

export const routes: Routes = [
  {
    path: '',
    children: markdownRoutes
  }
];
```

### Frontmatter header

Markdown files can include a frontmatter header in YAML format to specify metadata such as title, image, description (and more). Those metadata are exposed as route data in the generated files.

```
---
title: 'My Page'
image: 'assets/img/overview/my-page.webp'
description: 'This is my page description.'
---

# My Page Content

This is the content of my page.
...
```

Frontmatter metadata can be validated during TypeScript compilation using a typescript type specified in the `frontmatterType` option of the `gen-md` builder configuration (as shown [above](#builder-configuration)). The generated route data will then include a `satisfies Partial<FrontmatterType>` clause to ensure that the metadata conforms to the specified `FrontmatterType` type. The specified type should not include the built-in `title` and `order` properties, which are not passed as route `data`: the `title` is included in the route definition at the same level as `data` (not inside), and the `order` property is used internally by the builder (as described [later](#routes-order-and-default-route)) and not exposed in routes.

### Directory markdown file

```
src/pages
├── components.md
└── components
    └── ...
```

If a markdown file has the same name (with the additional `.md` extension) as a directory next to it (such as `components` in the above example):

- if the Angular Router is correctly configured with [paramsInheritanceStrategy](https://angular.dev/api/router/RouterConfigOptions#paramsInheritanceStrategy) set to `'always'`, the metadata of the markdown file (frontmatter header) is automatically inherited by all child routes in that directory (as long as the route containing the metadata is included in the route tree):

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';
import { routes } from './app.routes';
// ...
export const appConfig: ApplicationConfig = {
  providers: [
    // ...
    provideRouter(
      routes,
      withRouterConfig({
        paramsInheritanceStrategy: 'always'
      })
    )
  ]
};
```

- the content of the markdown file is used for all routes in that directory. It is a kind of layout for all pages in that section. It is possible to manually include `<router-outlet />` in the markdown content, to control where the child routes will be rendered. If it is not included manually, the child routes will be rendered automatically at the end of the content.

If the matching markdown file has no content after its frontmatter, the route carries its metadata and children without generating a layout component.

### Routes order and default route

The order of routes is determined by the following rules:

- For each route with a matching Markdown file, `order` comes from that file's YAML frontmatter (for example, `order: 1`).
- Routes are sorted by numeric `order` (ascending); missing or non-numeric values count as `0`.
- For equal orders, routes are sorted by `title` if present, or by the file/directory name with its first letter capitalized and remaining hyphens replaced by spaces.

The default route for each non-empty directory is the first route according to that order: a redirect from the empty path to that route is generated in its `index.ts`. An empty directory produces an empty route array.

### Source code inclusion

Markdown files can include source code snippets from external files using the `<source md-code src="...">` custom tag.
The `src` path is resolved relative to the markdown file's directory. For example, `src/pages/overview.md` can use `<source md-code src="./example.ts">` to include `src/pages/example.ts`. Paths are independent of the generated component's destination.

The file is rendered as a code block with its extension as the language. The default renderer emits a `language-*` class but does not itself perform syntax highlighting; a custom renderer or client-side highlighter can provide it.

### Markdown content processing

The markdown is converted to HTML (with [marked](https://marked.js.org/)) and then rewritten into an Angular template:

- Angular special characters (`{`, `}`, `{{`, `}}` and `@`) in text are escaped, so they are displayed literally.
- Non-empty links (`<a href>`) that do not start with `http:` or `https:` are converted to Angular router links (`routerLink`), and a `#fragment` in the link is converted to the `fragment` input. This also applies to schemes such as `mailto:` and protocol-relative URLs; links with `{{` in their `href` are instead handled as attribute bindings. HTTP(S) links are left unchanged.
- Custom elements (tags containing a `-`) must be defined in a [tag library](#tag-libraries) (or be `<router-outlet>` in a route with children), otherwise the build fails with an `Unknown '<tag>' element` error. Their attributes are bound as Angular inputs with the string value (e.g. `<my-tag foo="bar">` is rendered as `<my-tag [foo]="..."/>`). HTML parsing lowercases attribute names, so use lowercase names in Markdown and expose matching lowercase aliases for case-sensitive Angular inputs (for example, alias `fooBar` as `foobar` and write `<my-tag foobar="bar">`).
- On other elements, attributes containing `{{` are converted to `[attr.name]` bindings.
- Attributes starting with `*`, `[`, `(` or `on` are forbidden and make the build fail.

These transformations are not a general-purpose HTML sanitizer. Only build markdown and renderer code from trusted sources.

### Tag libraries

A tag library is a JSON file that defines an array of custom tags that can be used in markdown files.

Each entry in the array has the following structure:

```jsonc
{
  "tag": "custom-tag-name",
  "importName": "AngularComponentName",
  "importFile": "./path/to/angular-component"
}
```

- `tag`: HTML tag of the component to be used in markdown files. This must match the selector of the Angular component (imported with `importFile` and `importName`).
- `importFile`: Path to import to get the Angular component. This path can be relative to the tag library file itself (i.e. starting with `./` or `../`) or otherwise it can refer to a npm package.
- `importName` _(optional)_: Name of the Angular component class to import from the file specified in `importFile`. If not defined, the default export will be used.

If the same `tag` is defined in several tag libraries, the first definition wins and a warning is displayed.

Each entry of the `tagLibraries` option (in `gen-md`, `gen-entrypoints` and `gen-exports`) can be either a string (the import path) or an object with the following properties:

- `importPath`: path of the tag library, relative to the workspace root (i.e. starting with `./` or `../`) or referring to a npm package. It is used in the generated code.
- `resolvedPath` _(optional)_: path used instead of `importPath` to read the tag library at build time. Useful when `importPath` cannot be resolved by node.js (for example a path alias defined in `tsconfig.json`).

```jsonc
"tagLibraries": [
  "./projects/your-project/src/demo/demo-list.json",
  { "importPath": "@alias/demo/components.json", "resolvedPath": "./projects/demo/components.json" }
]
```

### Custom marked renderer

By default, the `gen-md` builder uses the default [marked](https://marked.js.org/) renderer.
However, it is possible to specify a custom renderer with the `markedRenderer` option.
It should contain a path to a javascript module which is resolved by node.js, so it can be relative to the workspace root (i.e. starting with `./` or `../`) or can refer to a npm package.
The javascript module must be loadable with Node.js `require` and export (as a default export) a renderer class that provides [marked renderer methods](https://marked.js.org/using_pro#renderer).

Here is an example of a custom renderer that uses a specific Angular component to render titles:

```js
import { Renderer } from 'marked';

export const titleComponent = {
  importName: 'MyTitleComponent',
  importFile: 'my-angular-library'
};

export default class DFCustomRenderer extends Renderer {
  /** @type {(importInfo: { importName?: string; importFile: string; library?: string }) => void } */
  addAngularImport;
  /** @type {(syntax: string) => string} */
  useAngularSyntax;
  /** @type {(value: any) => string} */
  addAngularField;

  /**
   * @param {{
   *   addAngularImport: (importInfo: { importName?: string; importFile: string; library?: string }) => void,
   *   useAngularSyntax: (syntax: string) => string,
   *   addAngularField: (value: any) => string
   * }} config
   */
  constructor({ addAngularImport, useAngularSyntax, addAngularField }) {
    super();
    this.addAngularImport = addAngularImport;
    this.useAngularSyntax = useAngularSyntax;
    this.addAngularField = addAngularField;
  }

  /**
   * @override
   * @param {import("marked").Tokens.Heading} token
   * @returns {string}
   */
  heading(token) {
    this.addAngularImport(titleComponent);
    return this.useAngularSyntax(
      `<my-angular-tag [title]="${this.addAngularField(token.text)}" [level]="${token.depth}"/>`
    );
  }
}
```

The custom renderer class can use the following methods provided in the constructor:

- `addAngularImport(importInfo)`: This method can be used to add an Angular component import to the generated markdown component. `importInfo` has an `importFile` (and optional `importName`, as in tag libraries); when `importFile` is relative (starts with `./` or `../`), it is resolved relative to the `library` file if provided, or else kept as is (so relative to the generated component).
- `useAngularSyntax(syntax)`: This method can be used to include Angular syntax in the generated markdown component template. It allows to bypass the default escaping of Angular syntax in the markdown content.
- `addAngularField(value)`: This method can be used to store a value in a field of the generated markdown component and returns the field name (e.g., `f1`, `f2`), to be used in a property binding (e.g., `[title]="f1"`). It is the easiest way to pass any text (with quotes, newlines, etc.) to an Angular component, without having to escape it. The value must be JSON-serializable, and identical values share the same field.

## Demo wrapper generation (`gen-demo` builder)

The package also provides a `gen-demo` builder to generate demo wrapper components that can be used as tag libraries in markdown files (or directly in Angular components). Wrapper components are generated with a specified template and can display the demo component and its source code.

### Builder configuration

To use the `gen-demo` builder, you need to specify the `source` JSON file containing the list of demos, the `destination` directory where the generated demo wrapper components will be placed and the `template` file that will be used to generate each demo.

For example:

```jsonc
{
  // ...
  "projects": {
    // ...
    "your-project": {
      // ...
      "architect": {
        "generate-demo": {
          "builder": "@amadeus-it-group/angular-markdown-builder:gen-demo",
          "options": {
            // Path to the JSON file containing the list of demos:
            "source": "projects/your-project/src/demo/demo-list.json",
            // Path to the directory that will contain
            // generated demo wrapper components:
            "destination": "projects/your-project/src/demo.gen",
            // Path to the template file used to generate each demo
            // This path can be relative to the workspace root (i.e. starting with ./ or ../)
            // or otherwise it can refer to a npm package.
            // Here we use the template provided by the df-portal-common npm package:
            "template": "@design-factory/df-portal-common/demo.template.ts"
          }
        }
      }
    }
  }
}
```

Here is a sample template file (`demo.template.ts`) containing placeholders (`/* FILE-IMPORTS */`, `/* SELECTOR */`, `/* ID */`, `/* COMPONENT-IMPORTS */`, `<!-- TAG -->`, `/* TITLE */`, `/* TAGNAME */`, `/* FILES */`, `/* MAIN-IMPORT */`, `/* COMPONENT-NAME */`) that will be replaced by the builder for each demo:

```typescript
import { Component, input } from '@angular/core';
import { DemoComponent } from '@design-factory/df-portal-common/components/demo';
/* FILE-IMPORTS */

@Component({
  /* SELECTOR */
  imports: [/* COMPONENT-IMPORTS */ DemoComponent],
  host: {
    class: 'd-block mb-6 mt-9 position-relative df-demo-section'
  },
  template: `
    <df-portal-common-demo [title]="title()" [files]="files" [mainImport]="mainImport" [componentName]="componentName">
      <!-- TAG -->
    </df-portal-common-demo>
  `
})
export class DemoTemplateComponent {
  readonly title = input('/* TITLE */');
  readonly files = [/* FILES */];
  readonly mainImport: { name?: string; path: string; tag: string } = {/* MAIN-IMPORT */} as {
    name?: string;
    path: string;
    tag: string;
  };
  readonly componentName = '/* COMPONENT-NAME */';
}
```

The template must export the wrapper class as `DemoTemplateComponent`, the name recorded in the generated tag library. Every occurrence of each placeholder is replaced with the following values:

| Placeholder               | Replaced with                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/* FILE-IMPORTS */`      | An import statement for the demo component, aliased as `ImportDemoComponent` (based on `importName` and `importFileFromDemo`/`importFile`)          |
| `/* SELECTOR */`          | `selector: "<tag>-wrapped",` (the wrapped tag)                                                                                                      |
| `/* ID */`                | The wrapped tag (`<tag>-wrapped`)                                                                                                                   |
| `/* COMPONENT-IMPORTS */` | `ImportDemoComponent, `                                                                                                                             |
| `<!-- TAG -->`            | The original demo element (`<tag></tag>`)                                                                                                           |
| `/* TITLE */`             | The demo `title`                                                                                                                                    |
| `/* TAGNAME */`           | The original demo `tag`                                                                                                                             |
| `/* FILES */`             | A comma-separated list of `{ name, code }` objects for the `.ts`, `.html`, `.css` and `.scss` files of the demo source folder (base filenames only) |
| `/* MAIN-IMPORT */`       | The `name` (only if `importName` is set), `path` (basename of `importFile`) and `tag` properties of the original demo component                     |
| `/* COMPONENT-NAME */`    | The demo `componentName`                                                                                                                            |

Values are inserted literally (`$` sequences are not interpreted). `/* SELECTOR */`, `/* FILES */`, `/* MAIN-IMPORT */` and the import path in `/* FILE-IMPORTS */` are JSON-escaped. `/* TITLE */` and `/* COMPONENT-NAME */` are escaped to be safe inside a quoted string literal (`'...'`, `"..."` or a backtick template). `/* ID */`, `/* TAGNAME */` and `<!-- TAG -->` are inserted as-is, so the demo `tag` must be a valid tag name.

Then, you can run the builder using the Angular CLI:

```bash
ng run your-project:generate-demo
```

If your source `demo-list.json` file looks like this:

```jsonc
[
  {
    "tag": "df-demo-alert-basic",
    "importName": "NgbdAlertBasic",
    "importFile": "./alert-basic",
    "title": "Basic",
    "componentName": "Alert"
  }
]
```

The builder will generate a demo wrapper component in the specified destination directory, resulting in a structure like this:

```
src/demo.gen
├── components.json
└── df-demo-alert-basic.ts
```

The `demo-list.json` file can contain multiple entries, each defining a demo component to be wrapped.
Each entry has the following structure:

- `title`: Title of the demo.
- `tag`: HTML tag of the component to be shown in the demo. Must match the selector of the Angular component (imported with `importFile` and `importName`). The generated demo component will use this tag with the `-wrapped` suffix as its selector. So, in our example, the `df-demo-alert-basic` demo will be available in markdown as tag `df-demo-alert-basic-wrapped`.
- `importFile`: Import path for the Angular component. A relative path is interpreted relative to `demo-list.json`; its containing directory is also the default source folder.
- `importFileFromDemo` _(optional, only needed if you export your demo components through ng-packagr entry points; with `gen-exports`, wrappers can import demos relatively)_: Similar to `importFile`, and used instead of `importFile` if present. This is useful if the import to be used in the generated demo component (which may have to refer to an entrypoint that is generated later) is different from the `importFile` (that is usually relative to the `demo-list.json` file itself). It allows to use the same `demo-list.json` file both as the source input of the `gen-demo` builder and as a tag library input for the `gen-md`, `gen-exports` and/or `gen-entrypoints` builders.
- `sourceFolder` _(optional)_: The folder (relative to the `demo-list.json` file) where the source files are located. All `.ts`, `.html`, `.css` and `.scss` files it contains (recursively) are passed to the template as `FILES`. If not defined, the folder containing `importFile` will be used.
- `importName` _(optional)_: The name of the Angular component class to import from the file specified in `importFile` or `importFileFromDemo`. If not defined, the default export will be used.
- `componentName`: The name of the component the demo is showcasing.

### Integration with markdown files

The `components.json` file generated by the `gen-demo` builder can be used as a tag library in the `gen-md` builder configuration:

Run `gen-demo` before `gen-md` so that this tag library exists when markdown generation starts.

```jsonc
{
  // ...
  "projects": {
    // ...
    "your-project": {
      // ...
      "architect": {
        // ...
        "generate-md": {
          "builder": "@amadeus-it-group/angular-markdown-builder:gen-md",
          "options": {
            // ...
            "tagLibraries": [
              // ...
              "./projects/your-project/src/demo.gen/components.json"
            ]
          }
        }
      }
    }
  }
}
```

You can then include the generated demo wrapper components in your markdown files using their respective tags with the `-wrapped` suffix. In our example, to include the previous `df-demo-alert-basic` demo in a markdown file, you would use the following tag:

```markdown
<df-demo-alert-basic-wrapped></df-demo-alert-basic-wrapped>
```

The exact features of the wrapped components depend on the template file used to generate them.

Note: the `demo-list.json` file can also be used directly as a tag library in the `gen-md` builder configuration. In that case, you would use the original tag names (without the `-wrapped` suffix) in your markdown files, and you would only get the component (without the wrapper that allows to display the source code).

## Exports generation (`gen-exports` builder)

**Warning: in most cases, you will not need this builder. It is only useful to build an Angular library that exports a tag library.**

This package provides a `gen-exports` builder that maintains the `exports` field of a `package.json` file, with one entry point per tag of a tag library. It targets libraries built with `@angular/build:library`, where every key of `exports` whose target is a `.ts` file is bundled as its own entry point (and chunk boundary).

### Builder configuration

| Option             | Type              | Default     | Description                                                                                                               |
| ------------------ | ----------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `tagLibraries`     | `TagLibraryRef[]` | (required)  | Tag libraries to export. They must be local files (an npm package cannot export files it does not own).                   |
| `packageJson`      | `string`          | (required)  | Path (relative to the workspace root) of the `package.json` whose `exports` is managed.                                   |
| `exportsPrefix`    | `string`          | `"./tags/"` | Managed keys are `<exportsPrefix><tag>`. Must start with `./` and end with `/`.                                           |
| `tagLibrary`       | `string`          | (none)      | Optional path (relative to the workspace root) of a merged tag library to write, whose `importFile` values are `./<tag>`. |
| `checkPackageJson` | `boolean`         | `false`     | Do not write anything; fail if `package.json` is not up to date. The generated tag library file is not checked.           |

```jsonc
"generate-exports": {
  "builder": "@amadeus-it-group/angular-markdown-builder:gen-exports",
  "options": {
    "tagLibraries": ["./projects/your-project/src/demo.gen/components.json"],
    "packageJson": "projects/your-project/package.json",
    "tagLibrary": "projects/your-project/tags.json"
  }
}
```

```bash
ng run your-project:generate-exports
ng run your-project:generate-exports --check-package-json
```

Keys of `exports` that do not start with `exportsPrefix` are left untouched and in place. **Every key starting with `exportsPrefix` is fully owned by the builder**: stale keys are removed, and existing ones (even with custom conditions) are replaced. When `tagLibrary` is set, the builder also manages its export, `<exportsPrefix><file name of tagLibrary>` (e.g. `./tags/components.json`), with the value `{ "default": "./<path of tagLibrary relative to package.json>" }` (the tag library file must be inside the package folder, and its folder is created if needed). Managed keys are sorted alphabetically and inserted where the first previously managed key was (or at the end). The `package.json` file is always rewritten with its (possibly unchanged) content.

When using `tagLibrary`, configure the `@angular/build:library` build target to copy the generated file as an asset. Its output path must match the path in the `package.json` export. For the example above, add this to the build target options in `angular.json`:

```json
"assets": [
  {
    "glob": "tags.json",
    "input": "projects/your-project",
    "output": "."
  }
]
```

Run `generate-exports` before building the library so the asset exists.

For CI, commit the generated `package.json` exports; the generated tag library does not need to be committed. Generate any prerequisite source files, then run `generate-exports --check-package-json` to detect stale exports without writing files. After the check passes, run `generate-exports` normally to generate the tag library before building.

Before:

```json
{ "exports": { ".": "./src/index.ts" } }
```

After (for a tag `df-demo-alert-basic-wrapped` whose `importFile` is `./src/demo.gen/df-demo-alert-basic`):

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./tags/df-demo-alert-basic-wrapped": "./src/demo.gen/df-demo-alert-basic.ts"
  }
}
```

The target files must exist and be inside the directory of the `package.json` file. The `exports` field must be absent or an object containing subpaths.

## Entry points generation (`gen-entrypoints` builder, deprecated)

**Deprecated: use the [`gen-exports` builder](#exports-generation-gen-exports-builder) instead. This builder is only useful with ng-packagr.**

This package provides a `gen-entrypoints` builder to generate entry point files for Angular libraries that export a tag library, based on a source JSON file containing the list of components to include in the entry points.

### Builder configuration

To use the `gen-entrypoints` builder, you need to specify the `tagLibraries` referencing the list of components and the `destination` directory where the generated entry point files will be placed. Set the optional `skipNgPackage` option to `true` to skip generating the `ng-package.json` files (default: `false`).

For example:

```jsonc
{
  // ...
  "projects": {
    // ...
    "your-project": {
      // ...
      "architect": {
        "generate-entrypoints": {
          "builder": "@amadeus-it-group/angular-markdown-builder:gen-entrypoints",
          "options": {
            "tagLibraries": ["./projects/your-project/src/demo.gen/components.json"],
            "destination": "projects/your-project/tags",
            "skipNgPackage": false
          }
        }
      }
    }
  }
}
```

Then, you can run the builder using the Angular CLI:

```bash
ng run your-project:generate-entrypoints
```

If your source `components.json` file looks like this:

```jsonc
[
  {
    "tag": "df-demo-alert-basic-wrapped",
    "importFile": "./df-demo-alert-basic",
    "importName": "DemoTemplateComponent"
  }
]
```

The builder will generate entry point files in the specified destination directory, resulting in a structure like this:

```
src/tags
├── components.json
└── df-demo-alert-basic-wrapped
    ├── index.ts
    └── ng-package.json
```

The `components.json` file lists all components defined in the source tag libraries, allowing easy integration with the `gen-md` builder.

For each component, a directory is created with the following files:

- `ng-package.json`: configuration file for ng-packagr that directly references the `importFile` specified in the source tag library, allowing packaging the component as a separate entry point in an Angular library (not generated if the `skipNgPackage` option is `true`),
- `index.ts`: typescript file that re-exports everything from the `importFile` specified in the source tag library, allowing `tsconfig.json` `paths` mapping to work correctly (if configured)

The generated `index.ts` uses `export *`, which does not re-export a default export. Use named exports for components consumed through these entry points. The generated `ng-package.json` appends `.ts` to `importFile`; use extensionless source imports when generating these files.

### Entry point constraints

Note that ng-packagr (unlike `@angular/build:library`, which allows entry points to share modules) requires each entry point not to directly reference files referenced by other entry points.

If this happens, you can get a strange error such as:

```
Cannot destructure property 'pos' of `file.referencedFiles[index]` as it is undefined.
```

This issue can be resolved by exposing the shared API through a dedicated entry point. Other entry points should then import from this entry point, just as they would import from an external package. This avoids direct references to the same file from multiple entry points, which ng-packagr does not support.

## Watch mode

The `gen-md`, `gen-demo`, and `gen-entrypoints` builders support a `watch` parameter. When enabled, the builder monitors relevant source files and directories for changes, automatically regenerating output as needed. This is useful during development to keep generated components, routes, and entry points up to date without manual intervention.

The destination is cleared on startup, not on every change. In `gen-md`, the custom renderer module is loaded at startup and its changes are not watched; restart the builder after changing it. The demo template, tag-library JSON files, and source files read by the builders are watched.

Example usage:

```bash
ng run your-project:generate-md --watch
ng run your-project:generate-demo --watch
ng run your-project:generate-entrypoints --watch
```

## Development

Use the Node.js version in `.nvmrc` and install dependencies with `npm ci`.

```bash
npm run build        # build the builders and schemas into dist/
npm test             # run unit tests in Vitest watch mode
npm test -- --run    # run unit tests once
npm run lint         # eslint
npm run format:check # prettier (use format:fix to fix)
npm run build:check  # all of the above
```

## License

[MIT](LICENSE)
