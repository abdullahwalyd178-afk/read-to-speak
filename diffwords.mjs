import { DICT_ENTRIES } from './shared/dictionary.ts';
import { DICTIONARY } from './shared/content.ts';
const base = new Set(Object.keys(DICTIONARY).map(w=>w.toLowerCase()));
const extra = DICT_ENTRIES.map(e=>e.word).filter(w=>!base.has(w.toLowerCase()));
console.log('total entries', DICT_ENTRIES.length, 'extra', extra.length);
console.log('sample extra:', extra.slice(0,15).join(', '));
