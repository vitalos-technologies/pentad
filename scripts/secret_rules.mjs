// What a secret looks like. Used by the secrets scan (SEC-002) and by the Worker's contract tests (SEC-003).
export const RULES = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Alpaca key id', /\b(PK|AK|CK)[A-Z0-9]{18}\b/],
  ['Cloudflare API token in an assignment', /CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?[A-Za-z0-9_-]{30,}/],
  ['Cloudflare service token secret', /\bcfast_[A-Za-z0-9]{40,}/],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._-]{30,}/],
  ['secret-looking assignment', /\b[A-Z0-9_]*(SECRET|TOKEN|API_KEY|PRIVATE_KEY|KEY_ID)\b\s*[=:]\s*["']?(?!\$\{|<|FILL_IN|your|xxx|\.\.\.)[A-Za-z0-9+/_-]{20,}/],
];
