export default {
  import: ['features/*.ts', 'features/steps/*_steps.ts'],
  format: ['progress', 'summary'],
  formatOptions: { snippetInterface: 'async-await' },
  strict: true,
};
