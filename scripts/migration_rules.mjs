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

/** In the first deploy, so no code ran before them. AFTER THAT DEPLOY, THE ONE TO PREVIEW, THIS LIST NEVER GROWS: a file added
 *  to it would skip the rule. `grownSinceDeploy` holds that. */
export const BEFORE_FIRST_DEPLOY = [
  '0001_init.sql', '0002_idempotency_keys.sql', '0003_journal_guard.sql', '0004_loss_days_views_news.sql', '0005_ai_spend.sql', '0006_name_source.sql', '0007_passkeys_rounds.sql',
  '0008_quantity_above_zero.sql', '0009_listed_splits.sql', '0010_publications.sql', '0011_events_and_guards.sql', '0014_value_lines.sql', '0015_indexes.sql',
];

/**
 * The files on the list now that were not on it when anything was first allowed to deploy, read from the repository's own history.
 * Turning deploys off again later changes nothing of that. Null when the history is not all here, so nobody can tell.
 */
export function grownSinceDeploy(now, git) {
  if (git('rev-parse', '--is-shallow-repository').trim() !== 'false') return null;
  // Along main alone: the moment is the merge, and not the commit of a branch that may have started long before it.
  const first = git('log', '--first-parent', '--reverse', '--format=%H', '--', '.github/deploy-expected').split('\n').filter(Boolean).find(c => {
    try { return git('show', `${c}:.github/deploy-expected`).trim() !== 'off'; } catch { return false; } // taken away in that commit
  });
  if (!first) return [];
  const then = /BEFORE_FIRST_DEPLOY = \[([^\]]*)\]/.exec(git('show', `${first}:scripts/migration_rules.mjs`))?.[1] ?? '';
  return now.filter(f => !then.includes(`'${f}'`));
}

/**
 * The files in the order in which the live databases had them: as each came into main, and those of one merge by their numbers. A lower number can come in
 * after a higher one, and is applied then (0019 and 0020 came after 0027). Null when the history is not all here.
 */
export function liveOrder(files, folder, git) {
  if (git('rev-parse', '--is-shallow-repository').trim() !== 'false') return null;
  const came = git('log', '--first-parent', '--diff-filter=A', '--format=', '--name-only', '--reverse', '--', folder).split('\n').map(f => f.split('/').at(-1)).filter(f => files.includes(f));
  return [...new Set([...came, ...files])];
}

/** All that a database is made of, the same whichever column came first. */
export const madeOf = db => db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all().map(r => JSON.stringify([r.type, r.name,
  r.type === 'table' ? db.prepare(`PRAGMA table_xinfo("${r.name}")`).all().map(c => JSON.stringify([c.name, c.type, c.notnull, c.dflt_value, c.pk, c.hidden])).sort() : r.sql]));

/** A table's definition up to its last bracket, without the differences that mean nothing. SQLite writes a new column at its end. */
const plain = sql => sql.replace(/--[^\n]*/g, ' ').replace(/^(\s*CREATE\s+TABLE\s+)"(\w+)"/i, '$1$2').replace(/\s+/g, ' ').replace(/ ?\)[^)]*$/, '').trim();

/** What the code can see of a database: each table and view with its real columns, its keys and its triggers. */
export function shapeOf(db) {
  const rows = db.prepare("SELECT type, name, tbl_name AS on_, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all();
  return {
    things: new Map(rows.filter(r => r.type === 'table' || r.type === 'view').map(r => [r.name, {
      type: r.type, sql: plain(r.sql), columns: new Map(db.prepare(`PRAGMA table_xinfo("${r.name}")`).all().map(c => [c.name, c])),
      unique: new Set(r.type === 'view' ? [] : db.prepare(`PRAGMA index_list("${r.name}")`).all().filter(x => x.unique).map(x => `${x.partial ? x.name : ''}(${db.prepare(`PRAGMA index_info("${x.name}")`).all().map(c => c.name).join()})`)),
    }])),
    triggers: new Map(rows.filter(r => r.type === 'trigger').map(r => [r.name, r])),
  };
}

/**
 * DBS-006: a journal table gains only columns that are empty in the rows from before. A default would say something of them that
 * nobody recorded.
 */
export function filledColumns(before, after, journal) {
  return journal.flatMap(name => {
    const old = before.things.get(name), now = after.things.get(name);
    if (!old || !now) return [];
    return [...now.columns].filter(([column, c]) => !old.columns.has(column) && (c.notnull || c.hidden || (c.dflt_value !== null && !/^\(*null\)*$/i.test(c.dflt_value)))).map(([column]) => `adds the column ${column} to the journal table ${name}, which may only gain columns that are empty in its old rows (DBS-006)`);
  });
}

/**
 * What a migration did that the code before it may not survive (OPS-012): that code runs on the new database for a moment at
 * every deploy, and for longer after a way back. Read from the database before and after, not from the words of the file. Taking
 * away or renaming what was there is never right in the same release. A new rule on an old table can be, if that code already
 * keeps to it: then the file says why, on a line of its own that begins with "-- The code before:".
 */
export function breaksTheCodeBefore(before, after, sql) {
  const problems = [], rules = new Set();
  for (const [name, old] of before.things) {
    const now = after.things.get(name);
    if (now?.type !== old.type) { problems.push(`takes away ${name}`); continue; }
    for (const [column, c] of old.columns) {
      const d = now.columns.get(column);
      if (!d) problems.push(`takes the column ${column} away from ${name}`);
      else if (old.type === 'table' && ((d.notnull && !c.notnull) || (d.hidden && !c.hidden) || d.type !== c.type || (d.dflt_value === null && c.dflt_value !== null))) problems.push(`changes the column ${column} of ${name}`);
    }
    if (old.type === 'view') continue;
    for (const [column, d] of now.columns) if (!old.columns.has(column) && d.notnull && (d.dflt_value === null || /^\(*null\)*$/i.test(d.dflt_value))) problems.push(`adds the column ${column} to ${name}, which the code before does not fill`);
    // Any other change of the definition than columns at its end can hold a new CHECK, and so can such a column. A unique key that
    // was not there refuses rows as well.
    const added = now.sql.startsWith(old.sql) ? now.sql.slice(old.sql.length) : null;
    if (added === null || /\b(?:CHECK|REFERENCES|GENERATED)\b/i.test(added) || [...now.unique].some(k => !old.unique.has(k))) rules.add(name);
  }
  for (const [name, t] of after.triggers) if (before.things.has(t.on_) && before.triggers.get(name)?.sql !== t.sql) rules.add(t.on_);
  if (rules.size && !/^-- The code before: \S.{19,}$/m.test(sql)) problems.push(`has a new rule on ${[...rules].join(', ')} and no line "-- The code before: <why it still runs>"`);
  return problems;
}
