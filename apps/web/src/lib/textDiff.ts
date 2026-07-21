// Minimal line-level LCS diff for prompt version comparison — no new deps.

export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.split('\n');
  const B = b.split('\n');
  const n = A.length, m = B.length;
  // LCS table (prompts are small — hundreds of lines at most).
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ type: 'same', text: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'removed', text: A[i] }); i++; }
    else { out.push({ type: 'added', text: B[j] }); j++; }
  }
  while (i < n) out.push({ type: 'removed', text: A[i++] });
  while (j < m) out.push({ type: 'added', text: B[j++] });
  return out;
}
