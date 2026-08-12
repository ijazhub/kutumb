const app = require('./app');
const config = require('./config/env');
const { pool } = require('./config/db');

const server = app.listen(config.port, () => {
  console.log('');
  console.log('  Kutumb API');
  console.log(`  http://localhost:${config.port}  (${config.env})`);
  console.log(`  cors: ${config.corsOrigins.join(', ')}`);
  console.log('');
  console.log('  Run the results worker separately:  npm run worker');
  console.log('');
});

function shutdown(signal) {
  console.log(`\n${signal} received, shutting down`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = server;
