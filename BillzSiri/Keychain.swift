import Foundation
import Security

/// The app's registration with billz (made once per install).
struct Client: Codable {
    var id: String
    var secret: String?
}

/// The connector tokens. The access token lasts an hour; the refresh token 90 days
/// from each refresh.
struct Tokens: Codable {
    var access: String
    var refresh: String?
    var expiresAt: Date
}

/// Kept in the Keychain on this device only. Readable after the first unlock since a
/// restart, so Siri can use them; each intent still asks for Face ID on a locked phone.
enum Keychain {
    static func load<T: Decodable>(_ type: T.Type, _ account: String) -> T? {
        var query = base(account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else {
            return nil
        }
        return try? JSONDecoder().decode(type, from: data)
    }

    static func save<T: Encodable>(_ value: T?, _ account: String) {
        SecItemDelete(base(account) as CFDictionary)
        guard let value, let data = try? JSONEncoder().encode(value) else { return }
        var item = base(account)
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    private static func base(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.profitnaut.billzsiri",
         kSecAttrAccount as String: account]
    }
}
