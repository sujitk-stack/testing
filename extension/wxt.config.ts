import { defineConfig } from 'wxt';

export default defineConfig({
  extensionApi: 'chrome',
  manifest: {
    name: 'AiQod Recruit ATS Job Poster',
    version: '0.2.0',
    description:
      'Assists recruiters by filling supported job board forms from AiQod Recruit ATS while keeping final publishing manual.',
    permissions: ['storage', 'activeTab', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    host_permissions: ['http://localhost:3000/*', 'http://127.0.0.1:3000/*', 'https://*.run.app/*'],
    externally_connectable: {
      matches: ['http://localhost:3000/*', 'http://127.0.0.1:3000/*', 'https://*.run.app/*'],
    },
  },
});
