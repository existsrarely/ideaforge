import { invalid, notFound } from '../lib/errors.ts';
import * as v from '../lib/validation.ts';
import type { CollaborationService } from '../services/collaboration.ts';
import type { CommunityService } from '../services/community.ts';
import type { NotificationService } from '../services/notifications.ts';
import type { ListOptions, ProblemService } from '../services/problems.ts';
import type { Actor, UserService } from '../services/users.ts';

export interface Services {
  users: UserService;
  problems: ProblemService;
  community: CommunityService;
  collaboration: CollaborationService;
  notifications: NotificationService;
}

export interface RequestContext {
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  actor: Actor;
  token: string;
}

export interface Reply {
  status: number;
  body?: unknown;
}

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** 'user' routes require a bearer token. */
  access: 'public' | 'user';
  /** 'auth' applies the stricter credential-guessing limit. */
  limit?: 'auth';
  handle: (context: RequestContext) => Reply | Promise<Reply>;
}

const ok = (body: unknown): Reply => ({ status: 200, body });
const created = (body: unknown): Reply => ({ status: 201, body });
const noContent: Reply = { status: 204 };

function id(context: RequestContext): number {
  const raw = context.params['id'] ?? '';
  if (!/^\d{1,12}$/.test(raw)) throw notFound('Resource');
  return Number(raw);
}

const pageShape = { page: v.positiveInt(1, 100000), pageSize: v.positiveInt(20, 100) };

function listOptions(query: Record<string, string>): ListOptions {
  const parsed = v.validate(query, {
    ...pageShape,
    sort: v.optional(v.oneOf(v.SORTS)),
    search: v.optional(v.text(1, 100)),
    category: v.optional(v.oneOf(v.CATEGORIES)),
    status: v.optional(v.oneOf(v.STATUSES)),
    tag: v.optional(v.text(2, 30)),
  });
  return { ...parsed, sort: parsed.sort ?? 'newest' };
}

const problemShape = {
  title: v.line(10, 150),
  description: v.text(30, 5000),
  affectedPeople: v.text(3, 500),
  desiredOutcome: v.text(10, 2000),
  category: v.oneOf(v.CATEGORIES),
};

const reason = (body: unknown) => v.validate(body, { reason: v.text(5, 500) }).reason;

export function createRoutes(services: Services): Route[] {
  const { users, problems, community, collaboration, notifications } = services;
  return [
    { method: 'GET', path: '/health', access: 'public', handle: () => ok({ status: 'ok' }) },
    {
      method: 'GET',
      path: '/api/v1/categories',
      access: 'public',
      handle: () => ok({ categories: v.CATEGORIES, statuses: v.STATUSES }),
    },

    {
      method: 'POST',
      path: '/api/v1/auth/register',
      access: 'public',
      limit: 'auth',
      handle: async ({ body }) => {
        const input = v.validate(body, {
          email: v.email,
          username: v.username,
          password: v.password,
          displayName: v.line(1, 60),
        });
        return created(await users.register(input));
      },
    },
    {
      method: 'POST',
      path: '/api/v1/auth/login',
      access: 'public',
      limit: 'auth',
      handle: async ({ body }) => {
        const input = v.validate(body, { email: v.email, password: v.password });
        return ok(await users.login(input.email, input.password));
      },
    },
    {
      method: 'POST',
      path: '/api/v1/auth/logout',
      access: 'user',
      handle: ({ token }) => {
        users.logout(token);
        return noContent;
      },
    },

    {
      method: 'GET',
      path: '/api/v1/me',
      access: 'user',
      handle: ({ actor }) => ok(users.account(actor.id)),
    },
    {
      method: 'PATCH',
      path: '/api/v1/me',
      access: 'user',
      handle: ({ actor, body }) => {
        const changes = v.validate(body, {
          displayName: v.optional(v.line(1, 60)),
          bio: v.optional(v.text(0, 500)),
          skills: v.optional(v.skills),
          websiteUrl: v.optional(v.optionalUrl),
        });
        return ok(users.updateProfile(actor, changes));
      },
    },
    {
      method: 'GET',
      path: '/api/v1/me/bookmarks',
      access: 'user',
      handle: ({ actor, query }) =>
        ok(problems.list({ ...listOptions(query), bookmarkedBy: actor.id })),
    },
    {
      method: 'GET',
      path: '/api/v1/users/:username',
      access: 'public',
      handle: ({ params }) => ok(users.publicProfile(params['username'] ?? '').profile),
    },
    {
      method: 'GET',
      path: '/api/v1/users/:username/problems',
      access: 'public',
      handle: ({ params, query }) => {
        const { id: authorId } = users.publicProfile(params['username'] ?? '');
        return ok(problems.list({ ...listOptions(query), authorId }));
      },
    },

    {
      method: 'GET',
      path: '/api/v1/problems',
      access: 'public',
      handle: ({ query }) => ok(problems.list(listOptions(query))),
    },
    {
      method: 'POST',
      path: '/api/v1/problems',
      access: 'user',
      handle: ({ actor, body }) => {
        const input = v.validate(body, {
          ...problemShape,
          context: v.optional(v.text(0, 3000)),
          tags: v.optional(v.tags),
        });
        return created(
          problems.create(actor, {
            ...input,
            context: input.context ?? '',
            tags: input.tags ?? [],
          }),
        );
      },
    },
    {
      method: 'GET',
      path: '/api/v1/problems/:id',
      access: 'public',
      handle: (context) => ok(problems.find(id(context))),
    },
    {
      method: 'PATCH',
      path: '/api/v1/problems/:id',
      access: 'user',
      handle: (context) => {
        const changes = v.validate(context.body, {
          title: v.optional(problemShape.title),
          description: v.optional(problemShape.description),
          affectedPeople: v.optional(problemShape.affectedPeople),
          desiredOutcome: v.optional(problemShape.desiredOutcome),
          category: v.optional(problemShape.category),
          context: v.optional(v.text(0, 3000)),
          tags: v.optional(v.tags),
          status: v.optional(v.oneOf(v.STATUSES)),
        });
        if (Object.values(changes).every((value) => value === undefined)) {
          throw invalid({ body: 'must change at least one field' });
        }
        return ok(problems.update(context.actor, id(context), changes));
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/problems/:id',
      access: 'user',
      handle: (context) => {
        problems.remove(context.actor, id(context));
        return noContent;
      },
    },

    {
      method: 'PUT',
      path: '/api/v1/problems/:id/vote',
      access: 'user',
      handle: (context) => {
        const { value } = v.validate(context.body, { value: v.voteValue });
        return ok(community.vote(context.actor, id(context), value));
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/problems/:id/vote',
      access: 'user',
      handle: (context) => ok(community.unvote(context.actor, id(context))),
    },
    {
      method: 'PUT',
      path: '/api/v1/problems/:id/bookmark',
      access: 'user',
      handle: (context) => {
        community.addBookmark(context.actor, id(context));
        return noContent;
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/problems/:id/bookmark',
      access: 'user',
      handle: (context) => {
        community.removeBookmark(context.actor, id(context));
        return noContent;
      },
    },
    {
      method: 'GET',
      path: '/api/v1/problems/:id/comments',
      access: 'public',
      handle: (context) => {
        const { page, pageSize } = v.validate(context.query, pageShape);
        return ok(community.listComments(id(context), page, pageSize));
      },
    },
    {
      method: 'POST',
      path: '/api/v1/problems/:id/comments',
      access: 'user',
      handle: (context) => {
        const { body } = v.validate(context.body, { body: v.text(2, 2000) });
        return created(community.addComment(context.actor, id(context), body));
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/comments/:id',
      access: 'user',
      handle: (context) => {
        community.removeComment(context.actor, id(context));
        return noContent;
      },
    },
    {
      method: 'POST',
      path: '/api/v1/problems/:id/reports',
      access: 'user',
      handle: (context) =>
        created(community.reportProblem(context.actor, id(context), reason(context.body))),
    },
    {
      method: 'POST',
      path: '/api/v1/comments/:id/reports',
      access: 'user',
      handle: (context) =>
        created(community.reportComment(context.actor, id(context), reason(context.body))),
    },

    {
      method: 'PUT',
      path: '/api/v1/me/password',
      access: 'user',
      limit: 'auth',
      handle: async ({ actor, token, body }) => {
        const input = v.validate(body, { currentPassword: v.password, newPassword: v.password });
        await users.changePassword(actor, token, input.currentPassword, input.newPassword);
        return noContent;
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/me',
      access: 'user',
      limit: 'auth',
      handle: async ({ actor, body }) => {
        await users.deleteAccount(actor, v.validate(body, { password: v.password }).password);
        return noContent;
      },
    },
    {
      method: 'GET',
      path: '/api/v1/me/notifications',
      access: 'user',
      handle: ({ actor, query }) => {
        const { page, pageSize } = v.validate(query, pageShape);
        return ok(notifications.list(actor, page, pageSize));
      },
    },
    {
      method: 'POST',
      path: '/api/v1/me/notifications/read',
      access: 'user',
      handle: ({ actor }) => {
        notifications.markAllRead(actor);
        return noContent;
      },
    },
    {
      method: 'GET',
      path: '/api/v1/tags',
      access: 'public',
      handle: () => ok({ items: problems.popularTags() }),
    },
    {
      method: 'GET',
      path: '/api/v1/problems/:id/me',
      access: 'user',
      handle: (context) => ok(community.viewerState(context.actor, id(context))),
    },
    {
      method: 'PATCH',
      path: '/api/v1/comments/:id',
      access: 'user',
      handle: (context) => {
        const { body } = v.validate(context.body, { body: v.text(2, 2000) });
        return ok(community.editComment(context.actor, id(context), body));
      },
    },
    {
      method: 'GET',
      path: '/api/v1/problems/:id/solutions',
      access: 'public',
      handle: (context) => {
        const { page, pageSize } = v.validate(context.query, pageShape);
        return ok(collaboration.listSolutions(id(context), page, pageSize));
      },
    },
    {
      method: 'POST',
      path: '/api/v1/problems/:id/solutions',
      access: 'user',
      handle: (context) => {
        const input = v.validate(context.body, {
          summary: v.text(10, 2000),
          repositoryUrl: v.webUrl,
        });
        return created(collaboration.addSolution(context.actor, id(context), input));
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/solutions/:id',
      access: 'user',
      handle: (context) => {
        collaboration.removeSolution(context.actor, id(context));
        return noContent;
      },
    },
    {
      method: 'GET',
      path: '/api/v1/problems/:id/collaborators',
      access: 'public',
      handle: (context) => {
        const { page, pageSize } = v.validate(context.query, pageShape);
        return ok(collaboration.listCollaborators(id(context), page, pageSize));
      },
    },
    {
      method: 'PUT',
      path: '/api/v1/problems/:id/collaborators',
      access: 'user',
      handle: (context) => {
        const { message } = v.validate(context.body ?? {}, { message: v.optional(v.text(0, 300)) });
        collaboration.join(context.actor, id(context), message ?? '');
        return noContent;
      },
    },
    {
      method: 'DELETE',
      path: '/api/v1/problems/:id/collaborators',
      access: 'user',
      handle: (context) => {
        collaboration.leave(context.actor, id(context));
        return noContent;
      },
    },

    {
      method: 'DELETE',
      path: '/api/v1/problems/:id/collaborators/:username',
      access: 'user',
      handle: (context) => {
        const username = context.params['username'] ?? '';
        collaboration.removeCollaborator(context.actor, id(context), username);
        return noContent;
      },
    },

    {
      method: 'GET',
      path: '/api/v1/admin/reports',
      access: 'user',
      handle: ({ actor, query }) => {
        const { page, pageSize } = v.validate(query, pageShape);
        return ok(community.listReports(actor, page, pageSize));
      },
    },
    {
      method: 'PATCH',
      path: '/api/v1/admin/reports/:id',
      access: 'user',
      handle: (context) => {
        const { status } = v.validate(context.body, { status: v.oneOf(v.REPORT_DECISIONS) });
        community.decideReport(context.actor, id(context), status);
        return noContent;
      },
    },
  ];
}
