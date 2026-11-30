import AuthenticationServices
import CryptoKit
import Foundation
import UIKit

/// Signing in to billz the way Claude's connector does: the app registers itself once,
/// opens billz's approval page in a sign-in sheet (OAuth with PKCE), and keeps the tokens.
/// A person approves it on billz's page with the tools it may use; billz lists it under
/// Admin › MCP logins, where it can be revoked.
actor Auth {
    static let shared = Auth()

    var signedIn: Bool { Keychain.load(Tokens.self, "tokens") != nil }

    func signOut() {
        Keychain.save(Optional<Tokens>.none, "tokens")
    }

    /// A live access token, refreshed when it is about to run out.
    func accessToken(forceRefresh: Bool = false) async throws -> String {
        guard let tokens = Keychain.load(Tokens.self, "tokens") else { throw BillzError.signedOut }
        if !forceRefresh && tokens.expiresAt > Date().addingTimeInterval(60) {
            return tokens.access
        }
        return try await refresh(tokens).access
    }

    private func refresh(_ tokens: Tokens) async throws -> Tokens {
        guard let refresh = tokens.refresh, let client = Keychain.load(Client.self, "client") else {
            signOut()
            throw BillzError.signedOut
        }
        var form = ["grant_type": "refresh_token", "refresh_token": refresh, "client_id": client.id]
        form["client_secret"] = client.secret
        do {
            return try await Self.tokenRequest(form, keeping: refresh)
        } catch let error as TokenRefused {
            // billz no longer takes this sign-in (revoked, or 90 days unused).
            signOut()
            throw BillzError(message: "billz signed this phone out (\(error.reason)). Open the billz app and sign in again.")
        }
    }

    // MARK: Sign-in

    @MainActor
    func signIn() async throws {
        let client = try await Self.registeredClient()
        let verifier = Self.randomURLSafe(32)
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
        let state = Self.randomURLSafe(16)

        var url = URLComponents(url: Billz.base.appendingPathComponent("authorize"), resolvingAgainstBaseURL: false)!
        url.queryItems = [
            .init(name: "response_type", value: "code"),
            .init(name: "client_id", value: client.id),
            .init(name: "redirect_uri", value: Billz.callback),
            .init(name: "code_challenge", value: challenge),
            .init(name: "code_challenge_method", value: "S256"),
            .init(name: "state", value: state),
        ]

        let returned = try await WebSignIn().run(url.url!)
        let query = URLComponents(url: returned, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
        if let error = value("error") {
            throw BillzError(message: error == "access_denied" ? "Sign-in was turned down on billz." : "billz said: \(error)")
        }
        guard value("state") == state, let code = value("code") else {
            throw BillzError(message: "billz's answer didn't match this sign-in. Try again.")
        }

        var form = ["grant_type": "authorization_code", "code": code, "redirect_uri": Billz.callback,
                    "client_id": client.id, "code_verifier": verifier]
        form["client_secret"] = client.secret
        _ = try await Self.tokenRequest(form, keeping: nil)
    }

    /// The app's registration with billz, made the first time (dynamic client registration).
    private static func registeredClient() async throws -> Client {
        if let client = Keychain.load(Client.self, "client") { return client }
        var request = URLRequest(url: Billz.base.appendingPathComponent("register"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "client_name": Billz.clientName,
            "redirect_uris": [Billz.callback],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "client_secret_post",
        ])
        let (data, response) = try await URLSession.shared.data(for: request)
        let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard (response as? HTTPURLResponse)?.statusCode == 201 || (response as? HTTPURLResponse)?.statusCode == 200,
              let id = body["client_id"] as? String else {
            let why = body["error_description"] as? String ?? body["error"] as? String ?? "status \((response as? HTTPURLResponse)?.statusCode ?? 0)"
            throw BillzError(message: "billz didn't register the app: \(why)")
        }
        let client = Client(id: id, secret: body["client_secret"] as? String)
        Keychain.save(client, "client")
        return client
    }

    private struct TokenRefused: Error { let reason: String }

    @discardableResult
    private static func tokenRequest(_ form: [String: String], keeping oldRefresh: String?) async throws -> Tokens {
        var request = URLRequest(url: Billz.base.appendingPathComponent("token"))
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(form.map { "\($0.key)=\($0.value.formEncoded)" }.joined(separator: "&").utf8)
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard status == 200, let access = body["access_token"] as? String else {
            let reason = body["error_description"] as? String ?? body["error"] as? String ?? "status \(status)"
            if (400..<500).contains(status) { throw TokenRefused(reason: reason) }
            throw BillzError(message: "billz couldn't sign in just now (\(reason)).")
        }
        let lasts = (body["expires_in"] as? NSNumber)?.doubleValue ?? 3600
        let tokens = Tokens(access: access, refresh: body["refresh_token"] as? String ?? oldRefresh,
                            expiresAt: Date().addingTimeInterval(lasts))
        Keychain.save(tokens, "tokens")
        return tokens
    }

    private static func randomURLSafe(_ count: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: count)
        _ = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        return Data(bytes).base64URL
    }
}

/// The sign-in sheet. It shares Safari's cookies, so someone already signed in to billz
/// in Safari only has to approve. The sheet takes the callback itself: no other app sees it.
@MainActor
private final class WebSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    func run(_ url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: Billz.callbackScheme) { url, error in
                if let url {
                    continuation.resume(returning: url)
                } else if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                    continuation.resume(throwing: BillzError(message: "Sign-in was cancelled."))
                } else {
                    continuation.resume(throwing: error ?? BillzError(message: "Sign-in didn't finish."))
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            if !session.start() {
                continuation.resume(throwing: BillzError(message: "The sign-in sheet couldn't open."))
            }
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows)
                .first { $0.isKeyWindow } ?? ASPresentationAnchor()
        }
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

private extension String {
    var formEncoded: String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return addingPercentEncoding(withAllowedCharacters: allowed) ?? self
    }
}
