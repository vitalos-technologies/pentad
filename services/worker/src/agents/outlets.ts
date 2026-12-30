// Whose news counts (ADR-023). The list is the Owner's: config/trading.json. A story from any other source, or from none, is stored and can
// be shown with its credit; it does not reach a model and does not count for Sentiment.
import trading from '../../../../config/trading.json' with { type: 'json' };

const plainly = (source: string): string => source.trim().toLowerCase();
const TRUSTED = new Set(trading.news.TRUSTED_SOURCES.map(plainly));
/** The provider's own word for where the story is from, whole and exact but for capitals: "Benzinga Insider" is somebody else. */
export const trusted = ({ source }: { source: string | null }): boolean => source !== null && TRUSTED.has(plainly(source));
