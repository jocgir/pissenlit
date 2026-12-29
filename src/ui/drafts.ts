// The forms not saved yet, kept in this browser so that closing the page loses nothing: one draft per form. Signing out
// drops them all.
const PREFIX = 'pissenlit-draft:';

export type Draft = Record<string, string | boolean>;
export function readDraft(form: string): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + form) || 'null');
  } catch {
    return null;
  }
}
export function keepDraft(form: string, d: Draft): void {
  try {
    localStorage.setItem(PREFIX + form, JSON.stringify(d));
  } catch {}
}
export function dropDraft(form: string): void {
  try {
    localStorage.removeItem(PREFIX + form);
  } catch {}
}
export function dropDrafts(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch {}
}
