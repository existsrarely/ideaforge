/** Usage: npm run make-admin -- you@example.com */
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { createUserService } from '../src/services/users.ts';

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run make-admin -- <email>');
  process.exit(1);
}

const config = loadConfig();
const db = openDatabase(config.databasePath);
const promoted = createUserService(db, config.sessionTtlHours).promoteToAdmin(email);
db.close();

if (!promoted) {
  console.error('No account found with that email. Register it first.');
  process.exit(1);
}
console.log('Account is now an administrator.');
