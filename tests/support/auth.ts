import path from 'node:path';

export const AUTH_DIR = path.join(__dirname, '..', '.auth');
export const authFile = (role: 'owner' | 'artist' | 'accountant') => path.join(AUTH_DIR, `${role}.json`);
