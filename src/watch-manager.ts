import { createHash } from 'crypto';
import equal from 'fast-deep-equal/es6';
import {
  Dirent,
  FSWatcher,
  globSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  watch,
  writeFileSync
} from 'fs';
import { dirname, isAbsolute, matchesGlob, relative, resolve, sep } from 'path';

export interface WatchManager {
  callProcessFn: <T extends any[], R>(fn: (...args: T) => R, ...args: T) => R;
  readFileSync: (sourceFile: string) => string;
  readdirSync: (sourceFolder: string) => Dirent[];
  globSync: (pattern: string, cwd: string) => string[];
  mkdirSync: (path: string) => void;
  writeFileSync: (file: string, content: string) => void;
  watchRecursively: (folder: string) => void;
}

const noopWatchManager: WatchManager = {
  callProcessFn: (fn, ...args) => fn(...args),
  readFileSync: (sourceFile) => readFileSync(sourceFile, 'utf-8'),
  readdirSync: (sourceFolder) => readdirSync(sourceFolder, { withFileTypes: true }),
  globSync: (pattern, cwd) => globSync(pattern, { cwd }).sort(),
  mkdirSync: (path) => mkdirSync(path, { recursive: true }),
  writeFileSync: (file, content) => writeFileSync(file, content),
  watchRecursively: (_folder) => {}
};

export let watchManager: WatchManager = noopWatchManager;

export const wrapFn =
  <T extends any[], R>(fn: (...args: T) => R) =>
  (...args: T): R =>
    watchManager.callProcessFn(fn, ...args);

const runWithWatchManager = <T>(newWatchManager: WatchManager, fn: () => T): T => {
  const previousWatchManager = watchManager;
  try {
    watchManager = newWatchManager;
    return fn();
  } finally {
    watchManager = previousWatchManager;
  }
};

const debounce = (fn: () => void, delay: number) => {
  let timeout: NodeJS.Timeout | null = null;
  return () => {
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(() => {
      timeout = null;
      fn();
    }, delay);
  };
};

const isInFolder = (folder: string, file: string) => {
  const rel = relative(folder, file);
  return !isAbsolute(rel) && rel.split(sep, 1)[0] !== '..';
};

const enum WatchType {
  SINGLE_FILE,
  SINGLE_DIRECTORY,
  RECURSIVE
}

export const createWatcher = (watchEnabled: boolean, fn: () => void): { close: () => void; run: () => void } => {
  if (!watchEnabled) {
    return {
      run() {
        fn();
      },
      close() {}
    };
  }

  const findRecursiveParentWatcher = (path: string): FSWatcherWrapper | undefined => {
    let currentPath = path;
    while (true) {
      const watcher = watchers.get(currentPath)?.find((w) => w.type === WatchType.RECURSIVE);
      if (watcher) {
        return watcher;
      }
      const parentPath = dirname(currentPath);
      if (parentPath === currentPath) {
        break;
      }
      currentPath = parentPath;
    }
    return undefined;
  };

  const addWatcher = (path: string, type: WatchType): FSWatcherWrapper => {
    path = resolve(path);
    const recursiveParentWatcher = findRecursiveParentWatcher(path);
    if (recursiveParentWatcher) {
      return recursiveParentWatcher;
    }
    if (type === WatchType.SINGLE_FILE) {
      const parentWatcher = watchers.get(dirname(path))?.find((w) => w.type === WatchType.SINGLE_DIRECTORY);
      if (parentWatcher) {
        return parentWatcher;
      }
    }
    let watchersArray = watchers.get(path);
    if (!watchersArray) {
      watchersArray = [];
      watchers.set(path, watchersArray);
    }
    if (watchersArray.length > 0 && type !== WatchType.RECURSIVE) {
      return watchersArray[0];
    }
    const watcher = new FSWatcherWrapper(path, type);
    watchersArray.push(watcher);
    return watcher;
  };

  const removeWatcher = (watcher: FSWatcherWrapper) => {
    const path = watcher.path;
    const watchersArray = watchers.get(path);
    if (!watchersArray) {
      return;
    }
    const index = watchersArray.indexOf(watcher);
    if (index === -1) {
      return;
    }
    watchersArray.splice(index, 1);
    if (watchersArray.length === 0) {
      watchers.delete(path);
    }
  };

  class FSWatcherWrapper {
    #watcher: FSWatcher;
    #usages: Set<FSReadCall> = new Set();
    constructor(
      public readonly path: string,
      public readonly type: WatchType
    ) {
      this.#watcher = watch(path, { recursive: type === WatchType.RECURSIVE }, (event, fileName) => {
        let fullFileName: string | null;
        if (this.type === WatchType.SINGLE_FILE) {
          fullFileName = this.path;
        } else {
          fullFileName = fileName ? resolve(this.path, fileName) : null;
        }

        let changes = 0;
        for (const usage of this.#usages) {
          const isMatch =
            !fullFileName ||
            (usage.type === WatchType.SINGLE_FILE && usage.path === fullFileName) ||
            (usage.type === WatchType.SINGLE_DIRECTORY && event === 'rename' && dirname(fullFileName) === usage.path) ||
            (usage.type === WatchType.RECURSIVE && event === 'rename' && isInFolder(usage.path, fullFileName));
          if (isMatch && usage.notifyChange(fullFileName)) {
            changes++;
          }
        }
        if (changes > 0) {
          changeDetected();
        }
      });
    }

    addUsage(usage: FSReadCall) {
      this.#usages.add(usage);
    }

    removeUsage(usage: FSReadCall) {
      this.#usages.delete(usage);
      if (this.#usages.size === 0) {
        this.close();
        removeWatcher(this);
      }
    }

    close() {
      this.#watcher.close();
    }
  }

  abstract class WatcherNode<R = any> {
    protected dirty = false;
    constructor(public readonly parent: WatcherProcess | null) {}

    markDirty() {
      if (!this.dirty) {
        this.dirty = true;
        this.parent?.markDirty();
      }
    }

    abstract run(): R; // must always set dirty to false
    abstract update(): boolean; // returns true if there was a change, must always set dirty to false
    abstract close(skipUndo?: boolean): void;
  }

  abstract class FSReadCall<R = any> extends WatcherNode<R> {
    readonly watcher: FSWatcherWrapper;
    constructor(
      public readonly path: string,
      public readonly type: WatchType,
      parent: WatcherProcess
    ) {
      super(parent);
      this.watcher = addWatcher(path, type);
      this.watcher.addUsage(this);
    }

    notifyChange(_fullFileName: string | null): boolean {
      this.markDirty();
      return true;
    }

    override close(): void {
      this.watcher.removeUsage(this);
    }
  }

  class WatchRecursivelyCall extends FSReadCall<void> {
    constructor(path: string, parent: WatcherProcess) {
      super(path, WatchType.RECURSIVE, parent);
    }

    override run(): void {}

    override update(): boolean {
      return false;
    }
  }

  class FSReadFileCall extends FSReadCall<string> {
    #hash: string | null = null;
    constructor(path: string, parent: WatcherProcess) {
      super(path, WatchType.SINGLE_FILE, parent);
    }

    #readFileSync() {
      const content = noopWatchManager.readFileSync(this.path);
      const hash = createHash('sha256').update(content).digest('base64');
      return { content, hash };
    }

    override run() {
      const { content, hash } = readFileSyncCache.get(this.path) ?? this.#readFileSync();
      this.#hash = hash;
      this.dirty = false;
      return content;
    }

    override update() {
      if (this.dirty) {
        let cached = readFileSyncCache.get(this.path);
        if (!cached) {
          cached = this.#readFileSync();
          readFileSyncCache.set(this.path, cached);
        }
        this.dirty = false;
        if (this.#hash !== cached.hash) {
          this.#hash = cached.hash;
          return true;
        }
      }
      return false;
    }
  }

  class FSReaddirCall extends FSReadCall<Dirent[]> {
    #hash: string | null = null;
    constructor(path: string, parent: WatcherProcess) {
      super(path, WatchType.SINGLE_DIRECTORY, parent);
    }

    #readdirSync() {
      const content = noopWatchManager.readdirSync(this.path);
      content.sort((a, b) => a.name.localeCompare(b.name));
      const hashObj = createHash('sha256');
      for (const entry of content) {
        hashObj.update(JSON.stringify({ name: entry.name, type: entry.isDirectory() ? 'd' : 'f' }));
      }
      return { content, hash: hashObj.digest('base64') };
    }

    override run() {
      const { content, hash } = readdirSyncCache.get(this.path) ?? this.#readdirSync();
      this.#hash = hash;
      this.dirty = false;
      return content;
    }

    override update() {
      if (this.dirty) {
        let cached = readdirSyncCache.get(this.path);
        if (!cached) {
          cached = this.#readdirSync();
          readdirSyncCache.set(this.path, cached);
        }
        this.dirty = false;
        if (this.#hash !== cached.hash) {
          this.#hash = cached.hash;
          return true;
        }
      }
      return false;
    }
  }

  class FSGlobCall extends FSReadCall<string[]> {
    #hash: string | null = null;
    constructor(
      public readonly pattern: string,
      path: string,
      parent: WatcherProcess
    ) {
      super(path, WatchType.RECURSIVE, parent);
    }

    get #cacheKey() {
      return `${this.path}\0${this.pattern}`;
    }

    #globSync() {
      const content = noopWatchManager.globSync(this.pattern, this.path);
      return { content, hash: createHash('sha256').update(JSON.stringify(content)).digest('base64') };
    }

    override run() {
      const { content, hash } = globSyncCache.get(this.#cacheKey) ?? this.#globSync();
      this.#hash = hash;
      this.dirty = false;
      return content;
    }

    override update() {
      if (this.dirty) {
        let cached = globSyncCache.get(this.#cacheKey);
        if (!cached) {
          cached = this.#globSync();
          globSyncCache.set(this.#cacheKey, cached);
        }
        this.dirty = false;
        if (this.#hash !== cached.hash) {
          this.#hash = cached.hash;
          return true;
        }
      }
      return false;
    }

    override notifyChange(fullFileName: string | null): boolean {
      const rel = fullFileName ? relative(this.path, fullFileName) : null;
      if (rel && !matchesGlob(rel, this.pattern)) {
        return false;
      }
      return super.notifyChange(fullFileName);
    }
  }

  abstract class FSWriteCall extends WatcherNode<void> {
    constructor(
      public readonly path: string,
      parent: WatcherProcess
    ) {
      super(parent);
    }
    #registered = false;
    protected abstract readonly callsMap: Map<string, number>;
    protected register() {
      if (!this.#registered) {
        const callsMap = this.callsMap;
        callsMap.set(this.path, (callsMap.get(this.path) ?? 0) + 1);
        this.#registered = true;
        return true;
      }
      return false;
    }
    protected abstract undo(): void;
    override run(): void {}
    override update(): boolean {
      return false;
    }
    override close(skipUndo = false): void {
      if (this.#registered) {
        const callsMap = this.callsMap;
        const calls = (callsMap.get(this.path) ?? 0) - 1;
        if (calls === 0) {
          callsMap.delete(this.path);
          if (!skipUndo) {
            this.undo();
          }
        } else {
          callsMap.set(this.path, calls);
        }
        this.#registered = false;
      }
    }
  }

  class FSMkdirCall extends FSWriteCall {
    get callsMap() {
      return mkdirCalls;
    }
    do(): void {
      if (this.register()) {
        noopWatchManager.mkdirSync(this.path);
      }
    }
    protected override undo(): void {
      try {
        rmdirSync(this.path);
      } catch {
        // ignore error
      }
    }
  }

  class FSWriteFileCall extends FSWriteCall {
    #hash: string | null = null;
    get callsMap() {
      return writeFileCalls;
    }
    do(content: string): void {
      this.register();
      const hash = createHash('sha256').update(content).digest('base64');
      if (this.#hash !== hash) {
        noopWatchManager.writeFileSync(this.path, content);
        this.#hash = hash;
      }
    }
    protected override undo(): void {
      try {
        unlinkSync(this.path);
      } catch {
        // ignore error
      }
    }
  }

  class WatcherProcess<T extends any[] = any[], R = any> extends WatcherNode<R> implements WatchManager {
    #result: undefined | { hasError: true; error: unknown } | { hasError: false; result: R };
    readonly #children: WatcherNode[] = [];
    #nextIndexInChildren = 0;
    constructor(
      public readonly fn: (...args: T) => R,
      public readonly args: T,
      parent: WatcherProcess | null = null
    ) {
      super(parent);
    }

    override run(force = false) {
      if (force) {
        this.#callFn();
      } else {
        this.update();
      }
      const result = this.#result!;
      if (result.hasError) {
        throw result.error;
      }
      return result.result;
    }

    override update() {
      const result = this.#result;
      if (result && this.dirty) {
        this.#updateChildren();
      }
      if (!result || this.dirty) {
        this.#callFn();
        return !equal(result, this.#result);
      }
      return false;
    }

    #updateChildren() {
      for (const child of this.#children) {
        if (child.update()) {
          return;
        }
      }
      this.dirty = false;
    }

    override close(skipUndo = false): void {
      const children = this.#children;
      while (this.#children.length > 0) {
        // it is important to close children from the end to remove files before containing folders
        children.pop()?.close(skipUndo);
      }
    }

    #callFn() {
      this.#result = runWithWatchManager(this, () => {
        try {
          this.#nextIndexInChildren = 0;
          return { hasError: false, result: this.fn(...this.args) };
        } catch (error) {
          return { hasError: true, error };
        }
      });
      // If there was an error, we avoid undoing all the previous changes because it would probably mean removing files
      // that the Angular CLI is watching, and the Angular CLI would not be able to recover after the error is fixed,
      // even if the files are correctly restored.
      const skipUndo = this.#result.hasError;
      while (this.#nextIndexInChildren < this.#children.length) {
        // it is important to close children from the end to remove files before containing folders
        this.#children.pop()?.close(skipUndo);
      }
      this.dirty = false;
    }

    #findOrCreateChild<T extends WatcherNode>(check: (child: WatcherNode) => child is T, create: () => T): T {
      const children = this.#children;
      const index = this.#nextIndexInChildren++;
      for (let i = index; i < children.length; i++) {
        const child = children[i];
        if (check(child)) {
          if (i !== index) {
            children.splice(i, 1);
            children.splice(index, 0, child);
          }
          return child;
        }
      }
      const newChild = create();
      children.splice(index, 0, newChild);
      return newChild;
    }

    callProcessFn<T extends any[], R>(fn: (...args: T) => R, ...args: T): R {
      return this.#findOrCreateChild(
        (child): child is WatcherProcess<T, R> =>
          child instanceof WatcherProcess && child.fn === fn && equal(child.args, args),
        () => new WatcherProcess(fn, args, this)
      ).run();
    }

    watchRecursively(folder: string): void {
      folder = resolve(folder);
      this.#findOrCreateChild(
        (child): child is WatchRecursivelyCall => child instanceof WatchRecursivelyCall && child.path === folder,
        () => new WatchRecursivelyCall(folder, this)
      ).run();
    }

    readFileSync(sourceFile: string): string {
      sourceFile = resolve(sourceFile);
      return this.#findOrCreateChild(
        (child): child is FSReadFileCall => child instanceof FSReadFileCall && child.path === sourceFile,
        () => new FSReadFileCall(sourceFile, this)
      ).run();
    }

    readdirSync(sourceFolder: string): Dirent[] {
      sourceFolder = resolve(sourceFolder);
      return this.#findOrCreateChild(
        (child): child is FSReaddirCall => child instanceof FSReaddirCall && child.path === sourceFolder,
        () => new FSReaddirCall(sourceFolder, this)
      ).run();
    }

    globSync(pattern: string, cwd: string): string[] {
      cwd = resolve(cwd);
      return this.#findOrCreateChild(
        (child): child is FSGlobCall => child instanceof FSGlobCall && child.pattern === pattern && child.path === cwd,
        () => new FSGlobCall(pattern, cwd, this)
      ).run();
    }

    mkdirSync(path: string): void {
      path = resolve(path);
      return this.#findOrCreateChild(
        (child): child is FSMkdirCall => child instanceof FSMkdirCall && child.path === path,
        () => new FSMkdirCall(path, this)
      ).do();
    }

    writeFileSync(file: string, content: string): void {
      file = resolve(file);
      return this.#findOrCreateChild(
        (child): child is FSWriteFileCall => child instanceof FSWriteFileCall && child.path === file,
        () => new FSWriteFileCall(file, this)
      ).do(content);
    }
  }

  const resetCache = () => {
    readFileSyncCache.clear();
    readdirSyncCache.clear();
    globSyncCache.clear();
  };

  const mkdirCalls = new Map<string, number>();
  const writeFileCalls = new Map<string, number>();
  const readFileSyncCache = new Map<string, { content: string; hash: string }>();
  const readdirSyncCache = new Map<string, { content: Dirent[]; hash: string }>();
  const globSyncCache = new Map<string, { content: string[]; hash: string }>();
  const watchers = new Map<string, FSWatcherWrapper[]>();
  const rootProcess = new WatcherProcess(fn, []);
  const run = () => {
    rootProcess.run(true);
    resetCache();
  };
  const changeDetected = debounce(run, 200);
  return {
    run,
    close: () => {
      rootProcess.close(true);
    }
  };
};
