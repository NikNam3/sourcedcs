// A reader for DCS's Config/Effects/clouds.lua (from-clouds-lua.ts): the value of one top-level assignment
// (`clouds = { ... }`), a table constructor of tables, numbers, booleans and strings. Strings may be wrapped in the
// localisation call `_('...')` and joined with `..`, both of which it evaluates. Anything else in that value (another
// call, an expression, a variable) is refused with the line, never guessed: the file is DCS's, read once by hand, and a
// refusal means DCS changed its format. What follows the value (the file ends with a Lua function) is never read.

export type LuaValue = number | string | boolean | LuaValue[] | { [key: string]: LuaValue };

type Token = { kind: 'name' | 'number' | 'string' | 'punct' | 'unreadable'; text: string; line: number };

const PUNCT = ['..', '=', '{', '}', '(', ')', ',', ';', '[', ']'];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  while (i < source.length) {
    const c = source[i] ?? '';
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (source.startsWith('--[[', i)) {
      const end = source.indexOf(']]', i);
      const skipped = source.slice(i, end === -1 ? source.length : end + 2);
      line += skipped.split('\n').length - 1;
      i += skipped.length;
      continue;
    }
    if (source.startsWith('--', i)) {
      const end = source.indexOf('\n', i);
      i = end === -1 ? source.length : end;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let text = '';
      while (j < source.length && source[j] !== c) {
        if (source[j] === '\\') {
          const e = source[j + 1] ?? '';
          text += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          j += 2;
        } else {
          if (source[j] === '\n') break;
          text += source[j] ?? '';
          j++;
        }
      }
      tokens.push({ kind: 'string', text, line });
      i = j + 1;
      continue;
    }
    const number = /^-?\d+(\.\d+)?([eE][-+]?\d+)?/.exec(source.slice(i));
    if (number !== null && (c === '-' || /\d/.test(c))) {
      tokens.push({ kind: 'number', text: number[0], line });
      i += number[0].length;
      continue;
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
    if (name !== null) {
      tokens.push({ kind: 'name', text: name[0], line });
      i += name[0].length;
      continue;
    }
    const punct = PUNCT.find((p) => source.startsWith(p, i));
    // Something the reader does not know: a refusal only if the value being read reaches it.
    tokens.push({ kind: punct === undefined ? 'unreadable' : 'punct', text: punct ?? c, line });
    i += punct === undefined ? 1 : punct.length;
  }
  return tokens;
}

/** The value of the top-level assignment `name = <value>` (a line that starts with `name =`). */
export function readLuaAssignment(source: string, name: string): LuaValue {
  const start = new RegExp(`^${name}\\s*=`, 'm').exec(source);
  if (start === null) throw new Error(`clouds.lua: no line starts with ${name} =`);
  const before = source.slice(0, start.index).split('\n').length - 1;
  const tokens = tokenize(source.slice(start.index + start[0].length)).map((t) => ({ ...t, line: t.line + before }));
  let at = 0;
  const peek = (): Token | undefined => tokens[at];
  const fail = (what: string): never => {
    const t = peek();
    const found = t === undefined ? '' : `, found ${JSON.stringify(t.text)}`;
    throw new Error(`clouds.lua line ${String(t?.line ?? 'end')}: ${what}${found}`);
  };
  const take = (text: string): void => {
    if (peek()?.text !== text) fail(`expected ${JSON.stringify(text)}`);
    at++;
  };

  function stringPart(): string {
    const t = peek();
    if (t?.kind === 'string') {
      at++;
      return t.text;
    }
    if (t?.kind === 'name' && t.text === '_' && tokens[at + 1]?.text === '(') {
      at += 2;
      const inner = stringExpr();
      take(')');
      return inner;
    }
    return fail('expected a string');
  }

  function stringExpr(): string {
    let text = stringPart();
    while (peek()?.text === '..') {
      at++;
      text += stringPart();
    }
    return text;
  }

  function value(): LuaValue {
    const t = peek();
    if (t === undefined) return fail('expected a value');
    if (t.text === '{') return table();
    if (t.kind === 'number') {
      at++;
      return Number(t.text);
    }
    if (t.kind === 'name' && (t.text === 'true' || t.text === 'false')) {
      at++;
      return t.text === 'true';
    }
    if (t.kind === 'string' || (t.kind === 'name' && t.text === '_')) return stringExpr();
    return fail('expected a table, number, boolean or string');
  }

  function table(): LuaValue {
    take('{');
    const named: Record<string, LuaValue> = {};
    const listed: LuaValue[] = [];
    while (peek()?.text !== '}') {
      const t = peek();
      if (t?.kind === 'name' && tokens[at + 1]?.text === '=') {
        at += 2;
        named[t.text] = value();
      } else if (t?.text === '[') {
        at++;
        const key = value();
        const name =
          typeof key === 'string' || typeof key === 'number' ? String(key) : fail('expected a string or number key');
        take(']');
        take('=');
        named[name] = value();
      } else listed.push(value());
      if (peek()?.text === ',' || peek()?.text === ';') at++;
      else if (peek()?.text !== '}') fail('expected "," or "}"');
    }
    take('}');
    if (listed.length > 0 && Object.keys(named).length > 0) fail('a table mixes a list and named fields');
    return listed.length > 0 ? listed : named;
  }

  return value();
}
