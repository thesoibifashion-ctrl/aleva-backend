import { env } from './config/env.js';
import { connectDatabase } from './database/pool.js';
import app from './app.js';
import { processStudioEmailOutbox } from './services/studio-notifications.service.js';
import { processStudioCalendarOutbox } from './services/studio-calendar.service.js';

async function start(): Promise<void> {
  await connectDatabase();

  const processStudioIntegrations = () => {
    void processStudioEmailOutbox();
    void processStudioCalendarOutbox();
  };
  processStudioIntegrations();
  const integrationsTimer = setInterval(processStudioIntegrations, 30_000);
  integrationsTimer.unref();

  app.listen(env.port, () => {
    console.log(`🚀 Server running on port ${env.port} [${env.nodeEnv}]`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
