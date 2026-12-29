module.exports = {
  preset: '@react-native/jest-preset',
  // lucide-react-native ships ES modules (.mjs); let Babel transform it and react-native-svg.
  transform: { '^.+\\.(js|jsx|mjs|ts|tsx)$': 'babel-jest' },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|lucide-react-native|react-native-svg|@noble/hashes)/)',
  ],
};
