/**
 * Structured logging that never records a credential.
 *
 * The gateway handles VOS access tokens on every request. They are bearer
 * credentials, so nothing here may echo a request header, a token, or a
 * provider configuration file: the logger only receives values the caller
 * has already reduced to a safe summary.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.LOG_LEVEL ?? 'info'] ?? LEVELS.info;

function write(level, message, fields) {
  if (LEVELS[level] < threshold) return;
  const line = { ts: new Date().toISOString(), level, message };
  if (fields && Object.keys(fields).length > 0) line.fields = fields;
  const text = JSON.stringify(line);
  if (level === 'error') process.stderr.write(text + '\n');
  else process.stdout.write(text + '\n');
}

export const logger = {
  debug: (message, fields) => write('debug', message, fields),
  info: (message, fields) => write('info', message, fields),
  warn: (message, fields) => write('warn', message, fields),
  error: (message, fields) => write('error', message, fields),
};
