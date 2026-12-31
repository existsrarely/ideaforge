import { all, get, run } from '../db/database.ts';
import type { Database } from '../db/database.ts';
import type { Page } from './problems.ts';
import type { Actor } from './users.ts';

export type NotificationType = 'comment' | 'solution' | 'collaborator' | 'status';

export interface Notification {
  id: number;
  type: NotificationType;
  actor: string;
  problemId: number;
  problemTitle: string;
  read: boolean;
  createdAt: string;
}

function insert(db: Database, userId: number, actor: Actor, problemId: number, type: string) {
  if (userId === actor.id) return;
  // Leaving and rejoining a team must not notify the author again.
  const repeated =
    type === 'collaborator' &&
    get(
      db,
      'SELECT 1 FROM notifications WHERE user_id = ? AND actor_id = ? AND problem_id = ? AND type = ?',
      userId,
      actor.id,
      problemId,
      type,
    );
  if (repeated) return;
  run(
    db,
    `INSERT INTO notifications (user_id, actor_id, problem_id, type, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    userId,
    actor.id,
    problemId,
    type,
    new Date().toISOString(),
  );
}

/** Tells the author of a problem that someone else did something on it. */
export function notifyAuthor(
  db: Database,
  actor: Actor,
  problemId: number,
  type: NotificationType,
): void {
  const problem = get<{ authorId: number }>(
    db,
    'SELECT author_id AS authorId FROM problems WHERE id = ?',
    problemId,
  );
  if (problem) insert(db, problem.authorId, actor, problemId, type);
}

/** Tells the author, collaborators and bookmarkers that the status changed. */
export function notifyStatusChange(db: Database, actor: Actor, problemId: number): void {
  const followers = all<{ userId: number }>(
    db,
    `SELECT author_id AS userId FROM problems WHERE id = ?
     UNION SELECT user_id FROM collaborators WHERE problem_id = ?
     UNION SELECT user_id FROM bookmarks WHERE problem_id = ?`,
    problemId,
    problemId,
    problemId,
  );
  for (const { userId } of followers) insert(db, userId, actor, problemId, 'status');
}

export function createNotificationService(db: Database) {
  return {
    list(actor: Actor, page: number, pageSize: number): Page<Notification> & { unread: number } {
      const counts = get<{ total: number; unread: number }>(
        db,
        `SELECT COUNT(*) AS total, COALESCE(SUM(is_read = 0), 0) AS unread
         FROM notifications WHERE user_id = ?`,
        actor.id,
      );
      const rows = all<Omit<Notification, 'read'> & { read: number }>(
        db,
        `SELECT n.id, n.type, u.username AS actor, n.problem_id AS problemId,
           p.title AS problemTitle, n.is_read AS read, n.created_at AS createdAt
         FROM notifications n
         JOIN users u ON u.id = n.actor_id
         JOIN problems p ON p.id = n.problem_id
         WHERE n.user_id = ? ORDER BY n.id DESC LIMIT ? OFFSET ?`,
        actor.id,
        pageSize,
        (page - 1) * pageSize,
      );
      return {
        items: rows.map((row) => ({ ...row, read: row.read === 1 })),
        page,
        pageSize,
        total: counts?.total ?? 0,
        unread: counts?.unread ?? 0,
      };
    },

    markAllRead(actor: Actor): void {
      run(db, 'UPDATE notifications SET is_read = 1 WHERE user_id = ?', actor.id);
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
