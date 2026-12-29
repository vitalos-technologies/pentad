/**
 * What a migration would do to the journal that no migration may do: take a guard away, or change, delete or replace rows.
 * A guard is only ever added to. `tables` are the journal tables there before it, `guards` the triggers on them.
 */
export function journalChanges(sql, tables, guards) {
  const text = sql
    .replace(/--.*$/gm, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''")
    .replace(/["`[\]]/g, '').replace(/\bmain\s*\.\s*/gi, '')
    // What a new trigger says it will do is not done now.
    .replace(/\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b[\s\S]*?\bBEGIN\b[\s\S]*?;\s*END\b/gi, ' ');
  const problems = [];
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
