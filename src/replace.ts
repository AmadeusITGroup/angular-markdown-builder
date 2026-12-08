const specialChars = /[.*+?^${}()|[\]\\]/g;
const escapeRegExp = (value: string) => value.replace(specialChars, '\\$&');

// Creates a function replacing all the given placeholders in a single pass, so that inserted values are never
// rescanned for other placeholders. Values are inserted literally ('$' sequences are not interpreted as replacement
// patterns). The regular expression is built only once, when the function is created.
export const createReplacer = <K extends string>(placeholders: readonly K[]) => {
  const regExp = new RegExp(placeholders.map(escapeRegExp).join('|'), 'g');
  return (text: string, values: Record<K, string>) => text.replace(regExp, (match) => values[match as K]);
};
