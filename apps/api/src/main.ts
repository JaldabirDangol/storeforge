import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './create-app.js';
import { ConfigError, loadConfig } from './platform/config/index.js';
import {
  captureError,
  flushMonitoring,
  initMonitoring,
  installCrashReporting,
} from './platform/monitoring/index.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  initMonitoring(config.monitoring, 'api');
  installCrashReporting((err) => console.error('API crashed:', err));
  const app = await createApp(config);
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  new Logger('Bootstrap').log(
    `API listening on port ${config.port} (${config.nodeEnv}, ${config.deploymentMode} mode)`,
  );
}

bootstrap().catch((err: unknown) => {
  if (err instanceof ConfigError) {
    console.error(err.message);
  } else {
    console.error('API failed to start:', err);
    captureError(err, { level: 'fatal' });
  }
  void flushMonitoring().finally(() => process.exit(1));
});
