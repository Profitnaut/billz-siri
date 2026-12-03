import Foundation

/// Talks to billz's connector over MCP's streamable HTTP: initialize, then one request.
/// billz answers each POST on its own (stateless), with JSON or a short event stream.
/// A tool runs with the same permissions as on Claude: the approved tools, and only
/// what the person who approved may do.
enum MCPClient {
    /// Calls one tool and returns its answer as an object (or `["text": …]` when it isn't JSON).
    static func call(_ tool: String, _ arguments: [String: Any], timeout: TimeInterval = 25) async throws -> [String: Any] {
        let result = try await request("tools/call", ["name": tool, "arguments": arguments], timeout: timeout)
        let text = (result["content"] as? [[String: Any]] ?? []).compactMap { $0["text"] as? String }.joined()
        if result["isError"] as? Bool == true {
            throw BillzError(message: text.isEmpty ? "billz couldn't do that." : text)
        }
        if let data = text.data(using: .utf8),
           let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
            return object
        }
        if let structured = result["structuredContent"] as? [String: Any] {
            return structured["result"] as? [String: Any] ?? structured
        }
        return ["text": text]
    }

    /// The tools this sign-in may use: name, description and JSON Schema of each.
    static func tools() async throws -> [[String: Any]] {
        try await request("tools/list", [:])["tools"] as? [[String: Any]] ?? []
    }

    /// One JSON-RPC request; its `result`.
    static func request(_ method: String, _ params: [String: Any], timeout: TimeInterval = 25) async throws -> [String: Any] {
        do {
            return try await requestOnce(method, params, timeout: timeout, token: try await Auth.shared.accessToken())
        } catch is Unauthorized {
            // The access token ran out or was revoked: refresh once, then give up.
            return try await requestOnce(method, params, timeout: timeout,
                                         token: try await Auth.shared.accessToken(forceRefresh: true))
        }
    }

    private struct Unauthorized: Error {}

    private static func requestOnce(_ method: String, _ params: [String: Any], timeout: TimeInterval,
                                    token: String) async throws -> [String: Any] {
        let hello = try await post([
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": ["protocolVersion": "2025-06-18", "capabilities": [String: Any](),
                       "clientInfo": ["name": Billz.clientName, "version": "1.0"]],
        ], token: token, session: nil, version: nil, timeout: 25)
        let version = (hello.message?["result"] as? [String: Any])?["protocolVersion"] as? String
        _ = try await post(["jsonrpc": "2.0", "method": "notifications/initialized"],
                           token: token, session: hello.session, version: version, timeout: 25)
        let reply = try await post(["jsonrpc": "2.0", "id": 2, "method": method, "params": params],
                                   token: token, session: hello.session, version: version, timeout: timeout)

        guard let message = reply.message else { throw BillzError(message: "billz sent back nothing.") }
        if let error = message["error"] as? [String: Any] {
            throw BillzError(message: error["message"] as? String ?? "billz turned that down.")
        }
        return message["result"] as? [String: Any] ?? [:]
    }

    private static func post(_ body: [String: Any], token: String, session: String?, version: String?,
                             timeout: TimeInterval) async throws -> (message: [String: Any]?, session: String?) {
        var request = URLRequest(url: Billz.mcp)
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json, text/event-stream", forHTTPHeaderField: "Accept")
        if let session { request.setValue(session, forHTTPHeaderField: "Mcp-Session-Id") }
        if let version { request.setValue(version, forHTTPHeaderField: "MCP-Protocol-Version") }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await URLSession.shared.data(for: request)
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        if status == 401 { throw Unauthorized() }
        guard (200..<300).contains(status) else {
            throw BillzError(message: "billz didn't answer properly (status \(status)).")
        }
        let session = http?.value(forHTTPHeaderField: "Mcp-Session-Id") ?? session
        guard !data.isEmpty else { return (nil, session) }
        let type = http?.value(forHTTPHeaderField: "Content-Type") ?? ""
        return (type.contains("text/event-stream") ? lastMessage(inStream: data) : json(data), session)
    }

    /// The answer in an event stream: the last `data:` event that is a reply (has an id).
    private static func lastMessage(inStream data: Data) -> [String: Any]? {
        let text = String(decoding: data, as: UTF8.self).replacingOccurrences(of: "\r\n", with: "\n")
        var found: [String: Any]?
        for event in text.components(separatedBy: "\n\n") {
            let payload = event.split(separator: "\n", omittingEmptySubsequences: false)
                .filter { $0.hasPrefix("data:") }
                .map { $0.dropFirst(5).trimmingCharacters(in: .whitespaces) }
                .joined(separator: "\n")
            if let message = json(Data(payload.utf8)), message["id"] != nil { found = message }
        }
        return found
    }

    private static func json(_ data: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }
}
