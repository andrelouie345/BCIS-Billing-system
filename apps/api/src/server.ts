import { buildApp } from './app.js';
import { env } from './config/env.js';

const { app, client } = buildApp();

async function start() {
  try {
    const address = await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`🚀 BCIS API Server running at ${address}`);
  } catch (err) {
    app.log.error(err, 'Failed to start BCIS API Server');
    process.exit(1);
  }
}

// Graceful shutdown
const shutdown = async () => {
  app.log.info('Shutting down BCIS API Server...');
  await app.close();
  await client.end();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

start();
