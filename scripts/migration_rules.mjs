// Quotes and comments in one pass: whichever opens first wins, as in SQLite. A comment left open runs to the end.
const QUOTED_OR_COMMENT = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
/**
 * The statements alone: a comment is a space. What stands in quotes, of any of the four kinds, is one neutral word, unless
 * it is exactly one of `names`: SQLite takes a table's name in any of them, and other words in quotes are never commands.
 */
const bare = (sql, names) => sql.replace(QUOTED_OR_COMMENT, m => {
  if (m.startsWith('--') || m.startsWith('/*')) return ' ';
  const inside = m.slice(1, -1).toLowerCase();
  return names.has(inside) ? ` ${inside} ` : ' quoted ';
});

/**
 * What a migration would do to the journal that no migration may do: take a guard away, or change, delete or replace rows.
 * A guard is only ever added to. `tables` are the journal tables there before it, `guards` the triggers on them.
 */
export function journalChanges(sql, tables, guards) {
  const names = new Set(['main', 'writable_schema', ...tables, ...guards].map(n => n.toLowerCase()));
  const all = bare(sql, names).replace(/\bmain\s*\.\s*/gi, '');
  // What a new trigger says it will do is not done now.
  const text = all.replace(/\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b[\s\S]*?\bBEGIN\b[\s\S]*?;\s*END\b/gi, ' ');
  const problems = [];
  // It skips a row without a word, and a journal that lost one would look whole.
  if (/\bRAISE\s*\(\s*IGNORE\b/i.test(all)) problems.push('has RAISE(IGNORE), which leaves a row out silently');
  const has = (list, name) => list.some(x => x.toLowerCase() === name.toLowerCase());
  const each = (pattern, list, says) => { for (const [, name] of text.matchAll(pattern)) if (has(list, name)) problems.push(`${says} ${name}`); };
  each(/\bDROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?(\w+)/gi, guards, 'takes away the guard');
  each(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(\w+)/gi, tables, 'drops the journal table');
  each(/\bALTER\s+TABLE\s+(\w+)\s+(?:DROP|RENAME)\b/gi, tables, 'drops or renames part of the journal table');
  each(/\bUPDATE\s+(?:OR\s+\w+\s+)?(\w+)/gi, tables, 'has UPDATE on the journal table');
  each(/\bDELETE\s+FROM\s+(\w+)/gi, tables, 'has DELETE on the journal table');
  each(/\bREPLACE\s+INTO\s+(\w+)/gi, tables, 'has REPLACE on the journal table');
  each(/\bINTO\s+(\w+)[^;]*\bDO\s+UPDATE\b/gi, tables, 'has DO UPDATE on the journal table');
  if (/\bwritable_schema\b/i.test(text)) problems.push('writes to the schema itself');
  return problems;
}

/** Every migration up to this one is in the first deploy, so no code ran before it. */
export const FIRST_DEPLOY = 15;

/**
 * What a migration does that the code before it may not survive (OPS-012): that code runs on the new database for a moment
 * at every deploy, and for longer after a rollback. Taking away or renaming what was there is never right in the same
 * release. A new rule on an old table can be, if that code already keeps to it: then the file says why, on a line of its
 * own that begins with "-- The code before:". `there` are the tables and views before it.
 */
export function breaksTheCodeBefore(sql, there) {
  const all = bare(sql, new Set(['main', ...there].map(n => n.toLowerCase()))).replace(/\bmain\s*\.\s*/gi, '');
  const text = all.replace(/\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b[\s\S]*?\bBEGIN\b[\s\S]*?;\s*END\b/gi, ' ');
  const has = name => there.some(x => x.toLowerCase() === name.toLowerCase()), problems = [], rules = [];
  const made = new Set([...text.matchAll(/\b(?:CREATE\s+(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?|RENAME\s+TO\s+)(\w+)/gi)].map(m => m[1].toLowerCase()));
  for (const [, name] of text.matchAll(/\bDROP\s+(?:TABLE|VIEW)\s+(?:IF\s+EXISTS\s+)?(\w+)/gi)) if (has(name) && !made.has(name.toLowerCase())) problems.push(`takes away ${name}`);
  for (const [, name, what] of text.matchAll(/\bALTER\s+TABLE\s+(\w+)\s+(DROP|RENAME)\b/gi)) if (has(name)) problems.push(`${what.toLowerCase() === 'drop' ? 'takes a column away from' : 'renames'} ${name}`);
  for (const [, name, column] of text.matchAll(/\bALTER\s+TABLE\s+(\w+)\s+ADD\b([^;]*)/gi)) if (has(name)) {
    if (/\bNOT\s+NULL\b/i.test(column) && !/\bDEFAULT\b/i.test(column)) problems.push(`adds a column to ${name} that the code before does not fill`);
  }
  for (const [, name] of all.matchAll(/\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b[\s\S]*?\bON\s+(\w+)[\s\S]*?\bBEGIN\b[\s\S]*?;\s*END\b/gi)) if (has(name)) rules.push(name);
  for (const [, name] of text.matchAll(/\bCREATE\s+UNIQUE\s+INDEX\b[^;]*?\bON\s+(\w+)/gi)) if (has(name)) rules.push(name);
  if (rules.length && !/^-- The code before: \S.{19,}$/m.test(sql)) problems.push(`has a new rule on ${[...new Set(rules)].join(', ')} and no line "-- The code before: <why it still runs>"`);
  return problems;
}
