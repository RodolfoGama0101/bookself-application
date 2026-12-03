export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      ['api', 'web', 'mobile', 'shared', 'api-client', 'config', 'infra', 'docs', 'repo'],
    ],
    'subject-case': [0],
  },
};
