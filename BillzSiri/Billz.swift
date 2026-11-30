import Foundation

/// Where billz is, and the address its sign-in page hands the app back to.
/// The callback is the one billz allows for this app
/// (`SIRI_APP_CALLBACK` in billz's backend/mcp_oauth_provider.py): change both together.
enum Billz {
    static let base = URL(string: "https://billz-api.profitnaut.com")!
    static let mcp = base.appendingPathComponent("mcp")
    static let callbackScheme = "com.profitnaut.billzsiri"
    static let callback = "com.profitnaut.billzsiri:/oauth/callback"
    static let clientName = "billz Siri"
}

/// A message Siri can say as it is.
struct BillzError: LocalizedError {
    let message: String
    var errorDescription: String? { message }

    static let signedOut = BillzError(message: "Open the billz app on your phone and sign in first.")
}
