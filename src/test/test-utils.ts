import { globSync, readFileSync } from 'fs';
import { join } from 'path';

export const getDirectorySnapshot = (cwd: string) => {
  const files: Record<string, string> = {};
  for (const file of globSync('**/*.*', { cwd })) {
    files[file.replace(/\\/g, '/')] = readFileSync(join(cwd, file), 'utf-8');
  }
  return files;
};

export const diff = (snapshot1: Record<string, string>, snapshot2: Record<string, string>) => {
  const allKeys = new Set([...Object.keys(snapshot1), ...Object.keys(snapshot2)]);
  const diffs: Record<string, string | null> = {};
  for (const key of allKeys) {
    if (snapshot1[key] !== snapshot2[key]) {
      diffs[key] = snapshot2[key] ?? null;
    }
  }
  return diffs;
};
