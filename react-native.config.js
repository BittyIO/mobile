module.exports = {
  dependencies: {
    // Hardware wallets connect by cable on Android. Left out there, so the app does not ask for the
    // location and Bluetooth permissions this library brings; needed again for Bluetooth on Android.
    'react-native-ble-plx': {platforms: {android: null}},
  },
};
