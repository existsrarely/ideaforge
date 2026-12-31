import type { SQLInputValue } from 'node:sqlite';
import { all, get, run, transaction } from '../db/database.ts';
import type { Database } from '../db/database.ts';
import { forbidden, notFound } from '../lib/errors.ts';
import type { Category, Sort, Status } from '../lib/validation.ts';
import { notifyStatusChange } from './notifications.ts';
import type { Actor } from './users.ts';

export interface ProblemInput {
  title: string;
  description: string;
  affectedPeople: string;
  desiredOutcome: string;
  context: string;
  category: Category;
  tags: string[];
}

export type ProblemChanges = {
  [K in keyof ProblemInput]: ProblemInput[K] | undefined;
} & { status: Status | undefined };

export interface Problem extends ProblemInput {
  id: number;
  status: Status;
  author: string;
  score: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ListOptions {
  page: number;
  pageSize: number;
  sort: Sort;
  search?: string | undefined;
  category?: Category | undefined;
  status?: Status | undefined;
  tag?: string | undefined;
  authorId?: number;
  bookmarkedBy?: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

const SELECT = `SELECT p.id, p.title, p.description, p.affected_people AS affectedPeople,
  p.desired_outcome AS desiredOutcome, p.context, p.category, p.status, u.username AS author,
  p.created_at AS createdAt, p.updated_at AS updatedAt,
  (SELECT COALESCE(SUM(value), 0) FROM votes v WHERE v.problem_id = p.id) AS score,
  (SELECT COUNT(*) FROM comments c WHERE c.problem_id = p.id) AS commentCount
  FROM problems p JOIN users u ON u.id = p.author_id`;

const ORDER: Record<Sort, string> = {
  newest: 'p.created_at DESC, p.id DESC',
  popular: 'score DESC, p.id DESC',
  discussed: 'commentCount DESC, p.id DESC',
};

/** Escapes LIKE wildcards so user input is matched literally. */
const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, '\\$&')}%`;

function filters(options: ListOptions): { where: string; params: SQLInputValue[] } {
  const clauses: string[] = [];
  const params: SQLInputValue[] = [];
  const add = (clause: string, ...values: SQLInputValue[]) => {
    clauses.push(clause);
    params.push(...values);
  };
  if (options.search) {
    const pattern = likePattern(options.search);
    add(
      `(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR EXISTS
        (SELECT 1 FROM problem_tags t WHERE t.problem_id = p.id AND t.tag LIKE ? ESCAPE '\\'))`,
      pattern,
      pattern,
      pattern,
    );
  }
  if (options.category) add('p.category = ?', options.category);
  if (options.status) add('p.status = ?', options.status);
  if (options.tag) {
    add(
      'EXISTS (SELECT 1 FROM problem_tags t WHERE t.problem_id = p.id AND t.tag = ?)',
      options.tag.toLowerCase(),
    );
  }
  if (options.authorId !== undefined) add('p.author_id = ?', options.authorId);
  if (options.bookmarkedBy !== undefined) {
    add(
      'EXISTS (SELECT 1 FROM bookmarks b WHERE b.problem_id = p.id AND b.user_id = ?)',
      options.bookmarkedBy,
    );
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export function createProblemService(db: Database) {
  function withTags(row: Omit<Problem, 'tags'>): Problem {
    const tags = all<{ tag: string }>(
      db,
      'SELECT tag FROM problem_tags WHERE problem_id = ? ORDER BY tag',
      row.id,
    ).map((t) => t.tag);
    return { ...row, tags };
  }

  function find(id: number): Problem {
    const row = get<Omit<Problem, 'tags'>>(db, `${SELECT} WHERE p.id = ?`, id);
    if (!row) throw notFound('Problem');
    return withTags(row);
  }

  function assertCanModify(actor: Actor, id: number): void {
    const row = get<{ authorId: number }>(
      db,
      'SELECT author_id AS authorId FROM problems WHERE id = ?',
      id,
    );
    if (!row) throw notFound('Problem');
    if (row.authorId !== actor.id && actor.role !== 'admin') throw forbidden();
  }

  function replaceTags(id: number, tags: string[]): void {
    run(db, 'DELETE FROM problem_tags WHERE problem_id = ?', id);
    for (const tag of tags) {
      run(db, 'INSERT INTO problem_tags (problem_id, tag) VALUES (?, ?)', id, tag);
    }
  }

  return {
    find,

    popularTags(limit = 20): { tag: string; count: number }[] {
      return all<{ tag: string; count: number }>(
        db,
        'SELECT tag, COUNT(*) AS count FROM problem_tags GROUP BY tag ORDER BY count DESC, tag LIMIT ?',
        limit,
      ).map((row) => ({ ...row }));
    },

    list(options: ListOptions): Page<Problem> {
      const { where, params } = filters(options);
      const total = get<{ total: number }>(
        db,
        `SELECT COUNT(*) AS total FROM problems p ${where}`,
        ...params,
      );
      const rows = all<Omit<Problem, 'tags'>>(
        db,
        `${SELECT} ${where} ORDER BY ${ORDER[options.sort]} LIMIT ? OFFSET ?`,
        ...params,
        options.pageSize,
        (options.page - 1) * options.pageSize,
      );
      return {
        items: rows.map(withTags),
        page: options.page,
        pageSize: options.pageSize,
        total: total?.total ?? 0,
      };
    },

    create(actor: Actor, input: ProblemInput): Problem {
      const id = transaction(db, () => {
        const now = new Date().toISOString();
        const result = run(
          db,
          `INSERT INTO problems (author_id, title, description, affected_people, desired_outcome,
             context, category, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          actor.id,
          input.title,
          input.description,
          input.affectedPeople,
          input.desiredOutcome,
          input.context,
          input.category,
          now,
          now,
        );
        const newId = Number(result.lastInsertRowid);
        replaceTags(newId, input.tags);
        return newId;
      });
      return find(id);
    },

    update(actor: Actor, id: number, changes: ProblemChanges): Problem {
      assertCanModify(actor, id);
      transaction(db, () => {
        const before = find(id).status;
        if (changes.status && changes.status !== before) notifyStatusChange(db, actor, id);
        run(
          db,
          `UPDATE problems SET title = COALESCE(?, title),
             description = COALESCE(?, description),
             affected_people = COALESCE(?, affected_people),
             desired_outcome = COALESCE(?, desired_outcome), context = COALESCE(?, context),
             category = COALESCE(?, category), status = COALESCE(?, status), updated_at = ?
           WHERE id = ?`,
          changes.title ?? null,
          changes.description ?? null,
          changes.affectedPeople ?? null,
          changes.desiredOutcome ?? null,
          changes.context ?? null,
          changes.category ?? null,
          changes.status ?? null,
          new Date().toISOString(),
          id,
        );
        if (changes.tags) replaceTags(id, changes.tags);
      });
      return find(id);
    },

    remove(actor: Actor, id: number): void {
      assertCanModify(actor, id);
      run(db, 'DELETE FROM problems WHERE id = ?', id);
    },
  };
}

export type ProblemService = ReturnType<typeof createProblemService>;
