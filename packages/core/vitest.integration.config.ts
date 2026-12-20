import { defineIntegrationConfig } from '@hypha-platform/config-vitest';

// One file at a time: the suites share the databases the environment names, and some change
// platform rows (a channel's status, the share records) that others read.
export default defineIntegrationConfig({ test: { fileParallelism: false } });
