// The words an article may be made of (INT-072). A list of what is allowed, and not of what isn't: a cause, an opinion, a colour or a stronger word for a move has to be
// on a fact the sentence names, or the sentence goes. Figures, times, measures and words for a way are read by scan.ts and are not here.
const list = (s: string): string[] => s.split(/\s+/).filter(Boolean);

/** Words that state nothing by themselves. */
export const PLAIN: ReadonlySet<string> = new Set(list(`
a an the this that these those it its they their them there here which who whose what when where while whereas and or but both each every either all other others another one ones
in on at to for from by with of into between across over during through until within than as against out off about per under
is are was were be been being am has have had having do does did
said says say saying according state states stated show shows showed shown showing give gives gave given put puts giving
publish publishes published publishing publication release releases released report reports reported reporting announce announces announced announcement announcements account accounts
stand stands stood come comes came coming go goes went gone going leave leaves left make makes made making take takes took taken bring brings brought reach reaches reached
begin begins began start starts started end ends ended ending close closes closed closing open opens opened remain remains remained stay stays stayed follow follows followed
measure measures measured cover covers covered count counts counted compare compares compared comparing comparison include includes included including describe describes described
mean means meant know knows known use uses used track tracks tracked hold holds held refer refers referred move moves moved movement movements
figure figures number numbers rate rates reading readings level levels point points total totals share shares part parts amount amounts size list series record records
new newest latest recent last earlier later next previous prior then again still also too already yet before ahead early late
full whole same single separate different own long longer longest short shorter shortest term terms
day days week weeks month months quarter quarters year years time times morning afternoon evening hour hours date dates calendar period periods half
united national american government governments federal public official officially office offices bureau department agency board committee body
market markets economic economy consumer consumers household households price prices cost costs pay pays paid paying money debt borrow borrows borrowed borrowing lend lending loan loans
people person work works worked working worker workers looking employer employers company companies business businesses goods services service
change changes changed changing difference side sides pair both together apart alone above
order way turn turned range result results here
decision decisions decide decides meeting meetings meet meets statement statements event events schedule scheduled due set will
percentage percent annual monthly weekly daily quarterly yearly data maturity maturities return returns bond bonds note notes bill bills yield yields
seasonally adjusted average
`));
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
export const NOT = /\b(?:not|no|never|nor|neither|none|without|cannot|\w+n't|nothing)\b/i;
