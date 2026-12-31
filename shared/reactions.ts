// The emojis one reacts with: the server takes no other.

/** « Me too! »: said with a dream, more than with a message. */
export const ME_TOO = '🙋';
/** The short row, then what « + » adds to it. */
export const QUICK: readonly string[] = ['❤️', '😍', '👏', '😂', '😮', ME_TOO];
export const MORE: readonly string[] = [
  ...['👍', '🎉', '🥳', '🤩', '🥰', '😊', '😄'],
  ...['😉', '😎', '🤗', '🙏', '💪', '🙌', '🤞'],
  ...['👌', '✨', '⭐', '🌟', '🔥', '💯', '🚀'],
  ...['🌈', '🍀', '🌸', '🌻', '☀️', '🌙', '🎁'],
  ...['💛', '💚', '💙', '💜', '😢', '🤔', '👀'],
];
export const isReaction = (x: unknown): x is string => typeof x === 'string' && (QUICK.includes(x) || MORE.includes(x));
