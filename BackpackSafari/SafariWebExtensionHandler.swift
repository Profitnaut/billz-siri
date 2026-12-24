import Foundation

/// Safari needs a principal class for the extension. The page check never
/// messages the app, so it answers with nothing.
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: nil, completionHandler: nil)
    }
}
