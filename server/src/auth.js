import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { HttpError } from './match.js';

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

export function createAuth(db, secret) {
  const issue = (u) => ({ token: jwt.sign({ sub: String(u.id) }, secret, { expiresIn: '7d' }), user: publicUser(u) });
  return {
    async signup({ email, password, name } = {}) {
      if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email) || email.length > 200) throw new HttpError(400, 'Enter a valid email address.');
      if (typeof password !== 'string' || password.length < 6 || password.length > 72) throw new HttpError(400, 'Password must be 6 to 72 characters.');
      if (typeof name !== 'string' || !name.trim() || name.length > 40) throw new HttpError(400, 'Enter a name of up to 40 characters.');
      const hash = await bcrypt.hash(password, 10);
      // The role is never taken from the request.
      const { rows } = await db.query(
        'INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *',
        [email.trim().toLowerCase(), name.trim(), hash]);
      if (!rows[0]) throw new HttpError(409, 'That email is already registered.');
      return issue(rows[0]);
    },
    async login({ email, password } = {}) {
      if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Email and password are required.');
      const { rows } = await db.query('SELECT * FROM users WHERE email=$1', [email.trim().toLowerCase()]);
      if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) throw new HttpError(401, 'Wrong email or password.');
      return issue(rows[0]);
    },
    async seedAdmin(email, password) {
      if (!email || !password) return;
      await db.query(
        `INSERT INTO users(email,name,password_hash,role) VALUES($1,'Admin',$2,'admin')
         ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=EXCLUDED.password_hash`,
        [email.toLowerCase(), await bcrypt.hash(password, 10)]);
    },
    require: (role) => async (req, _res, next) => {
      try {
        const token = (req.headers.authorization || '').replace(/^Bearer /, '');
        let id;
        try { id = Number(jwt.verify(token, secret, { algorithms: ['HS256'] }).sub); } catch { throw new HttpError(401, 'Please log in.'); }
        // Read the role from the database, not from the token.
        const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [id]);
        if (!rows[0]) throw new HttpError(401, 'Please log in.');
        if (role && rows[0].role !== role) throw new HttpError(403, 'Admins only.');
        req.user = publicUser(rows[0]);
        next();
      } catch (e) { next(e); }
    },
  };
}
