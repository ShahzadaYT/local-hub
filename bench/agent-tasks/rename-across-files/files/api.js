import { getUsr } from './users.js';
export const handle = id => getUsr(id).name;
