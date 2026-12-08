import { currentUserSid } from '../server/license.js';
import { issueLicense } from '../keymaker/issue.js';

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
}

const token = issueLicense({
  user: arg('--user') || currentUserSid(),
  name: arg('--name') || '',
});
console.log(token);
