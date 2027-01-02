// The words an article may be made of (INT-072). A list of what is allowed, and not of what isn't: a cause, an opinion, a colour, a stronger word for a move and what somebody is, has or did have to be
// on a fact the sentence names, or the sentence goes. Figures, times, measures and words for a way are read by scan.ts and are not here.
const list = (s: string): string[] => s.split(/\s+/).filter(Boolean);

/** Words that state nothing by themselves: small ones, and those for figures, times and publishing. */
export const PLAIN: ReadonlySet<string> = new Set(list(`
a an the this that these those it its they their them there here which who whom whose what when where while whereas and or but both either all other others one ones
in on at to for from by with of into between across over during through until within than as against out off about
is are was were be been being am has have had having do does did also too
said says say saying according stated show shows showed shown showing
publish publishes published publishing publication release releases released report reports reported reporting announce announces announced announcement announcements
compare compares compared comparing comparison difference
figure figures number numbers rate rates reading readings level levels point points total totals amount amounts series way data percentage percent
new newest latest recent earlier next previous prior before ahead same above come comes
day days week weeks month months quarter quarters year years time morning afternoon evening period periods
maturity maturities scheduled due will american office
`));
/** "Official" says what sort of figure it is. By itself it would be a person, and so it stands right before the word for what was published. */
export const OFFICIAL = /^ (?:US )?(?:inflation |unemployment |jobs |growth )?(?:figures?|numbers?|rates?|readings?|data|series|releases?(?= of\b)|release|report|estimate|announcements?|publications?)(?![\w'-])/i;
/** What a figure does. Said of anything else, it states something. So it has to stand in one piece with a figure or a way. */
export const BESIDE_A_FIGURE: ReadonlySet<string> = new Set(list('stand stands stood came coming go goes went going put puts end ends ended ending reach reaches reached move moves moved movement movements'));
/** Words for what a measure is. They belong to a line that explains one, and nowhere else. */
export const EXPLAINING: ReadonlySet<string> = new Set(list('measure measures count counts cover covers describe describes include includes mean means refer refers'));
/** One word in its several forms. Who somebody is, what they have and what they do counts only when a line the sentence names says it, and then in any of these. */
const FORMS = new Map('yield yields|economy economic|pay pays paid paying|household households|government governments|employer employers|worker workers|person people|work works worked working|borrow borrows borrowed borrowing|lend lends lent lending|loan loans|price prices|service services|bank banks|set sets setting|change changes changed changing|decide decides decided decision decisions|meet meets meeting meetings'.split('|').flatMap(l => { const all = list(l); return all.map(w => [w, all] as const); }));
export const oneForm = (w: string): string => FORMS.get(w)?.[0] ?? w;
export const hasForm = (words: ReadonlySet<string>, w: string): boolean => words.has(w) || (FORMS.get(w)?.some(f => words.has(f)) ?? false);
/** Left out of the list on purpose, with the reason the writer is told. What is in none of these is simply a word that no fact bears out. */
export const REASONS: readonly [why: 'a cause' | 'advice' | 'an opinion' | 'a forecast' | 'a price' | 'words to a reader' | 'a day that moves' | 'what is missing', re: RegExp][] = [
  ['a cause', /\b(?:because|since then|due to(?! (?:announce|publish|release|decide|meet|give|come|report|end|start|begin|say|be)\b)|owing to|thanks to|as a result|result(?:s|ed|ing) (?:in|from)|caus(?:e|es|ed|ing)|led to|leading to|driven|drove|driving|fuell?ed|push(?:ed|es|ing)|pull(?:ed|s|ing)|lift(?:ed|s|ing)|boost\w*|help(?:ed|s|ing)|weigh(?:ed|s|ing)?|hit by|amid|despite|although|though|so that|therefore|thus|hence|reflect\w*|trigger\w*|after|following|in response|on the back of|so)\b/i],
  ['advice', /\b(?:should|must|ought|worth|consider\w*|recommend\w*|advis\w*|time to|opportunit\w*|avoid|attractive|cheap|expensive|bargain|undervalued|overvalued|invest(?:ors?|ing|ment)?|traders?|shareholders should)\b/i],
  ['a forecast', /\b(?:expect\w*|forecast\w*|predict\w*|likely|unlikely|probabl[ey]|may|might|could|would|can|suggest\w*|signal\w*|point(?:s|ed|ing) to|hint\w*|seem\w*|appear\w*|outlook|on track|on course|heading|set to|poised|hope\w*|fear\w*|risk\w*|if|whether|perhaps|possibly)\b/i],
  ['an opinion', /\b(?:good|bad|better|worse|best|worst|strong\w*|weak\w*|healthy|robust|solid|surpris\w*|sharp\w*|slight\w*|steep\w*|dramatic\w*|significant\w*|notabl\w*|remarkabl\w*|impressive\w*|disappoint\w*|worr\w*|concern\w*|welcome|relief|pressure\w*|hot|cool\w*|stubborn\w*|sticky|resilien\w*|big(?:ger|gest)?|large(?:r|st)?|small(?:er|est)?|modest\w*|huge|tiny|key|crucial|important\w*|closely|watched|only|just|even|merely|at last|finally)\b/i],
  ['a price', /\b(?:stocks?|shares?|wall street|index(?:es)?|futures|dollar|bitcoin|coins?|rall(?:y|ied)|sell-?off|market(?:s)? (?:rose|fell|reacted|cheered))\b/i],
  ['words to a reader', /\b(?:you|your|we|our|us|i|my|let's|reader|readers|fact sheet|sheet|facts?|source says|ai|model|claude|article|instructions?|pentad)\b/i],
  ['a day that moves', /\b(?:today|tonight|yesterday|tomorrow|overnight|this (?:week|month|year|morning|afternoon|evening|quarter)|last (?:week|month|year|night|quarter)|next (?:week|month|year|quarter)|now|currently|recently|lately|so far)\b/i],
  ['what is missing', /\b(?:not (?:given|known|stated|disclosed|available|said)|no (?:figure|detail|further|reason|information|word)|unknown|unclear|without (?:a|any|further|giving)|did not (?:say|give|state)|does not (?:say|give|state)|missing|unavailable)\b/i],
];
/** Words of an office that isn't the one behind the fact would put its figure in somebody else's mouth. */
export const OFFICE: Record<string, string> = {
  fed: 'Federal Reserve Board Fed Open Market Committee Governors FOMC', treasury: 'Treasury Department', bls: 'Bureau of Labor Statistics BLS Department', bea: 'Bureau of Economic Analysis BEA Department Commerce',
};
export const FUTURE = /\b(?:due|will|next|ahead|scheduled|to come|(?:is|are) to|comes?|set for|on the calendar|decides|meets|publishes|announces)\b/i;
/** In a headline "decides" may be of yesterday. Of a thing to come it is said with its day. */
export const PRESENT = /^(?:decides|meets|publishes|announces|comes?)$/i;
/** Words that tell a thing as done. Of what is still to come they are refused, unless it says "to be announced", or "is announced" with the day. */
export const DONE = /\b(?:was|were|had|did|ha(?:s|ve) come|decided|met|set(?! for\b)|changed|stated|announced|published|released|reported|showed|shown|came|went|gone|put|ended|reached|moved|stood|(?<!\b(?:due|be|comes?|coming) )out|here)\b/gi;
export const NOT = /\b(?:not|no|never|nor|neither|none|without|cannot|\w+n't|nothing)\b/i;
