// Compare lines with bounded memory so even very large entries remain responsive.
export function diffLines(before, after) {
  if (before === after) return [];
  const oldLines = before ? before.split('\n') : [];
  const newLines = after ? after.split('\n') : [];
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++;
  let endOld = oldLines.length, endNew = newLines.length;
  while (endOld > start && endNew > start && oldLines[endOld - 1] === newLines[endNew - 1]) { endOld--; endNew--; }
  const left = oldLines.slice(start, endOld), right = newLines.slice(start, endNew);
  const rows = [];
  let oldNumber = 1, newNumber = 1;
  const equal = text => rows.push({ type: 'context', text, old: oldNumber++, new: newNumber++ });
  const removed = text => rows.push({ type: 'removed', text, old: oldNumber++ });
  const added = text => rows.push({ type: 'added', text, new: newNumber++ });
  oldLines.slice(0, start).forEach(equal);
  if (!left.length) right.forEach(added);
  else if (!right.length) left.forEach(removed);
  else if (left.length * right.length <= 1000000) {
    const table = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
    for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--)
      table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    let i = 0, j = 0;
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && left[i] === right[j]) { equal(left[i]); i++; j++; }
      else if (i < left.length && (j === right.length || table[i + 1][j] >= table[i][j + 1])) removed(left[i++]);
      else added(right[j++]);
    }
  } else { left.forEach(removed); right.forEach(added); }
  oldLines.slice(endOld).forEach(equal);
  return rows;
}
