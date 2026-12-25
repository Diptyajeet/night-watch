import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist/**', 'test-results/**', '**/.next*/**', '**/cdk.out/**', '**/next-env.d.ts', 'apps/web/src/lib/api-types.ts', 'apps/web/public/**', 'packages/db/migrations/**'] },
  js.configs.recommended,
  ts.configs.strict,
  {
    rules: {
      'no-undef': 'off', // TypeScript does this better.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-extraneous-class': 'off', // Nest modules are empty classes.
      '@typescript-eslint/no-invalid-void-type': 'off',
    },
  },
  { files: ['apps/web/**/*.tsx'], ...hooks.configs.flat.recommended },
);
