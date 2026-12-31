import type { Config } from './config.ts';
import { openDatabase } from './db/database.ts';
import { createRoutes } from './http/routes.ts';
import { createApp, createHandler } from './http/server.ts';
import { createCollaborationService } from './services/collaboration.ts';
import { createCommunityService } from './services/community.ts';
import { createNotificationService } from './services/notifications.ts';
import { createProblemService } from './services/problems.ts';
import { createUserService } from './services/users.ts';

/** Wires the database, services and HTTP server together. */
export function buildApp(config: Config) {
  const db = openDatabase(config.databasePath);
  const services = {
    users: createUserService(db, config.sessionTtlHours),
    problems: createProblemService(db),
    community: createCommunityService(db),
    collaboration: createCollaborationService(db),
    notifications: createNotificationService(db),
  };
  const routes = createRoutes(services);
  return {
    db,
    services,
    routes,
    handler: createHandler(config, services, routes),
    server: createApp(config, services, routes),
  };
}
