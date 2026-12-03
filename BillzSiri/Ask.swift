import Foundation

/// Which model hears "Ask billz": Claude on billz's server (billz's Talk to billz, every tool this
/// sign-in allows), or Apple's on-device model on this iPhone choosing among the same tools.
enum Brain: String, CaseIterable, Identifiable {
    case claude, onDevice

    var id: String { rawValue }
    var label: String { self == .claude ? "Claude (on billz)" : "On this iPhone" }

    private static let key = "brain"
    static var current: Brain {
        get { Brain(rawValue: UserDefaults.standard.string(forKey: key) ?? "") ?? .claude }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: key) }
    }
}

/// A change the on-device model wants to make, held until the person says yes.
struct PendingCall: @unchecked Sendable {
    let tool: String
    let arguments: [String: Any]
}

/// One answer from either model, with what it took: for comparing the two.
struct Answer {
    let brain: Brain
    let said: String
    let tools: [String]  // the tools it called; Claude's are counted, not named
    let seconds: Double
    let pending: PendingCall?

    var needsReply: Bool { pending == nil && said.trimmingCharacters(in: .whitespaces).hasSuffix("?") }
}

/// One conversation: a question, and what follows it ("yes", "the second one").
final class Conversation {
    let brain: Brain
    private var chat: String?  // billz's chat id: Claude reads what was said before
    private var local: AnyObject?  // the on-device session, kept between turns

    init(brain: Brain) { self.brain = brain }

    func say(_ text: String) async throws -> Answer {
        switch brain {
        case .claude: return try await claude(text)
        case .onDevice: return try await onDevice(text)
        }
    }

    /// Makes the change the on-device model held back, and has it say what was done.
    func confirm(_ pending: PendingCall) async throws -> Answer {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *), let session = local as? OnDeviceChat {
            return try await session.confirm(pending)
        }
        #endif
        _ = try await MCPClient.call(pending.tool, pending.arguments)
        return Answer(brain: brain, said: "Done.", tools: [pending.tool], seconds: 0, pending: nil)
    }

    private func claude(_ text: String) async throws -> Answer {
        var arguments: [String: Any] = ["text": text]
        if let chat { arguments["chat"] = chat }
        let started = Date()
        // Claude may look several things up before answering: give it longer than a single tool.
        let reply = try await MCPClient.call("talk_to_billz", arguments, timeout: 90)
        if let error = reply["error"] as? String { throw BillzError(message: error) }
        chat = reply["chat"] as? String ?? chat
        let used = reply["tools"] as? Int ?? 0
        return Answer(brain: .claude, said: reply["answer"] as? String ?? "billz had nothing to say.",
                      tools: Array(repeating: "tool", count: used), seconds: Date().timeIntervalSince(started),
                      pending: nil)
    }

    private func onDevice(_ text: String) async throws -> Answer {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            if let reason = OnDeviceChat.unavailable { throw BillzError(message: reason) }
            let session = (local as? OnDeviceChat) ?? OnDeviceChat()
            local = session
            return try await session.say(text)
        }
        #endif
        throw BillzError(message: "The on-device model needs iOS 26 or later.")
    }
}

/// A tool's answer as short JSON, cut to fit a small context.
enum Compact {
    static func json(_ object: [String: Any], limit: Int) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes])) ?? Data()
        let text = String(decoding: data, as: UTF8.self)
        return text.count > limit ? String(text.prefix(limit)) + "…(cut)" : text
    }
}
