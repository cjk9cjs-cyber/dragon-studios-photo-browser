import { execFileSync } from 'node:child_process';

let sidCache;

export function currentUserSid() {
  if (sidCache) return sidCache;
  const output = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  const match = output.match(/"(S-\d+(?:-\d+)+)"/);
  if (!match) throw new Error('Could not read the Windows user id.');
  sidCache = match[1];
  return sidCache;
}
