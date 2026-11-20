// Loads .env into process.env (TEST_DATABASE_URL is not read by the app itself).
import 'dotenv/config';
import { getTestDatabaseUrl } from './utils/test-db-url';

// Runs before each e2e file is loaded. Runtime env wins over .env in ConfigModule,
// so AppModule and PrismaService connect to the isolated test database.
process.env.DATABASE_URL = getTestDatabaseUrl();
