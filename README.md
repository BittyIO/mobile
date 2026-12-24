# Bitty Wallet

Bitty Wallet for iPhone and Android, built with React Native 0.81. Its signing key is kept on the
device and unlocked with Face ID or fingerprint. It drives Bitty smart wallets, with network fees
payable in stablecoins, plus a normal wallet beside them. It works on Ethereum, Base, Arbitrum,
BNB Chain, Robinhood Chain and Tron, and on the testnets Sepolia, Base Sepolia and Tron Nile.

The app talks to the Bitty backend at `https://bitty.io` over HTTPS, for relaying, quotes and
history, so a phone only needs internet.

## Setup

Prereqs: Node ≥ 20.

```bash
npm install
```

### iOS

Needs Xcode (full) and CocoaPods. Minimum iOS 15.1.

```bash
npm run pods        # pod install
npm run ios         # debug build on the simulator
npm run ios:release # Release build, installed and launched on a connected iPhone
```

To build to your own device, open `ios/Bitty.xcworkspace` and set your Team in
**Signing & Capabilities**.

### Android

Needs JDK 17 (Zulu or Android Studio's bundled JBR), plus Android SDK 36, build-tools 36.0.0 and
NDK 27.1.12297006. Install them from Android Studio → SDK Manager and set `ANDROID_HOME`.
Minimum Android 11 (API 30). The app id is `io.bitty.vault`.

```bash
npm run android                      # debug build on an emulator or USB device
scripts/android-apk-release.sh       # signed release APK, verified
scripts/android-play-release.sh      # signed App Bundle for Google Play
```

Release builds are signed with the key that `android/keystore.properties` names. That file and the
keystore are gitignored. Without them, release builds are signed with the debug key.

## Checks

```bash
npm run tsc
npm run lint
npm test
```

## Layout

```
index.js         polyfills → gesture-handler → App
src/App.tsx      wallet gate (onboarding / locked / unlocked) and navigation
src/wallet/      on-device keyring and session
src/core/        networks, contracts, ABIs, prices, settings stores
src/vault/       smart wallet reads and writes, one module per feature
src/tron/        Tron transactions, resources, rented energy
src/screens/     screens
src/components/  shared UI
src/translations app strings, 15 languages
```

The version is set in `package.json`; iOS and Android both read it.

## Security notes

- The recovery phrase is stored in the iOS Keychain or the Android Keystore, locked by biometrics,
  and never in storage that JavaScript can read. Every signature reads it again behind Face ID or
  fingerprint.
- A phone without a biometric enrolled must set one up before a wallet can be created.
- On Android, screenshots and recordings are blocked while a recovery phrase is on screen. Backups
  and device transfer are disabled, so the key stays on the device.

## License

GPL-3.0-only.
