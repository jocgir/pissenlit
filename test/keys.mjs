// Deriving a key from a passphrase takes long on purpose (shared/garden.ts's iterations, which the tests never lower), and
// the tests open the same garden with the same passphrase again and again: here each key is truly derived the first time,
// as the page does it, then kept. Another passphrase, salt or number of iterations is another key, derived in its turn.
const { subtle } = crypto,
  importKey = subtle.importKey.bind(subtle),
  deriveKey = subtle.deriveKey.bind(subtle),
  passphrases = new WeakMap(),
  derived = new Map(),
  hex = bytes => Buffer.from(bytes).toString('hex');

subtle.importKey = async (format, bytes, how, ...rest) => {
  const key = await importKey(format, bytes, how, ...rest);
  if (how === 'PBKDF2') passphrases.set(key, hex(bytes));
  return key;
};
subtle.deriveKey = (how, from, ...rest) => {
  const { name, hash, salt, iterations } = how;
  if (name !== 'PBKDF2' || !passphrases.has(from)) return deriveKey(how, from, ...rest);
  const id = JSON.stringify([passphrases.get(from), hash, hex(salt), iterations, rest]);
  if (!derived.has(id)) derived.set(id, deriveKey(how, from, ...rest));
  return derived.get(id);
};
