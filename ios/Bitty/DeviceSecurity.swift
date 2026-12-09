import Foundation
import React
import UIKit

/**
 * Native screen-capture checks for the key screens (see src/core/device-security.ts):
 * isScreenCaptured + the two events, so the recovery-phrase screen can hide the phrase while the
 * screen is being recorded/mirrored, and warn after a screenshot.
 *
 * No jailbreak or debugger detection on iOS: App Review reads code that looks at the environment it
 * runs in (debugger flags, paths outside the sandbox, loaded libraries) as an app that behaves
 * differently while reviewed (guideline 5.6). The key stays in the Keychain behind Face ID.
 *
 * Add this file AND DeviceSecurity.m to the Bitty target in Xcode, then rebuild. No bridging header
 * is required (the .m registers this class with React via RCT_EXTERN_MODULE).
 */
@objc(DeviceSecurity)
class DeviceSecurity: RCTEventEmitter {
  private var hasListeners = false

  override static func requiresMainQueueSetup() -> Bool { return true }

  override func supportedEvents() -> [String]! {
    return ["screenCaptureChanged", "screenshotTaken"]
  }

  override func startObserving() {
    hasListeners = true
    NotificationCenter.default.addObserver(
      self, selector: #selector(onCaptureChanged),
      name: UIScreen.capturedDidChangeNotification, object: nil)
    NotificationCenter.default.addObserver(
      self, selector: #selector(onScreenshot),
      name: UIApplication.userDidTakeScreenshotNotification, object: nil)
  }

  override func stopObserving() {
    hasListeners = false
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func onCaptureChanged() {
    guard hasListeners else { return }
    sendEvent(withName: "screenCaptureChanged", body: ["captured": UIScreen.main.isCaptured])
  }

  @objc private func onScreenshot() {
    guard hasListeners else { return }
    sendEvent(withName: "screenshotTaken", body: nil)
  }

  @objc(isScreenCaptured:rejecter:)
  func isScreenCaptured(_ resolve: @escaping RCTPromiseResolveBlock,
                        rejecter _: @escaping RCTPromiseRejectBlock) {
    resolve(UIScreen.main.isCaptured)
  }
}
