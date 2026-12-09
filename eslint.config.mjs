import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.skyvault-data/**/*', '.skyvault-simulated-storage/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
