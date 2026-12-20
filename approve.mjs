import { issue } from './approvals.js';
const [, , name, email] = process.argv;
if (!name?.trim() || !email?.includes('@')) throw new Error('Provide the verified organization name and administrator email.');
const { key, id } = issue(name, email);
console.log('Append this ID to the comma-separated API setting ORG_APPROVALS:', id);
console.log('Send this one-time key privately to the verified owner:', key);
