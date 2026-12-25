import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { locallyAbusive } from '../ai/grounding.js';

const HEADER = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
const hash = (password, salt) => scryptSync(password, salt, 64);

export function createAuth(db, { secret = randomBytes(32).toString('hex'), admin } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, role TEXT NOT NULL)`);
  const sign = data => createHmac('sha256', secret).update(data).digest('base64url');
  const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role });
  const byEmail = email => db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  function session(user) {
    const body = Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url');
    return { token: `${HEADER}.${body}.${sign(`${HEADER}.${body}`)}`, user: publicUser(user) };
  }
  function create(email, password, name, role) {
    const salt = randomBytes(16).toString('hex');
    const user = { id: randomUUID(), email, name, role };
    db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)')
      .run(user.id, email, name, salt, hash(password, salt).toString('hex'), role);
    return user;
  }
  const clean = email => typeof email === 'string' ? email.trim().toLowerCase() : '';
  // Another instance may create the same account first; the unique email keeps one.
  const tryCreate = (email, password, name, role) => {
    try { return create(email, password, name, role); }
    catch (error) { if (byEmail(email)) return null; throw error; }
  };
  if (admin?.email && admin?.password && !byEmail(clean(admin.email)))
    tryCreate(clean(admin.email), admin.password, 'Admin', 'admin');
  return {
    signup({ email, password, name }) {
      email = clean(email);
      if (!/^\S+@\S+\.\S+$/.test(email) || typeof password !== 'string' || password.length < 8 ||
          password.length > 200 || typeof name !== 'string' || !name.trim() || name.trim().length > 40 || locallyAbusive(name))
        return { status: 400, error: 'Enter a name, a valid email and a password of 8+ characters' };
      if (byEmail(email)) return { status: 409, error: 'That email is already registered' };
      const user = tryCreate(email, password, name.trim(), 'fan');
      return user ? { status: 201, ...session(user) } : { status: 409, error: 'That email is already registered' };
    },
    login({ email, password }) {
      const user = byEmail(clean(email));
      if (!user || typeof password !== 'string' || password.length > 200 ||
          !timingSafeEqual(hash(password, user.salt), Buffer.from(user.hash, 'hex')))
        return { status: 401, error: 'Wrong email or password' };
      return { status: 200, ...session(user) };
    },
    // The algorithm is fixed here; the role always comes from the database, never the token.
    verify(authorization = '') {
      const [header, body, signature] = authorization.replace(/^Bearer /, '').split('.');
      if (header !== HEADER || !body || !signature) return null;
      const expected = Buffer.from(sign(`${header}.${body}`)), given = Buffer.from(signature);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      const { sub, exp } = JSON.parse(Buffer.from(body, 'base64url'));
      if (!(exp > Date.now() / 1000)) return null;
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(sub);
      return user ? publicUser(user) : null;
    }
  };
}
