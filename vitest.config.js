import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    fileParallelism: false,
    // Each test file runs in its own process, so every file gets a fresh, seeded in-memory database.
    env: { DB_PATH: ':memory:' },
    include: ['tests/**/*.test.js'],
    hookTimeout: 10000,
  },
});
