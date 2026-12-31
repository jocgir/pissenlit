// The date of birth of the person signed in, from their session: for their own form, and for the years of their locked
// categories, which the server cannot work out. In memory only: never in a draft, an address, or what is sent.
import { yearOfAge, type Due, type Since } from '../../shared/dream.ts';

let date: string | null | undefined;
/** undefined: not known (nobody signed in, or no answer), which is not the same as none. */
export const setBirth = (d: string | null | undefined): void => {
  date = d;
};
export const birth = (): string | null => date ?? null;
/** What says an age, with its year as the date of birth is now. */
export const aged = <T extends Since | Due | null>(x: T): T =>
  date !== undefined && x?.kind === 'age' ? { ...x, at: yearOfAge(date, x.age!) } : x;
