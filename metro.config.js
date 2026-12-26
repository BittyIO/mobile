const path = require('path');
const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/** viem's own signature hashing, and ours that keeps each answer (src/core/hash-signature). */
const VIEM_HASH = /[\\/]viem[\\/]_(?:esm|cjs)[\\/]utils[\\/]hash[\\/]hashSignature\.js$/;
const KEPT_HASH = path.join(__dirname, 'src/core/hash-signature.ts');

/**
 * Metro config. Kept close to the RN default — the app is self-contained under `src/`, so there are
 * no cross-repo `watchFolders` into `web/` (that would drag Next.js / server-only modules like mysql2
 * into the bundle). Shared logic is vendored under `src/core` for now; a real shared package comes
 * later. See README "Reuse".
 */
const config = {
  resolver: {
    resolveRequest: (context, name, platform) => {
      const found = context.resolveRequest(context, name, platform);
      // viem hashes a function's signature again on every contract read: several milliseconds each on a phone.
      return found.type === 'sourceFile' && VIEM_HASH.test(found.filePath) ? {...found, filePath: KEPT_HASH} : found;
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
