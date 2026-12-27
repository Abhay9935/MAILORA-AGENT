// macOS local staging only. Never overwrite a key or print secret material.
import Foundation
import Security

let service = "MAILORA-AGENT/mailora-secondary"
let names = ["KEY", "ADMIN_PASSWORD", "SCHEDULE_TOKEN", "TEST_ACCESS_TOKEN"]
for name in names {
    var bytes = [UInt8](repeating: 0, count: 32)
    guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
        exit(1)
    }
    let value = Data(bytes).base64EncodedData()
    let attrs: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: name,
        kSecAttrSynchronizable as String: false,
        kSecValueData as String: value
    ]
    let status = SecItemAdd(attrs as CFDictionary, nil)
    guard status == errSecSuccess || status == errSecDuplicateItem else {
        print("Keychain write failed", status)
        exit(1)
    }
    print(name, status == errSecSuccess ? "created" : "preserved")
}
