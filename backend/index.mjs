// Local Node server; not a Vercel Function entry point.
import dotenv from 'dotenv';
import { createApp } from './app.mjs';
dotenv.config({ path: new URL('../.env', import.meta.url), quiet: true });
const port = Number(process.env.PORT || 3002);
const server = createApp().listen(port, '0.0.0.0', () => console.log(`ӘлеуметAI API: http://localhost:${port}`));
server.requestTimeout = 120000;
server.headersTimeout = 15000;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => process.exit(0)));
