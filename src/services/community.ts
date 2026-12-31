import { all, get, run, transaction } from '../db/database.ts';
import type { Database } from '../db/database.ts';
import { conflict, forbidden, notFound } from '../lib/errors.ts';
import { notifyAuthor } from './notifications.ts';
import type { Page } from './problems.ts';
import type { Actor } from './users.ts';

export interface Comment {
  id: number;
  problemId: number;
  author: string;
  body: string;
  createdAt: string;
}

export interface Report {
  id: number;
  reporter: string;
  problemId: number | null;
  commentId: number | null;
  reason: string;
  /** The reported comment, or the title of the reported problem. */
  content: string;
  status: 'pending' | 'resolved' | 'dismissed';
  createdAt: string;
}

const COMMENT_SELECT = `SELECT c.id, c.problem_id AS problemId, u.username AS author, c.body,
  c.created_at AS createdAt FROM comments c JOIN users u ON u.id = c.author_id`;

function requireAdmin(actor: Actor): void {
  if (actor.role !== 'admin') throw forbidden();
}

/** Votes, comments, bookmarks and reports. */
export function createCommunityService(db: Database) {
  function requireProblem(id: number): void {
    if (!get(db, 'SELECT 1 FROM problems WHERE id = ?', id)) throw notFound('Problem');
  }

  function findComment(id: number): Comment {
    return get<Comment>(db, `${COMMENT_SELECT} WHERE c.id = ?`, id) as Comment;
  }

  function voteSummary(actor: Actor, problemId: number) {
    const score = get<{ score: number }>(
      db,
      'SELECT COALESCE(SUM(value), 0) AS score FROM votes WHERE problem_id = ?',
      problemId,
    );
    const mine = get<{ value: number }>(
      db,
      'SELECT value FROM votes WHERE problem_id = ? AND user_id = ?',
      problemId,
      actor.id,
    );
    return { score: score?.score ?? 0, myVote: mine?.value ?? 0 };
  }

  function createReport(
    actor: Actor,
    column: 'problem_id' | 'comment_id',
    targetId: number,
    reason: string,
  ): { id: number } {
    const existing = get(
      db,
      `SELECT 1 FROM reports WHERE reporter_id = ? AND ${column} = ?`,
      actor.id,
      targetId,
    );
    if (existing) throw conflict('You have already reported this content');
    const result = run(
      db,
      `INSERT INTO reports (reporter_id, ${column}, reason, created_at) VALUES (?, ?, ?, ?)`,
      actor.id,
      targetId,
      reason,
      new Date().toISOString(),
    );
    return { id: Number(result.lastInsertRowid) };
  }

  return {
    vote(actor: Actor, problemId: number, value: 1 | -1) {
      requireProblem(problemId);
      run(
        db,
        `INSERT INTO votes (problem_id, user_id, value) VALUES (?, ?, ?)
         ON CONFLICT (problem_id, user_id) DO UPDATE SET value = excluded.value`,
        problemId,
        actor.id,
        value,
      );
      return voteSummary(actor, problemId);
    },

    unvote(actor: Actor, problemId: number) {
      requireProblem(problemId);
      run(db, 'DELETE FROM votes WHERE problem_id = ? AND user_id = ?', problemId, actor.id);
      return voteSummary(actor, problemId);
    },

    /** What the signed-in user has done with a problem. */
    viewerState(actor: Actor, problemId: number) {
      requireProblem(problemId);
      const has = (table: 'bookmarks' | 'collaborators') =>
        get(
          db,
          `SELECT 1 FROM ${table} WHERE problem_id = ? AND user_id = ?`,
          problemId,
          actor.id,
        ) !== undefined;
      return {
        myVote: voteSummary(actor, problemId).myVote,
        bookmarked: has('bookmarks'),
        collaborating: has('collaborators'),
      };
    },

    listComments(problemId: number, page: number, pageSize: number): Page<Comment> {
      requireProblem(problemId);
      const total = get<{ total: number }>(
        db,
        'SELECT COUNT(*) AS total FROM comments WHERE problem_id = ?',
        problemId,
      );
      const items = all<Comment>(
        db,
        `${COMMENT_SELECT} WHERE c.problem_id = ? ORDER BY c.id LIMIT ? OFFSET ?`,
        problemId,
        pageSize,
        (page - 1) * pageSize,
      );
      return { items, page, pageSize, total: total?.total ?? 0 };
    },

    addComment(actor: Actor, problemId: number, body: string): Comment {
      requireProblem(problemId);
      const id = transaction(db, () => {
        const result = run(
          db,
          'INSERT INTO comments (problem_id, author_id, body, created_at) VALUES (?, ?, ?, ?)',
          problemId,
          actor.id,
          body,
          new Date().toISOString(),
        );
        notifyAuthor(db, actor, problemId, 'comment');
        return Number(result.lastInsertRowid);
      });
      return findComment(id);
    },

    /** Only the author may change the words; admins can delete but not rewrite. */
    editComment(actor: Actor, commentId: number, body: string): Comment {
      const row = get<{ authorId: number }>(
        db,
        'SELECT author_id AS authorId FROM comments WHERE id = ?',
        commentId,
      );
      if (!row) throw notFound('Comment');
      if (row.authorId !== actor.id) throw forbidden();
      run(db, 'UPDATE comments SET body = ? WHERE id = ?', body, commentId);
      return findComment(commentId);
    },

    removeComment(actor: Actor, commentId: number): void {
      const row = get<{ authorId: number }>(
        db,
        'SELECT author_id AS authorId FROM comments WHERE id = ?',
        commentId,
      );
      if (!row) throw notFound('Comment');
      if (row.authorId !== actor.id && actor.role !== 'admin') throw forbidden();
      run(db, 'DELETE FROM comments WHERE id = ?', commentId);
    },

    addBookmark(actor: Actor, problemId: number): void {
      requireProblem(problemId);
      run(
        db,
        'INSERT OR IGNORE INTO bookmarks (problem_id, user_id, created_at) VALUES (?, ?, ?)',
        problemId,
        actor.id,
        new Date().toISOString(),
      );
    },

    removeBookmark(actor: Actor, problemId: number): void {
      requireProblem(problemId);
      run(db, 'DELETE FROM bookmarks WHERE problem_id = ? AND user_id = ?', problemId, actor.id);
    },

    reportProblem(actor: Actor, problemId: number, reason: string) {
      requireProblem(problemId);
      return createReport(actor, 'problem_id', problemId, reason);
    },

    reportComment(actor: Actor, commentId: number, reason: string) {
      if (!get(db, 'SELECT 1 FROM comments WHERE id = ?', commentId)) throw notFound('Comment');
      return createReport(actor, 'comment_id', commentId, reason);
    },

    listReports(actor: Actor, page: number, pageSize: number): Page<Report> {
      requireAdmin(actor);
      const total = get<{ total: number }>(db, 'SELECT COUNT(*) AS total FROM reports');
      const items = all<Report>(
        db,
        `SELECT r.id, u.username AS reporter, r.problem_id AS problemId,
           r.comment_id AS commentId, r.reason, COALESCE(c.body, p.title) AS content, r.status,
           r.created_at AS createdAt
         FROM reports r JOIN users u ON u.id = r.reporter_id
         LEFT JOIN problems p ON p.id = r.problem_id
         LEFT JOIN comments c ON c.id = r.comment_id
         ORDER BY r.status <> 'pending', r.id LIMIT ? OFFSET ?`,
        pageSize,
        (page - 1) * pageSize,
      );
      return { items, page, pageSize, total: total?.total ?? 0 };
    },

    decideReport(actor: Actor, reportId: number, status: 'resolved' | 'dismissed'): void {
      requireAdmin(actor);
      const result = run(db, 'UPDATE reports SET status = ? WHERE id = ?', status, reportId);
      if (result.changes === 0) throw notFound('Report');
    },
  };
}

export type CommunityService = ReturnType<typeof createCommunityService>;
