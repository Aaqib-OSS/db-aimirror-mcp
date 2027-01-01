// Hides common personal identifiers in text before it reaches the model.
// This is an extra layer, not a guarantee: it cannot recognise names or
// addresses, or values a query has split, encoded or reformatted.

const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValid(digits) {
  let c = 0;
  [...digits].reverse().forEach((d, i) => { c = D[c][P[i % 8][Number(d)]]; });
  return c === 0;
}

// IBAN check digits, for an IBAN in one piece (any case): move the first
// four characters to the end, turn letters into numbers (A is 10, Z is 35)
// and the result is 1 modulo 97. The check digits are never 00, 01 or 99.
// There is no per-country length table: like the card rule's Luhn check,
// the check digits are what tell an IBAN from other text.
export function ibanValid(iban) {
  const compact = iban.toUpperCase();
  if (!/^[A-Z]{2}(?:0[2-9]|[1-8]\d|9[0-8])[A-Z0-9]{11,30}$/.test(compact)) return false;
  let rest = 0;
  for (const ch of compact.slice(4) + compact.slice(0, 4)) {
    const n = ch >= 'A' ? ch.charCodeAt(0) - 55 : Number(ch);
    rest = n > 9 ? (rest * 100 + n) % 97 : (rest * 10 + n) % 97;
  }
  return rest === 1;
}

export function luhnValid(digits) {
  let sum = 0;
  [...digits].reverse().forEach((ch, i) => {
    let d = Number(ch);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  });
  return sum % 10 === 0;
}

const last4 = (digits) => digits.slice(-4);

// Results are JSON, where a new line inside a value is written as \n. The letter of
// such an escape is not part of the word after it, so a match may start behind it.
const LETTER = '(?:[nrtbf]|u00[01][0-9a-f])';
const ESCAPE = String.raw`\\` + LETTER;
const startsAfter = (word) => `(?:(?<!${word})|(?<=${ESCAPE}))`;
const START = startsAfter(String.raw`[\w.-]`);
const rule = (start, body, flags = 'g') => new RegExp(start + body, flags);

// An email address may start with any letter, so the letter of an escape has to be told
// apart from the first letter of the name: it stands behind an odd number of backslashes.
const ODD = String.raw`(?<!\\)(?:\\\\)*\\`;
const NAME = String.raw`[\w.%+-]`;
// The look-behind starts each word once: without it, one very long word takes many seconds.
const EMAIL_START = `(?:(?<!${NAME})(?!(?=[nrtbfu])(?<=${ODD})${LETTER})|(?<=${ODD}${LETTER}))`;

const JWT = rule(START, String.raw`eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![\w-]|\.\w)`);
const GITHUB_TOKEN = rule(startsAfter(String.raw`[\w-]`), String.raw`(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})(?![\w-])`);
const LIVE_KEY = rule(startsAfter(String.raw`[\w-]`), String.raw`(?:sk|rk)_live_[A-Za-z0-9]{16,}(?![\w-])`);
const EMAIL = rule(EMAIL_START, String.raw`[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}`);
const SSN = rule(START, String.raw`(?!(?:000|666|9\d\d)-)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-]|\.\d)`);
const CARD = rule(START, String.raw`\d(?:[ -]?\d){12,18}(?![\w-]|\.\d)`);
const AADHAAR = rule(START, String.raw`[2-9]\d{3}([ -]?)\d{4}\1\d{4}(?![\w-]|\.\d)`);
const SIN = rule(START, String.raw`\d{3}([ -])\d{3}\1\d{3}(?![\w-]|\.\d)`);
const PAN = rule(startsAfter('[A-Z0-9]'), String.raw`(\d{2})?[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z](?:[1-9A-Z]Z[0-9A-Z])?(?![A-Z0-9])`, 'gi');
const PHONE = rule(startsAfter(String.raw`[\w.+-]`), String.raw`\+\d(?:[ -]?\d){8,14}(?![\w-])`);
const LETTER_START = `(?:(?<![\\w.-])(?!(?=[nrtbf])(?<=${ODD})${LETTER})|(?<=${ODD}${LETTER}))`;
const NI_NUMBER = rule(LETTER_START, String.raw`(?!(?:BG|GB|NK|KN|TN|NT|ZZ))(?![DFIQUV])[A-Z](?![DFIOQUV])[A-Z](?:\d{6}[A-D]| \d\d \d\d \d\d [A-D])(?![\w-]|\.\d)`, 'gi');
// IBAN: 15 to 34 characters, two country letters and two check digits
// first, either in one piece or in groups of four separated by single
// spaces. A spaced IBAN is not a plain replace: a word of four letters
// after it looks like another group, and the next IBAN in the line does
// too, so the longest run of groups whose check digits pass is hidden and
// scanning carries on from there, leaving the rest of the line to be read.
const IBAN_START = rule(LETTER_START, String.raw`[A-Z]{2}\d{2}`, 'gi');
const IBAN_WHOLE = /[A-Z]{2}\d{2}[A-Z0-9]{11,30}(?![\w-]|\.\d)/iy;
const IBAN_SPACED = /[A-Z]{2}\d{2}(?: [A-Z0-9]{4}){2,7}(?: [A-Z0-9]{1,4})?(?![\w-]|\.\d)/iy;

const hideIbans = (text) => {
  let out = '';
  let copied = 0;
  let start;
  IBAN_START.lastIndex = 0;
  while ((start = IBAN_START.exec(text)) !== null) {
    const at = start.index;
    if (at < copied) continue;
    IBAN_WHOLE.lastIndex = at;
    IBAN_SPACED.lastIndex = at;
    const whole = IBAN_WHOLE.exec(text)?.[0];
    const spaced = whole ? undefined : IBAN_SPACED.exec(text)?.[0];
    const groups = spaced ? spaced.split(' ') : [];
    // Longest first: the whole candidate, then one group less at a time.
    for (let take = whole ? 1 : groups.length; take >= 1; take--) {
      const candidate = whole ?? groups.slice(0, take).join(' ');
      const compact = candidate.replace(/ /g, '');
      if (!ibanValid(compact)) continue;
      out += `${text.slice(copied, at)}[IBAN hidden, ends ${compact.slice(-4).toUpperCase()}]`;
      copied = at + candidate.length;
      IBAN_START.lastIndex = copied;
      break;
    }
  }
  return out + text.slice(copied);
};
const INDIAN_MOBILE = rule(START, String.raw`0?[6-9]\d{4}[ -]?\d{5}(?![\w-]|\.\d)`);

// A bare JSON number (no quotes) can match a rule that masks digits. Its label is not a
// JSON number, so it must be quoted, or the JSON stops being valid. Only a value outside a
// string, in JSON text, is quoted; plain text and numbers inside strings are left as they are.
const isJson = (s) => {
  try { JSON.parse(s); return true; } catch { return false; }
};
// Remembers how far it has read, so a result with many matches is read once per rule, not once per match.
const jsonValueFinder = () => {
  let text;
  let pos = 0;
  let inString = false;
  return (whole, offset, length) => {
    if (whole !== text || offset < pos) { text = whole; pos = 0; inString = false; }
    for (; pos < offset; pos++) {
      if (whole[pos] === '\\') pos++;
      else if (whole[pos] === '"') inString = !inString;
    }
    if (inString) return false;
    let before = offset - 1;
    while (/\s/.test(whole[before] ?? '')) before--;
    let after = offset + length;
    while (/\s/.test(whole[after] ?? '')) after++;
    return ':,['.includes(whole[before] ?? ' ') && ',]}'.includes(whole[after] ?? ' ');
  };
};

export function maskText(text) {
  const input = String(text);
  const isJsonValue = jsonValueFinder();
  let json;
  // Quotes a label when the match is a bare value of JSON text, and leaves it as it is otherwise.
  const hide = (m, args, label) => {
    const [offset, whole] = args.slice(-2);
    json ??= isJson(input);
    return json && isJsonValue(whole, offset, m.length) ? `"${label}"` : label;
  };
  const first = input
    // Secrets with a clear shape. These run first so a later, looser
    // pattern cannot partially rewrite (and thereby expose) one.
    .replace(/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----(?:(?!-----BEGIN )[\s\S])*?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
      '[private key hidden]')
    .replace(JWT, '[secret hidden]')
    .replace(/(?<![A-Z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Z0-9])/g, '[secret hidden]')
    .replace(GITHUB_TOKEN, '[secret hidden]')
    .replace(LIVE_KEY, '[secret hidden]')
    .replace(EMAIL, '[email hidden]')
    // US Social Security numbers: dashed form only, so an undashed nine-digit
    // number is left alone. The area is never 000, 666 or 900-999, the group
    // never 00 and the serial never 0000.
    .replace(SSN, '[SSN hidden]');
  // IBANs: only ones whose check digits pass, spaced or unspaced. Before
  // cards and phones, which could otherwise hide part of one.
  return hideIbans(first)
    // Payment cards: 13-19 digits that pass the Luhn check.
    .replace(CARD, (m, ...a) => {
      const d = m.replace(/\D/g, '');
      return luhnValid(d) ? hide(m, a, `[card hidden, ends ${last4(d)}]`) : m;
    })
    // Aadhaar: 12 digits, first is 2-9, Verhoeff check digit.
    .replace(AADHAAR, (m, ...a) => {
      const d = m.replace(/\D/g, '');
      return verhoeffValid(d) ? hide(m, a, `XXXX XXXX ${last4(d)}`) : m;
    })
    // PAN: the fourth letter is the holder type. A GSTIN contains a PAN.
    .replace(PAN,
      (m) => (m.length === 15 ? '[GSTIN hidden]' : m.length === 10 ? '[PAN hidden]' : m))
    // Phone: international numbers, and 10-digit Indian mobiles.
    .replace(PHONE, '[phone hidden]')
    // Canadian SIN: three groups of three, dashes or spaces, Luhn check
    // digit. Ungrouped nine digits and wrong check digits are left alone.
    // 0- and 8-series are masked too: CRA tax and business numbers. After PHONE, so an international
    // number ending in a SIN-shaped group is masked whole as a phone.
    .replace(SIN, (m, ...a) => (luhnValid(m.replace(/\D/g, '')) ? hide(m, a, '[SIN hidden]') : m))
    // UK National Insurance numbers: two prefix letters, six digits and a
    // suffix letter A-D, spaced or unspaced. Some prefix letters and pairs
    // are never issued, so those shapes are left alone.
    .replace(NI_NUMBER, '[NI number hidden]')
    .replace(INDIAN_MOBILE, (m, ...a) => hide(m, a, '[phone hidden]'));
}
