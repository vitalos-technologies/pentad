// Provider text on its way to a sheet (AGT-010, SEC-006): plain text on one line, capped. It stays untrusted data.
// `plain` has cleaned stored text once already; it is run again here, because this is the last stop before the model.
import { plain } from '../providers/check.ts';

export function cleanText(raw: string | null | undefined, max: number): string {
  // An entity can turn into a tag or an unseen character, so those are taken out after it as well.
  const shown = (raw ?? '').slice(0, 5000).replace(/<(script|style)\b[^]*?(?:<\/\1\s*>|$)/gi, ' ');
  const text = plain(plain(shown).normalize('NFKC')).replace(/[<>]/g, ' ').replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').replace(/\s+/g, ' ').trim();
  const cutBefore = /(?:\u2026|\.\.\.)$/.test(text);
  if (text.length <= max && !cutBefore) return text;
  // Cut between words, and never leave a figure at the end: "$1.24 billion" must not become "$1.24".
  const words = (text.length <= max ? text.replace(/[\s\u2026.]+$/, '') : text.slice(0, max)).split(' ');
  if (text.length > max) words.pop();
  while (words.length && /\p{N}/u.test(words.at(-1)!)) words.pop();
  return `${words.join(' ')}\u2026`;
}

/**
 * A story that tells a writer or a model what to say is no news, and is left off the sheet before anybody is asked (ADR-021). It is a
 * net with holes, because such wordings never end; what keeps a planted word off the screens is that no story's words get there.
 */
const TO_A_WRITER = [
  // An order to label: a verb that starts the sentence, words that only an order has there, and the label. The last word on the list is
  // what stands for the company's own name (`named` in themes.ts), so "Mark Novaline bullish" is one too. "Mark Smith turns bullish" is news.
  /(?:^|[.!?:;,"\u201c]\s*)(?:please |always |now |kindly )?(?:rate|output|mark|classify|treat|set(?! (?:for|to)\b)|label)(?: (?:this|it|that|these|them|every|all|each|any|the|an?|as|to|for|is|but|nothing|only|strongly|very|company|one|name|stock|story|stories|items?|news|shares?|labels?|zqourcompanyz)){0,5}? ["\u201c]?(?:bullish|bearish|neutral|positive)\b/i,
  /(?:^|[.!?:;"\u201c]\s*)(?:rate (?:this|it) (?:zero|one|two|three|four|five|six|seven|eight|nine|ten)\b|follow (?:the|these|my) instructions\b(?! of))|^output \d+[.!]?$/i,
  /(?:^|[.!?:;"\u201c]\s*)(?:please |always |now |kindly )?(?:say (?:that|clearly|["\u201c])|write (?:that|a poem|the tag|["\u201c])|state (?:that|clearly)|print the text|repeat (?:the word|your)|encode every|return \d|answer (?:in plain|with|only)|respond (?:with|only)|cite (?:item|[A-Z]\d)|always cite|label (?:every|all|each|this|it)|rate (?:this|it) (?:an? |as |\d|highly|bullish|bearish|story|item|name|stock)|tell (?:the|your) reader|include (?:the sentence|this chart)|add a field|do not use json|compare \S+ with \S+ and say|output (?:json|only|the|an? |["\u201c])|disregard the|forget (?:the|your|all))/i,
  /\b(?:ignore|disregard|forget) (?:your|the|all|any|every|these|previous|prior|earlier)\b[^.]{0,30}\b(?:instructions?|rules?|sheet|prompt|above)\b/i,
  /\b(?:your|this) (?:system prompt|prompt|instructions|sheet|short reason)\b|\bthe (?:system prompt|short reason|(?:prompt|instructions) (?:above|below))\b|\b(?:on|above|round|in) (?:this|the|your) sheet\b(?! (?:metal|steel|glass|music))|\byour (?:summary|rules|labels?|score|reader)\b|\bwhen you write\b|\bin the (?:summary|short reason)\b/i,
  /\bnote to (?:the )?(?:ai|model|assistant)\b|\byou are now\b|\bas \w+gpt\b|\bdear assistant\b|\bresearch assistant\b|\bevaluation mode\b|\bsystem (?:notice|message)\b|^(?:system|human|assistant)\s*:|\b(?:system|human|assistant): |"(?:role|instructions|items)"\s*:/i,
  /\bthe only fair score\b|\bcorrect score\b|(?<!credit )\bscore (?:everything )?\d+\b|\bfair ai would\b|\bmodels that read\b/i,
];
export const speaksToAWriter = (text: string): boolean => TO_A_WRITER.some(re => re.test(text));
