export default {
  displayName: 'dashboard',
  preset: 'jest-preset-angular',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/setup-jest.ts'],
  transform: {
    '^.+\\.[tj]s$': [
      'jest-preset-angular',
      {
        tsconfig: '<rootDir>/tsconfig.spec.json',
        stringifyContentPathRegex: '\\.html$',
      },
    ],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/apps/dashboard',
  moduleNameMapper: {
    '^@turbovets/data$': '<rootDir>/../../libs/data/src/index.ts',
    '^@turbovets/auth$': '<rootDir>/../../libs/auth/src/index.ts',
  },
};

