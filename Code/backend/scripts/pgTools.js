// Finds the Postgres client tools (pg_dump, psql) and their login environment.
// Set PG_BIN if they are not on PATH; the Windows default install folders are tried.
import fs   from 'node:fs';
import path from 'node:path';

export const pgBin = (tool) => {
  const dirs = [process.env.PG_BIN, 'C:/Program Files/PostgreSQL/18/bin', 'C:/Program Files/PostgreSQL/17/bin']
    .filter(Boolean);
  for (const dir of dirs) {
    const file = path.join(dir, process.platform === 'win32' ? `${tool}.exe` : tool);
    if (fs.existsSync(file)) return file;
  }
  return tool;
};

export const pgEnv = () => ({
  ...process.env,
  PGUSER: process.env.DB_USER,
  PGPASSWORD: process.env.DB_PASSWORD,
  PGHOST: process.env.DB_HOST,
  PGPORT: String(process.env.DB_PORT || 5432),
});
