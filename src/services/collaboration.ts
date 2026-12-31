import { all, get, run, transaction } from '../db/database.ts';
import type { Database } from '../db/database.ts';
import { forbidden, notFound } from '../lib/errors.ts';
import { notifyAuthor } from './notifications.ts';
import type { Page } from './problems.ts';
import type { Actor } from './users.ts';

export interface Solution {
  id: number;
  problemId: number;
  author: string;
  summary: string;
  repositoryUrl: string;
  createdAt: string;
}

export interface Collaborator {
  username: string;
  displayName: string;
  skills: string[];
  message: string;
  createdAt: string;
}

const SOLUTION_SELECT = `SELECT s.id, s.problem_id AS problemId, u.username AS author, s.summary,
  s.repository_url AS repositoryUrl, s.created_at AS createdAt
  FROM solutions s JOIN users u ON u.id = s.author_id`;

/** Submitted solutions and people looking to team up. */
export function createCollaborationService(db: Database) {
  function requireProblem(id: number): void {
    if (!get(db, 'SELECT 1 FROM problems WHERE id = ?', id)) throw notFound('Problem');
  }

  return {
    listSolutions(problemId: number, page: number, pageSize: number): Page<Solution> {
      requireProblem(problemId);
      const total = get<{ total: number }>(
        db,
        'SELECT COUNT(*) AS total FROM solutions WHERE problem_id = ?',
        problemId,
      );
      const items = all<Solution>(
        db,
        `${SOLUTION_SELECT} WHERE s.problem_id = ? ORDER BY s.id LIMIT ? OFFSET ?`,
        problemId,
        pageSize,
        (page - 1) * pageSize,
      );
      return { items, page, pageSize, total: total?.total ?? 0 };
    },

    addSolution(
      actor: Actor,
      problemId: number,
      input: { summary: string; repositoryUrl: string },
    ): Solution {
      requireProblem(problemId);
      const id = transaction(db, () => {
        const result = run(
          db,
          `INSERT INTO solutions (problem_id, author_id, summary, repository_url, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          problemId,
          actor.id,
          input.summary,
          input.repositoryUrl,
          new Date().toISOString(),
        );
        notifyAuthor(db, actor, problemId, 'solution');
        return Number(result.lastInsertRowid);
      });
      return get<Solution>(db, `${SOLUTION_SELECT} WHERE s.id = ?`, id) as Solution;
    },

    removeSolution(actor: Actor, solutionId: number): void {
      const row = get<{ authorId: number }>(
        db,
        'SELECT author_id AS authorId FROM solutions WHERE id = ?',
        solutionId,
      );
      if (!row) throw notFound('Solution');
      if (row.authorId !== actor.id && actor.role !== 'admin') throw forbidden();
      run(db, 'DELETE FROM solutions WHERE id = ?', solutionId);
    },

    listCollaborators(problemId: number, page: number, pageSize: number): Page<Collaborator> {
      requireProblem(problemId);
      const total = get<{ total: number }>(
        db,
        'SELECT COUNT(*) AS total FROM collaborators WHERE problem_id = ?',
        problemId,
      );
      const rows = all<Omit<Collaborator, 'skills'> & { skills: string }>(
        db,
        `SELECT u.username, u.display_name AS displayName, u.skills, c.message,
           c.created_at AS createdAt
         FROM collaborators c JOIN users u ON u.id = c.user_id
         WHERE c.problem_id = ? ORDER BY c.created_at, u.id LIMIT ? OFFSET ?`,
        problemId,
        pageSize,
        (page - 1) * pageSize,
      );
      const items = rows.map((row) => ({ ...row, skills: row.skills.split(',').filter(Boolean) }));
      return { items, page, pageSize, total: total?.total ?? 0 };
    },

    /** Moderation: lets an admin remove someone's public team-up message. */
    removeCollaborator(actor: Actor, problemId: number, username: string): void {
      if (actor.role !== 'admin') throw forbidden();
      const result = run(
        db,
        `DELETE FROM collaborators WHERE problem_id = ?
           AND user_id = (SELECT id FROM users WHERE username = ?)`,
        problemId,
        username.toLowerCase(),
      );
      if (result.changes === 0) throw notFound('Collaborator');
    },

    /** Joining again only updates the message, so the author is not notified twice. */
    join(actor: Actor, problemId: number, message: string): void {
      requireProblem(problemId);
      transaction(db, () => {
        const joined = get(
          db,
          'SELECT 1 FROM collaborators WHERE problem_id = ? AND user_id = ?',
          problemId,
          actor.id,
        );
        run(
          db,
          `INSERT INTO collaborators (problem_id, user_id, message, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (problem_id, user_id) DO UPDATE SET message = excluded.message`,
          problemId,
          actor.id,
          message,
          new Date().toISOString(),
        );
        if (!joined) notifyAuthor(db, actor, problemId, 'collaborator');
      });
    },

    leave(actor: Actor, problemId: number): void {
      requireProblem(problemId);
      run(
        db,
        'DELETE FROM collaborators WHERE problem_id = ? AND user_id = ?',
        problemId,
        actor.id,
      );
    },
  };
}

export type CollaborationService = ReturnType<typeof createCollaborationService>;
