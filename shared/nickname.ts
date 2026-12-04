/**
 * Player nicknames (Phase 3.4), shared by the browser (welcome screen) and the server (which
 * accepts the final name). Same rules on both sides; the server's result is the one that counts.
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 * Rules
 * - Unicode NFC; any kind of space becomes a plain space; surrounding spaces are trimmed and
 *   runs of spaces collapse to one.
 * - 2–20 characters (code points) after that.
 * - Allowed: letters of any script (Armenian, Latin, Cyrillic, …) with their combining marks,
 *   decimal digits, space, underscore, hyphen. At least one letter or digit.
 * - Everything else is rejected rather than silently removed: control and invisible format
 *   characters, markup (< > & " '), punctuation, symbols and emoji.
 * Nicknames are display text only: players are identified by their server-assigned id.
 */

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 20;
/** Raw input longer than this (UTF-16 units) is rejected before any other work. */
const RAW_LIMIT = 100;

export type NicknameError = 'type' | 'empty' | 'short' | 'long' | 'chars' | 'alnum';
export type NicknameResult = { ok: true; name: string } | { ok: false; error: NicknameError };

const ALLOWED = /^[\p{L}\p{M}\p{Nd} _-]+$/u;
const HAS_ALNUM = /[\p{L}\p{Nd}]/u;
/** A combining mark must follow a letter or digit, and at most 3 in a row (no "zalgo" towers). */
const BAD_MARKS = /(^|[^\p{L}\p{Nd}\p{M}])\p{M}|\p{M}{4,}/u;

/** Validates and normalises a requested nickname. */
export function normalizeNickname(raw: unknown): NicknameResult {
  if (typeof raw !== 'string') return { ok: false, error: 'type' };
  if (raw.length > RAW_LIMIT) return { ok: false, error: 'long' };
  const name = raw.normalize('NFC').replace(/\p{Zs}+/gu, ' ').trim();
  if (name === '') return { ok: false, error: 'empty' };
  if (!ALLOWED.test(name) || BAD_MARKS.test(name)) return { ok: false, error: 'chars' };
  if (!HAS_ALNUM.test(name)) return { ok: false, error: 'alnum' };
  const length = [...name].length;
  if (length < NICKNAME_MIN) return { ok: false, error: 'short' };
  if (length > NICKNAME_MAX) return { ok: false, error: 'long' };
  return { ok: true, name };
}

/** Comparison key for duplicates: "Anna", "anna" and "ＡＮＮＡ" are the same name. */
export function nicknameKey(name: string): string {
  return name.normalize('NFKC').toLowerCase();
}

/** `name` with a numeric suffix ("Anna 2"), shortened if needed to stay within NICKNAME_MAX. */
export function withSuffix(name: string, n: number): string {
  const tail = ` ${n}`;
  const base = [...name].slice(0, NICKNAME_MAX - tail.length).join('').trimEnd();
  return base + tail;
}

/** Short explanation for the welcome screen. */
export function nicknameMessage(error: NicknameError): string {
  switch (error) {
    case 'empty':
      return 'Please enter a nickname.';
    case 'short':
      return `Use at least ${NICKNAME_MIN} characters.`;
    case 'long':
      return `Use at most ${NICKNAME_MAX} characters.`;
    case 'chars':
      return 'Use letters, numbers, spaces, _ and - only.';
    case 'alnum':
      return 'Include at least one letter or number.';
    default:
      return 'That nickname can’t be used.';
  }
}
