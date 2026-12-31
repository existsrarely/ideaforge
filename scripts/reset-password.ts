/** Usage: npm run reset-password -- you@example.com */
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { createUserService } from '../src/services/users.ts';

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run reset-password -- <email>');
  process.exit(1);
}

const config = loadConfig();
const db = openDatabase(config.databasePath);
const temporary = await createUserService(db, config.sessionTtlHours).resetPassword(email);
db.close();

if (!temporary) {
  console.error('No account found with that email.');
  process.exit(1);
}
// Shown once. Send it to the account owner privately and ask them to change it.
console.log(`Temporary password: ${temporary}`);
