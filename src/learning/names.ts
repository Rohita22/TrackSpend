/** Turning a piece of bank text into a shop or person name and a matching key. */

/** Spaces and punctuation are left out, so a name wrapped or glued differently still matches. */
export function toKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** Spellings that plain capitalising gets wrong, looked up by key. */
const WHOLE_NAMES: Record<string, string> = {
  fairprice: "FairPrice",
  fairpricextra: "FairPrice Xtra",
  fairpricefinest: "FairPrice Finest",
  simbatelecom: "Simba Telecom",
};
const WORDS: Record<string, string> = {
  fairprice: "FairPrice",
  mcdonalds: "McDonald's",
  "mcdonald's": "McDonald's",
  kfc: "KFC",
  ntuc: "NTUC",
  atm: "ATM",
};

/** Longer words that stay capitals. Listed, because a cut word such as "SCH" has no vowel either. */
const ACRONYMS = new Set(["AMK", "CCP", "DBS", "HDB", "JEM", "MRT", "NTUC", "NUS", "NTU", "OCBC", "SMU", "UOB"]);
/** Two letters without a vowel that are ordinary words or surnames. */
const NOT_ACRONYMS = new Set(["DR", "MR", "MS", "NG", "PL", "RD", "ST"]);

/** A mall code is a short vowel-less ending after a hyphen, as in "KREME-CCP". */
function isAcronym(word: string, mallCode: boolean): boolean {
  if (!/^[A-Z]{2,4}$/.test(word) || NOT_ACRONYMS.has(word)) return false;
  if (ACRONYMS.has(word)) return true;
  return (word.length === 2 || mallCode) && !/[AEIOUY]/.test(word);
}

/** Chains whose name may be followed straight away by "-BRANCH". */
const CHAINS = /^(fairprice|cheers|7-eleven|mcdonald'?s|kfc|starbucks|guardian|watsons)\b/i;

/** Joins printed lines. A wrap inside a number, or a stray one or two letters, is glued back. */
export function joinWrapped(lines: string[]): string {
  let out = "";
  let previous = "";
  for (const line of lines) {
    const glue =
      (/\d$/.test(out) && /^\d/.test(line)) ||
      /\*$/.test(out) ||
      (previous.length >= 24 && /^[a-z]{1,2}$/i.test(line) && !/^[sdo]$/i.test(line));
    out = out === "" ? line : glue ? out + line : `${out} ${line}`;
    previous = line;
  }
  return out;
}

function stripProcessor(s: string): string {
  s = s.replace(/^[A-Z0-9]{1,8}\s?\*\*\s*/i, "");
  s = s.replace(/^(SMP|SQ|NETS|SPP|PAYPAL|FAVEPAY|STRIPE|ATOME|2C2P)\s?\*\s*/i, "");
  // "NAME*reference": drop the reference. A word after "*" names a product and is kept.
  const [head = "", ...tail] = s.split("*");
  let out = head.trim();
  for (const part of tail) {
    const first = part.trim().split(/\s+/)[0] ?? "";
    if (first.length < 2 || /\d/.test(first)) break;
    out = `${out} ${part.trim()}`;
  }
  // "Google GOOGLE*ONE": the company is printed twice.
  return tail.length ? out.replace(/(?<![\p{L}\p{N}])(\p{L}{3,})(\s+\1)+(?![\p{L}\p{N}])/giu, "$1") : out;
}

function stripBranch(s: string): string {
  s = s.replace(/(?<=\S)\s*@.*$/, "");
  s = s.replace(/(?<=\S)(\s+-|-\s+|\s+-\s+).*$/, "");
  const attached = /^(.*?\p{L}{2,})-(\p{L}.*)$/u.exec(s);
  if (attached) {
    const [, head = "", tail = ""] = attached;
    const manyWords = /\S\s+\S/.test(head) && /\S\s+\S/.test(tail);
    if (manyWords || (CHAINS.test(head) && !/^7$/.test(head))) return head;
  }
  return s;
}

export function cleanName(text: string): string {
  let s = text.replace(/\s+/g, " ").trim();
  s = s.replace(/\b(?:x{2,}|\*{2,})[- ]?\d{4}\b/gi, " ");
  s = s.replace(/\b(?:\d{4}[- ]){3}\d{4}\b/g, " ");
  s = s.replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, " ");
  s = s.replace(/\b(?:SGD|MYR|USD)\s?[\d,]+\.\d{2}\b/g, " ");
  s = stripProcessor(s.trim());
  // A lone trailing S, D or O is noise from the statement.
  s = s.replace(/(\s+[SDO])+\s*$/, "");
  // Trailing size or plan codes such as "14M".
  s = s.replace(/(?<=\S)(\s+\d{1,4}[A-Z])+$/i, "");
  s = stripBranch(s.trim());
  // Company endings, including ones cut short or glued to the name.
  s = s.replace(/(?<=\S)\s+P ?T ?E\b.*$/i, "");
  s = s.replace(/(?<=\S)\s*PTE\.?\s*LTD\.?.*$/i, "");
  s = s.replace(/(?<=\S)\s+(L ?T ?D|LIMITED|LLP|SDN\.? ?BHD)\b.*$/i, "");
  const noBrackets = s.replace(/\([^)]*\)?/g, " ").trim();
  if (noBrackets) s = noBrackets;
  // Reference numbers, store numbers, unit numbers and a trailing country.
  s = s.replace(/\b[A-Z]{0,4}\d{5,}[A-Z0-9_]*/gi, " ").trim();
  s = s.replace(/(?<=\S)\s*#.*$/, "");
  s = s.replace(/(?<=\S)(\s+\d{3,})+$/, "");
  s = s.replace(/(?<=\S)\s+(SINGAPORE|SINGAPOR|SGP|SG)$/i, "");
  s = s.replace(/(\s+[SDO])+\s*$/, "");
  return s.replace(/\s+/g, " ").replace(/^[\s\-*.,:&@/_]+|[\s\-*,:&@/_.]+$/g, "");
}

export function displayName(name: string, person = false): string {
  const whole = WHOLE_NAMES[toKey(name)];
  if (whole) return whole;
  return name
    .split(" ")
    .map((word) => {
      const known = WORDS[word.toLowerCase()];
      if (known) return known;
      if (/\p{Ll}/u.test(word) && /\p{Lu}/u.test(word)) return word;
      return word
        .split(/([-/.&+])/)
        .map((part, i, parts) => {
          const mallCode = parts[i - 1] === "-" && i === parts.length - 1;
          if (!person && isAcronym(part, mallCode)) return part;
          return part.toLowerCase().replace(/^\p{L}/u, (c) => c.toUpperCase());
        })
        .join("");
    })
    .join(" ");
}
