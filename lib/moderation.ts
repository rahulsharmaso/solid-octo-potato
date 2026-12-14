/**
 * First-pass IP filter for prompts and specs. It blocks well-known third-party
 * brands, sports leagues and character franchises. It is NOT a legal review:
 * a production system needs a maintained trademark list, image checks on
 * uploaded artwork, and a human review queue.
 */
const BLOCKED = [
  'nike', 'adidas', 'puma', 'reebok', 'under armour', 'new balance', 'supreme', 'gucci', 'louis vuitton', 'lv monogram',
  'prada', 'balenciaga', 'off-white', 'stussy', 'bape', 'champion', 'the north face', 'levi', 'zara', 'h&m',
  'disney', 'marvel', 'dc comics', 'pokemon', 'pokémon', 'pikachu', 'mickey', 'spider-man', 'spiderman', 'batman',
  'superman', 'harry potter', 'star wars', 'naruto', 'one piece', 'dragon ball', 'hello kitty', 'minecraft',
  'nba', 'nfl', 'fifa', 'ipl', 'bcci', 'manchester united', 'real madrid', 'barcelona fc', 'ferrari', 'coca-cola', 'pepsi',
  'khadi', 'phulkari', 'banarasi', 'jamdani', 'kanjeevaram', 'patola',
]

export interface ModerationResult {
  ok: boolean
  hits: string[]
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PATTERNS = BLOCKED.map((term) => ({ term, re: new RegExp(`(^|[^a-z0-9])${escapeRe(term)}([^a-z0-9]|$)`, 'i') }))

export function moderateText(...texts: string[]): ModerationResult {
  const joined = texts.join(' \n ')
  const hits = PATTERNS.filter((p) => p.re.test(joined)).map((p) => p.term)
  return { ok: hits.length === 0, hits }
}
