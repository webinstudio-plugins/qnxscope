// Lines retain their terminators so the patch round-trips CRLF and missing final newlines.
function splitLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

export function buildUnifiedDiff(original, revised, filename = 'system.build') {
  const a = splitLines(original);
  const b = splitLines(revised);
  const hunks = [];
  let i = 0, j = 0;
  function emit(type) {
    const line = type === 'add' ? b[j] : a[i];
    hunks.push({
      type,
      oldLine: type === 'add' ? null : ++i,
      newLine: type === 'del' ? null : ++j,
      text: line.replace(/\r?\n$/, ''),
      eol: line.endsWith('\r\n') ? '\r\n' : line.endsWith('\n') ? '\n' : '',
    });
  }
  while (i < a.length && a[i] === b[j]) emit('context');
  let endA = a.length, endB = b.length;
  while (endA > i && endB > j && a[endA - 1] === b[endB - 1]) { endA--; endB--; }

  // Bound the LCS matrix. A large, heavily rewritten middle becomes one exact replacement.
  const m = endB - j + 1;
  const cells = (endA - i + 1) * m;
  if (cells <= 2_000_000 && endA > i && endB > j) {
    const offset = i * m + j;
    const lcs = new Uint32Array(cells);
    for (let x = endA - 1; x >= i; x--) {
      for (let y = endB - 1; y >= j; y--) {
        const k = x * m + y - offset;
        lcs[k] = a[x] === b[y] ? 1 + lcs[k + m + 1] : Math.max(lcs[k + m], lcs[k + 1]);
      }
    }
    while (i < endA && j < endB) {
      const k = i * m + j - offset;
      emit(a[i] === b[j] ? 'context' : lcs[k + m] >= lcs[k + 1] ? 'del' : 'add');
    }
  }
  while (i < endA) emit('del');
  while (j < endB) emit('add');
  while (i < a.length) emit('context');

  const groups = [];
  let changedLines = 0;
  hunks.forEach((h, index) => {
    if (h.type === 'context') return;
    changedLines++;
    const start = Math.max(0, index - 3);
    const end = Math.min(hunks.length, index + 4);
    if (groups.length && groups.at(-1).end >= start) groups.at(-1).end = end;
    else groups.push({ start, end });
  });
  if (!changedLines) return { changedLines, hunks, unifiedText: '' };

  const quote = s => /[\s"\\]/.test(s) ? JSON.stringify(s) : s;
  const out = [`--- ${quote('a/' + filename)}`, `+++ ${quote('b/' + filename)}`];
  let old = 1, next = 1, at = 0;
  const range = (start, size) => `${size ? start : start - 1},${size}`;
  for (const { start, end } of groups) {
    old += start - at;
    next += start - at;
    const lines = hunks.slice(start, end);
    const oldCount = lines.filter(l => l.type !== 'add').length;
    const newCount = lines.filter(l => l.type !== 'del').length;
    out.push(`@@ -${range(old, oldCount)} +${range(next, newCount)} @@`);
    for (const l of lines) {
      out.push(({ add: '+', del: '-', context: ' ' })[l.type] + l.text + (l.eol === '\r\n' ? '\r' : ''));
      if (!l.eol) out.push('\\ No newline at end of file');
    }
    old += oldCount;
    next += newCount;
    at = end;
  }
  return { changedLines, hunks, unifiedText: out.join('\n') + '\n' };
}

// Transform normalized lines without incidentally converting every EOL in the file.
export function textBuffer(input) {
  const source = String(input ?? '');
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = source.slice(bom.length);
  const eol = body.match(/\r?\n/)?.[0] ?? '\n';
  const lines = body.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  function render(output) {
    const result = output.join('\n') + (body.endsWith('\n') && output.length ? '\n' : '');
    if (result === body.replace(/\r\n/g, '\n')) return source;
    return bom + result.replace(/\n/g, eol);
  }
  return { source, lines, render };
}
