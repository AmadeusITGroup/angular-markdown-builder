import { expect, test } from 'vitest';
import { createReplacer } from './replace';

const replacer = createReplacer(['/* A */', '/* B */', '<!-- C -->']);

test('replaces all placeholders, including repeated ones', () => {
  expect(replacer('/* A */ /* B */ <!-- C --> /* A */', { '/* A */': '1', '/* B */': '2', '<!-- C -->': '3' })).toBe(
    '1 2 3 1'
  );
});

test('inserts "$" sequences literally', () => {
  expect(replacer('x /* A */ y', { '/* A */': "$& $$ $' $`", '/* B */': '', '<!-- C -->': '' })).toBe(
    "x $& $$ $' $` y"
  );
});

test('does not replace placeholders found in inserted values', () => {
  expect(replacer('/* A */ /* B */', { '/* A */': '/* B */', '/* B */': 'b', '<!-- C -->': '' })).toBe('/* B */ b');
});

test('can be reused several times', () => {
  const values = { '/* A */': 'a', '/* B */': 'b', '<!-- C -->': 'c' };
  expect(replacer('/* A */', values)).toBe('a');
  expect(replacer('/* B */', values)).toBe('b');
});
