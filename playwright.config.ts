import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:3003', channel: 'chromium', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:3003/api/status',
    reuseExistingServer: false,
    env: { PORT: '3003', WEB_ORIGIN: 'http://127.0.0.1:3003', OPENAI_API_KEY: '', GROQ_API_KEY: '', GEMINI_API_KEY: '' },
  },
});
