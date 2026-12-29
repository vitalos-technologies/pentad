// Quotes and comments in one pass: whichever opens first wins, as in SQLite. A comment left open runs to the end.
const QUOTED_OR_COMMENT = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
/** The statements alone: a quoted text is empty, a comment is a space, and a quoted name is the name. */
const bare = sql => sql.replace(QUOTED_OR_COMMENT, m => (m[0] === "'" ? "''" : m.startsWith('--') || m.startsWith('/*') ? ' ' : m.slice(1, -1)));

/**
 * What a migration would do to the journal that no migration may do: take a guard away, or change, delete or replace rows.
 * A guard is only ever added to. `tables` are the journal tables there before it, `guards` the triggers on them.
 */
export function journalChanges(sql, tables, guards) {
  const all = bare(sql).replace(/\bmain\s*\.\s*/gi, '');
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
