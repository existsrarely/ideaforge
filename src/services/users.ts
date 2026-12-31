import { get, run, transaction } from '../db/database.ts';
import type { Database } from '../db/database.ts';
import { conflict, invalid, notFound, unauthorized } from '../lib/errors.ts';
import { createToken, hashPassword, hashToken, verifyPassword } from '../lib/security.ts';

export type Role = 'user' | 'admin';

export interface Actor {
  id: number;
  role: Role;
}

export interface Account extends Actor {
  email: string;
  username: string;
  displayName: string;
  bio: string;
  skills: string[];
  websiteUrl: string;
  createdAt: string;
}

export type PublicProfile = Pick<
  Account,
  'username' | 'displayName' | 'bio' | 'skills' | 'websiteUrl' | 'createdAt'
>;

const PROFILE_COLUMNS = `username, display_name AS displayName, bio, skills,
  website_url AS websiteUrl, created_at AS createdAt`;
const ACCOUNT_COLUMNS = `id, email, role, ${PROFILE_COLUMNS}`;

/** Skills are stored as a comma-separated list; the tag rules forbid commas. */
const withSkills = <T extends { skills: string }>(row: T) => ({
  ...row,
  skills: row.skills.split(',').filter(Boolean),
});

export function createUserService(db: Database, sessionTtlHours: number) {
  // Used so that logins for unknown emails take as long as logins with a wrong password.
  let dummyHash: Promise<string> | undefined;

  function account(id: number): Account {
    const row = get<Omit<Account, 'skills'> & { skills: string }>(
      db,
      `SELECT ${ACCOUNT_COLUMNS} FROM users WHERE id = ?`,
      id,
    );
    if (!row) throw notFound('User');
    return withSkills(row);
  }

  async function requirePassword(userId: number, password: string, field: string) {
    const row = get<{ hash: string }>(
      db,
      'SELECT password_hash AS hash FROM users WHERE id = ?',
      userId,
    );
    if (!row || !(await verifyPassword(password, row.hash))) {
      throw invalid({ [field]: 'is incorrect' });
    }
  }

  async function setPassword(userId: number, password: string, keepToken = '') {
    const passwordHash = await hashPassword(password);
    transaction(db, () => {
      run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', passwordHash, userId);
      run(
        db,
        'DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?',
        userId,
        hashToken(keepToken),
      );
    });
  }

  function startSession(userId: number) {
    const token = createToken();
    const expiresAt = new Date(Date.now() + sessionTtlHours * 3_600_000).toISOString();
    run(db, 'DELETE FROM sessions WHERE expires_at <= ?', new Date().toISOString());
    run(
      db,
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
      hashToken(token),
      userId,
      expiresAt,
    );
    return { token, expiresAt, user: account(userId) };
  }

  return {
    account,

    async register(input: {
      email: string;
      username: string;
      password: string;
      displayName: string;
    }) {
      const passwordHash = await hashPassword(input.password);
      // Checked after hashing, with no await before the insert, so concurrent requests cannot race.
      const taken = get(
        db,
        'SELECT 1 FROM users WHERE email = ? OR username = ?',
        input.email,
        input.username,
      );
      if (taken) throw conflict('Email or username is already registered');
      const { lastInsertRowid } = run(
        db,
        `INSERT INTO users (email, username, display_name, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        input.email,
        input.username,
        input.displayName,
        passwordHash,
        new Date().toISOString(),
      );
      return startSession(Number(lastInsertRowid));
    },

    async login(email: string, password: string) {
      const row = get<{ id: number; hash: string }>(
        db,
        'SELECT id, password_hash AS hash FROM users WHERE email = ?',
        email,
      );
      dummyHash ??= hashPassword(createToken());
      const valid = await verifyPassword(password, row?.hash ?? (await dummyHash));
      // Verifying takes time: the password may have changed or the account gone meanwhile.
      const unchanged =
        row && get(db, 'SELECT 1 FROM users WHERE id = ? AND password_hash = ?', row.id, row.hash);
      if (!row || !valid || !unchanged) throw unauthorized('Invalid email or password');
      return startSession(row.id);
    },

    logout(token: string): void {
      run(db, 'DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    },

    authenticate(token: string): Actor {
      const row = get<Actor>(
        db,
        `SELECT u.id, u.role FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
        hashToken(token),
        new Date().toISOString(),
      );
      if (!row) throw unauthorized('Session is invalid or expired');
      return { ...row };
    },

    updateProfile(
      actor: Actor,
      changes: {
        displayName: string | undefined;
        bio: string | undefined;
        skills: string[] | undefined;
        websiteUrl: string | undefined;
      },
    ): Account {
      run(
        db,
        `UPDATE users SET display_name = COALESCE(?, display_name), bio = COALESCE(?, bio),
           skills = COALESCE(?, skills), website_url = COALESCE(?, website_url) WHERE id = ?`,
        changes.displayName ?? null,
        changes.bio ?? null,
        changes.skills?.join(',') ?? null,
        changes.websiteUrl ?? null,
        actor.id,
      );
      return account(actor.id);
    },

    publicProfile(username: string): { id: number; profile: PublicProfile } {
      const row = get<Omit<PublicProfile, 'skills'> & { id: number; skills: string }>(
        db,
        `SELECT id, ${PROFILE_COLUMNS} FROM users WHERE username = ?`,
        username.toLowerCase(),
      );
      if (!row) throw notFound('User');
      const { id, ...profile } = withSkills(row);
      return { id, profile };
    },

    /** Keeps the current session and signs out every other one. */
    async changePassword(actor: Actor, token: string, current: string, next: string) {
      await requirePassword(actor.id, current, 'currentPassword');
      await setPassword(actor.id, next, token);
    },

    /** Removes the account. Its problems, comments and other content cascade. */
    async deleteAccount(actor: Actor, password: string) {
      await requirePassword(actor.id, password, 'password');
      run(db, 'DELETE FROM users WHERE id = ?', actor.id);
    },

    /** Command line only. Returns a temporary password, or undefined for an unknown email. */
    async resetPassword(email: string): Promise<string | undefined> {
      const row = get<{ id: number }>(
        db,
        'SELECT id FROM users WHERE email = ?',
        email.toLowerCase(),
      );
      if (!row) return undefined;
      const temporary = createToken().slice(0, 20);
      await setPassword(row.id, temporary);
      return temporary;
    },

    /** Grants the admin role. Only reachable from the command line, never over HTTP. */
    promoteToAdmin(email: string): boolean {
      const result = run(
        db,
        "UPDATE users SET role = 'admin' WHERE email = ?",
        email.toLowerCase(),
      );
      return result.changes === 1;
    },
  };
}

export type UserService = ReturnType<typeof createUserService>;
