import readline from 'node:readline/promises';

export async function confirm(question, { yes } = {}) {
  if (yes) return true;
  if (!process.stdin.isTTY) throw new Error('refusing to continue without confirmation: no terminal, pass --yes to proceed');
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
}
