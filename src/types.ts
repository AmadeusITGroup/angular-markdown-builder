/**
 * Options for the gen-demo builder.
 */
export interface GenDemoOptions {
  /**
   * Path to a JSON file (usually called demo-list.json) containing a list of demos to be generated.
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  source: string;

  /**
   * Path to a folder where generated demos will be written.
   * The folder will contain a "components.json" tag library file and a generated .ts component file for each demo.
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  destination: string;

  /**
   * Path to a template file to be used for each generated demo component
   * This path can be relative to the project root (i.e. starting with ./ or ../) or otherwise it can refer to a npm package.
   *
   * @example "@design-factory/df-portal-common/demo.template.ts"
   */
  template: string;

  /**
   * If true, the builder will keep running and will re-generate files when source files change.
   */
  watch?: boolean;
}

/**
 * Options for the gen-entrypoints builder.
 * @deprecated Use the gen-exports builder instead.
 */
export interface GenEntryPointsOptions {
  /**
   * List of tag libraries to be used when generating entrypoints.
   * Each tag of these tag libraries will generate an independent entrypoint (a folder with its ng-package.json and index.ts files).
   */
  tagLibraries: TagLibraryRef[];

  /**
   * Path to the destination folder where the generated entrypoints will be written.
   * The folder will contain a "components.json" tag library file and an entrypoint folder (a folder with its ng-package.json and index.ts files) for each tag.
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  destination: string;

  /**
   * If true, ng-package.json files are not generated in the entrypoint folders.
   * @default false
   */
  skipNgPackage?: boolean;

  /**
   * If true, the builder will keep running and will re-generate files when source files change.
   */
  watch?: boolean;
}

/**
 * Options for the gen-md builder.
 */
export interface GenMDOptions {
  /**
   * Path to the source folder containing markdown files to be processed.
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  source: string;

  /**
   * Path to the destination folder where the generated angular components and routes will be written.
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  destination: string;

  /**
   * List of tag libraries to be used when generating markdown files.
   */
  tagLibraries?: TagLibraryRef[];

  /**
   * Path to a module exporting (as a default export) a renderer class to be used instead of the default renderer from marked.
   */
  markedRenderer?: string;

  /**
   * Typescript type of frontmatter metadata used in the markdown files (not including the built-in title and order properties).
   * If specified, this will add a "satisfies" clause to the generated code for typescript to validate the metadata structure.
   */
  frontmatterType?: null | {
    /**
     * Path to import to get the typescript type. It can be relative to the workspace root (i.e. starting with ./ or ../) or otherwise it can refer to a npm package.
     */
    importFile: string;

    /**
     * Name of the typescript type. If not specified, the type will be assumed to be the default export of the file.
     */
    importName?: string;
  };

  /**
   * If true, the builder will keep running and will re-generate files when source files change.
   */
  watch?: boolean;
}

/**
 * A reference to a tag library, either as a string (importPath) or an object with importPath and optional resolvedPath.
 */
export type TagLibraryRef =
  | string
  | {
      /**
       * Import path for the tag library.
       * This path can be relative to the project root (i.e. starting with ./ or ../) or otherwise it can refer to a npm package.
       */
      importPath: string;

      /**
       * If specified, this path will be used instead of importPath to access the tag library file at build time.
       * importPath will still be used in the generated code.
       * This is useful if the importPath cannot be resolved by node.js (for example if it is a path alias defined in tsconfig.json).
       */
      resolvedPath?: string;
    };

/**
 * A tag that can be used in markdown files.
 */
export interface Tag {
  /**
   * HTML tag of the component to be used in markdown files. This must match the selector of the Angular component (imported with importFile and importName).
   */
  tag: string;

  /**
   * The name of the Angular component class to import from the file specified in importFile. If not defined, the default export will be used.
   */
  importName?: string;

  /**
   * Path to import to get the Angular component.
   * This path can be relative to the tag library file itself (i.e. starting with ./ or ../) or otherwise it can refer to a npm package.
   */
  importFile: string;
}

/**
 * List of tags which can be used in markdown files.
 * This type defines the structure of the JSON file (usually called components.json) used as the "tagLibraries" inputs for the gen-md and gen-entrypoints builders.
 */
export type TagLibrary = Tag[];

/**
 * List of demos to be generated.
 * This type defines the structure of the JSON file (usually called demo-list.json) used as the "source" input for the gen-demo builder.
 */
export type DemoList = DemoItem[];

/**
 * A demo to be generated.
 */
export interface DemoItem extends Tag {
  /**
   * Title of the demo.
   */
  title: string;

  /**
   * HTML tag of the component to be shown in the demo. Must match the selector of the Angular component (imported with importFile and importName). The generated demo component will use this tag with the '-wrapped' suffix as its selector.
   */
  tag: string;

  /**
   * Path to import to get the Angular component. This is resolved by node.js, relative to the demo-list.json file itself.
   */
  importFile: string;

  /**
   * Similar to importFile, and used instead of importFile if present.
   * This is useful if the import to be used in the generated demo component (which may have to refer to an entrypoint that is generated later) is different from the importFile (that is usually relative to the demo-list.json file itself).
   * It allows to use the same demo-list.json file both as the source input of the gen-demo builder and as a tag library input for the gen-md and/or gen-entrypoints builders.
   */
  importFileFromDemo?: string;

  /**
   * The folder where the source files (html, ts, scss) are located. If not defined, the folder containing importFile will be used.
   */
  sourceFolder?: string;

  /**
   * The name of the Angular component class to import from the file specified in importFile or importFileFromDemo. If not defined, the default export will be used.
   */
  importName?: string;

  /**
   * The name of the component the demo is showcasing.
   */
  componentName: string;
}

/**
 * Options for the gen-exports builder.
 */
export interface GenExportsOptions {
  /**
   * List of tag libraries to be used when generating exports.
   * Each tag of these (local) tag libraries gets its own key in the "exports" field of the package.json file.
   */
  tagLibraries: TagLibraryRef[];

  /**
   * Path to the package.json file whose "exports" field is managed.
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  packageJson: string;

  /**
   * Prefix of the managed keys in "exports" (each key is the prefix followed by the tag name).
   * All keys starting with this prefix are fully owned by the builder. Must start with "./" and end with "/".
   * @default "./tags/"
   */
  exportsPrefix?: string;

  /**
   * Optional path to a merged tag library file to write, whose importFile values are "./<tag>".
   * The path should be relative to the root of the workspace (containing the angular.json file).
   */
  tagLibrary?: string;

  /**
   * If true, nothing is written and the builder fails if the package.json file is not up to date.
   * The generated tag library file is not checked.
   * @default false
   */
  checkPackageJson?: boolean;
}
