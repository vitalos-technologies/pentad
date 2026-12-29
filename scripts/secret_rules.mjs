// What must never be in this repository. SECRETS is also run over every answer the Worker gives (SEC-003).
const NAME = '[\\w-]*(?:secret|token|passw(?:or)?d|api[_-]?key|private[_-]?key|access[_-]?key|key[_-]?id|credential)[\\w-]*';
// A value counts when it mixes letters and digits: a name or a word does not.
const MIXED = min => `(?=[A-Za-z+/_=-]*\\d)(?=[\\d+/_=-]*[A-Za-z])[A-Za-z0-9+/_=-]{${min},}`;

export const RULES = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/],
  ['Alpaca key id', /\b(PK|AK|CK)[A-Z0-9]{18}(?:[A-Z0-9]{6})?\b/],
  ['CoinGecko key', /\bCG-[A-Za-z0-9]{24}\b/],
  ['signed token', /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/],
  ['password in a web address', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"`]*:[^\s/@'"`<>{}$]{3,}@/i],
  ['Cloudflare account id', /\bCLOUDFLARE_ACCOUNT_ID\b["']?\s*[=:,]\s*["'`]?[0-9a-f]{32}\b/i],
  ['live unlock value', new RegExp(`\\bLIVE_UNLOCK\\b["']?\\s*[=:,]\\s*["'\`]?${MIXED(8)}`)],
  // The name of our own sign-in page; the names the tests and docs use belong to nobody.
  ['Cloudflare Access team name', /(?<![\w.-])(?!(?:team|other|other-team|example|your-team)\.)[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com\b/i],
  ['Cloudflare token or service token secret', /\bcf[a-z]{1,4}_[A-Za-z0-9]{40,}/],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._-]{30,}/],
  ['secret in an assignment', new RegExp(`["']?\\b${NAME}["']?\\s*(?::\\s*string\\s*)?[=:]\\s*["'\`]?${MIXED(20)}`, 'i')],
  ['secret in quotes', new RegExp(`["']?\\b${NAME}["']?\\s*(?::\\s*string\\s*)?[=:]\\s*["'\`]${MIXED(12)}["'\`]`, 'i')],
  ['secret passed by name', new RegExp(`["'\`]${NAME}["'\`]\\s*,\\s*["'\`]${MIXED(12)}["'\`]`, 'i')],
];

/** Addresses that belong to nobody: reserved example names, no-reply senders, git remotes and the licence files' authors. */
const NOBODY = /@(?:[\w-]+\.)*(?:example(?:\.\w+)?|invalid|test|localhost)$|^(?:git|noreply|no-reply)@|@users\.noreply\.github\.com$/i;
export const emailsIn = line => (line.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi) ?? []).filter(a => !NOBODY.test(a));

/** A very long line in pieces, because the patterns take far longer than its length. They overlap by more than any value here is long. */
const PIECE = 4000, OVERLAP = 1000;
const pieces = line => (line.length <= PIECE ? [line] : Array.from({ length: Math.ceil((line.length - OVERLAP) / (PIECE - OVERLAP)) }, (_, k) => line.slice(k * (PIECE - OVERLAP), k * (PIECE - OVERLAP) + PIECE)));
const inPiece = text => RULES.find(([, rule]) => rule.test(text))?.[0] ?? (emailsIn(text).length ? 'email address' : null);

/** What a line looks like it gives away, or null. */
export const givesAway = line => { for (const p of pieces(line)) { const what = inPiece(p); if (what) return what; } return null; };
