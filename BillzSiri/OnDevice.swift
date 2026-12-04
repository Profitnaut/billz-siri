#if canImport(FoundationModels)
import Foundation
import FoundationModels
import NaturalLanguage

/// Apple's on-device model choosing among billz's connector tools: the comparison with Claude.
///
/// Its context is small (about 4,000 tokens for instructions, tools, question and answers), so it
/// can't be shown all of billz's tools: each question is matched to the few whose names and
/// descriptions are nearest in meaning (Apple's on-device sentence embedding), and only those are
/// offered. Any tool not known to only read is held back until the person says yes.
@available(iOS 26.0, *)
final class OnDeviceChat {
    static let offered = 5  // tools shown to the model for one question
    static let resultChars = 1500  // of one tool's answer
    static let turnSeconds = 45.0  // then it is stopped: Apple's model has no limit of its own

    private var session: LanguageModelSession?
    private let log = ToolLog()

    /// Why the model can't be used on this phone, or nil when it can.
    static var unavailable: String? {
        switch SystemLanguageModel.default.availability {
        case .available:
            return nil
        case .unavailable(.deviceNotEligible):
            return "This iPhone can't run Apple's on-device model: it needs one that supports Apple Intelligence."
        case .unavailable(.appleIntelligenceNotEnabled):
            return "Turn on Apple Intelligence in Settings to use the on-device model."
        case .unavailable(.modelNotReady):
            return "Apple's on-device model is still downloading. Try again later."
        case .unavailable:
            return "Apple's on-device model isn't available on this iPhone."
        }
    }

    func say(_ text: String) async throws -> Answer {
        let started = Date()
        await log.reset()
        let session: LanguageModelSession
        if let kept = self.session {
            session = kept
        } else {
            session = try await start(for: text)
        }
        self.session = session
        let said = try await respond(session, text)
        return Answer(brain: .onDevice, said: said, tools: await log.called,
                      seconds: Date().timeIntervalSince(started), pending: await log.pending)
    }

    func confirm(_ pending: PendingCall) async throws -> Answer {
        let started = Date()
        await log.reset()
        let result = try await MCPClient.call(pending.tool, pending.arguments)
        let done = "\(pending.tool) ran. billz answered: \(Compact.json(result, limit: Self.resultChars))"
        guard let session else {
            return Answer(brain: .onDevice, said: "Done.", tools: [pending.tool],
                          seconds: Date().timeIntervalSince(started), pending: nil)
        }
        let said = try await respond(session, "They said yes. \(done)\nSay in one short sentence what was saved.")
        return Answer(brain: .onDevice, said: said, tools: [pending.tool] + (await log.called),
                      seconds: Date().timeIntervalSince(started), pending: nil)
    }

    private func respond(_ session: LanguageModelSession, _ prompt: String) async throws -> String {
        do {
            return try await Deadline.within(Self.turnSeconds) { try await session.respond(to: prompt).content }
        } catch is Deadline.Passed {
            self.session = nil  // a session stopped mid-answer can't take the next question
            throw BillzError(message: "The on-device model took more than \(Int(Self.turnSeconds)) seconds, " +
                "so it was stopped. Try a narrower question.")
        } catch let error as LanguageModelSession.GenerationError {
            switch error {
            case .exceededContextWindowSize:
                self.session = nil
                throw BillzError(message: "That was more than the on-device model can hold. Try a narrower question.")
            case .guardrailViolation:
                throw BillzError(message: "Apple's model declined to answer that one.")
            default:
                throw BillzError(message: "The on-device model couldn't answer: \(error.localizedDescription)")
            }
        }
    }

    /// A session with the tools nearest the first question. Follow-ups keep the same tools.
    private func start(for text: String) async throws -> LanguageModelSession {
        let chosen = try await Catalog.shared.nearest(to: text, count: Self.offered)
        let tools: [any Tool] = try chosen.map { try BillzTool($0, log: log) }
        let today = Date().formatted(date: .complete, time: .shortened)
        return LanguageModelSession(tools: tools) {
            """
            You are billz, the assistant of a family's household dashboard. Someone in the family is speaking to \
            you through Siri, and your answer is read aloud.
            Use the tools to look things up; never guess an amount, date or name. If the tools don't have it, say so.
            Answer in one to three short sentences, in plain spoken words: no lists, no formatting, no ids.
            To change anything, call the tool: billz asks them to confirm before it happens.
            It is \(today).
            """
        }
    }
}

/// What the model did during one turn: the tools it called, and a change held for a yes.
actor ToolLog {
    static let callsPerTurn = 3  // tools the model may call for one question before it must answer

    private(set) var called: [String] = []
    private(set) var pending: PendingCall?

    func reset() { called = []; pending = nil }
    /// Notes a call; false once the turn has had its share, so the model answers from what it has.
    func note(_ tool: String) -> Bool {
        guard called.count < Self.callsPerTurn else { return false }
        called.append(tool)
        return true
    }
    func hold(_ call: PendingCall) { pending = call }
}

/// One billz tool as the on-device model sees it: its JSON Schema turned into Apple's schema.
@available(iOS 26.0, *)
struct BillzTool: Tool {
    typealias Arguments = GeneratedContent
    typealias Output = String

    let name: String
    let description: String
    let parameters: GenerationSchema
    let log: ToolLog

    init(_ entry: Catalog.Entry, log: ToolLog) throws {
        name = entry.name
        description = entry.summary
        parameters = try GenerationSchema(root: Schema.object(entry.schema, name: entry.name), dependencies: [])
        self.log = log
    }

    func call(arguments: GeneratedContent) async throws -> String {
        let decoded = try? JSONSerialization.jsonObject(with: Data(arguments.jsonString.utf8))
        let values = (decoded as? [String: Any] ?? [:]).filter { !($0.value is NSNull) }
        guard await log.note(name) else {
            return "No more looking up for this question: answer now from what you already found, " +
                "or say you couldn't find it."
        }
        guard ReadOnly.tools.contains(name) else {
            await log.hold(PendingCall(tool: name, arguments: values))
            return "Not done yet: billz will ask them to confirm first. In one short sentence, say exactly what " +
                "you are about to do and end with \"Shall I?\""
        }
        do {
            return Compact.json(try await MCPClient.call(name, values), limit: OnDeviceChat.resultChars)
        } catch {
            return "Error: \(error.localizedDescription)"
        }
    }
}

/// billz's tools for this sign-in, each with a vector of what it is for, to match questions to.
@available(iOS 26.0, *)
actor Catalog {
    static let shared = Catalog()

    struct Entry: @unchecked Sendable {
        let name: String
        let summary: String
        let schema: [String: Any]
        let vector: [Double]?
    }

    private var entries: [Entry]?
    private let embedding = NLEmbedding.sentenceEmbedding(for: .english)
    private static let alwaysOffered = "search_everything"

    func nearest(to text: String, count: Int) async throws -> [Entry] {
        let all = try await load()
        let question = embedding?.vector(for: text)
        let words = Set(text.lowercased().split { !$0.isLetter }.map(String.init).filter { $0.count > 2 })
        func score(_ entry: Entry) -> Double {
            var score = 0.0
            if let question, let vector = entry.vector { score = Self.cosine(question, vector) }
            let named = entry.name.replacingOccurrences(of: "_", with: " ") + " " + entry.summary.lowercased()
            score += 0.05 * Double(words.filter { named.contains($0) }.count)
            return score
        }
        var chosen = Array(all.sorted { score($0) > score($1) }.prefix(count))
        if !chosen.contains(where: { $0.name == Self.alwaysOffered }),
           let search = all.first(where: { $0.name == Self.alwaysOffered }) {
            chosen[chosen.count - 1] = search
        }
        return chosen
    }

    private func load() async throws -> [Entry] {
        if let entries { return entries }
        let listed = try await MCPClient.tools()
        let found = listed.compactMap { tool -> Entry? in
            guard let name = tool["name"] as? String, name != "talk_to_billz" else { return nil }
            let summary = Self.summary(tool["description"] as? String ?? "")
            let schema = tool["inputSchema"] as? [String: Any] ?? ["type": "object"]
            let meaning = name.replacingOccurrences(of: "_", with: " ") + ". " + summary
            return Entry(name: name, summary: summary, schema: schema, vector: embedding?.vector(for: meaning))
        }
        entries = found
        return found
    }

    /// The first two sentences of a description, at most 300 characters: the context is small.
    private static func summary(_ text: String) -> String {
        let flat = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        var out = ""
        for sentence in flat.components(separatedBy: ". ").prefix(2) {
            out += (out.isEmpty ? "" : ". ") + sentence
        }
        return String(out.prefix(300))
    }

    private static func cosine(_ a: [Double], _ b: [Double]) -> Double {
        guard a.count == b.count, !a.isEmpty else { return 0 }
        var dot = 0.0, na = 0.0, nb = 0.0
        for i in a.indices { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
        return na > 0 && nb > 0 ? dot / (na.squareRoot() * nb.squareRoot()) : 0
    }
}

/// Runs work for at most a number of seconds. The caller is answered when the time is up even if the
/// work ignores being cancelled (Apple's model may not stop at once): it is left to finish on its own.
enum Deadline {
    struct Passed: Error {}

    static func within<T>(_ seconds: Double, _ work: @escaping () async throws -> T) async throws -> T {
        let once = Once()
        return try await withCheckedThrowingContinuation { continuation in
            let running = Task {
                do {
                    let value = try await work()
                    if await once.claim() { continuation.resume(returning: value) }
                } catch {
                    if await once.claim() { continuation.resume(throwing: error) }
                }
            }
            Task {
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                if await once.claim() {
                    running.cancel()
                    continuation.resume(throwing: Passed())
                }
            }
        }
    }

    /// Lets exactly one of the two answer.
    private actor Once {
        private var done = false
        func claim() -> Bool {
            defer { done = true }
            return !done
        }
    }
}

/// A tool's JSON Schema (as billz's connector gives it) as Apple's dynamic schema.
@available(iOS 26.0, *)
enum Schema {
    static func object(_ json: [String: Any], name: String) -> DynamicGenerationSchema {
        let properties = json["properties"] as? [String: [String: Any]] ?? [:]
        let required = Set(json["required"] as? [String] ?? [])
        return DynamicGenerationSchema(
            name: name, description: nil,
            properties: properties.keys.sorted().map { key in
                let property = properties[key] ?? [:]
                return DynamicGenerationSchema.Property(
                    name: key, description: (property["description"] as? String).map { String($0.prefix(150)) },
                    schema: value(property, name: "\(name)_\(key)"), isOptional: !required.contains(key))
            })
    }

    static func value(_ json: [String: Any], name: String) -> DynamicGenerationSchema {
        // An optional value is anyOf [its type, null].
        if let choices = json["anyOf"] as? [[String: Any]],
           let real = choices.first(where: { ($0["type"] as? String) != "null" }) {
            return value(real, name: name)
        }
        if let options = json["enum"] as? [String], !options.isEmpty {
            return DynamicGenerationSchema(name: name, description: nil, anyOf: options)
        }
        switch json["type"] as? String {
        case "integer": return DynamicGenerationSchema(type: Int.self)
        case "number": return DynamicGenerationSchema(type: Double.self)
        case "boolean": return DynamicGenerationSchema(type: Bool.self)
        case "array":
            let items = json["items"] as? [String: Any] ?? ["type": "string"]
            return DynamicGenerationSchema(arrayOf: value(items, name: "\(name)_item"))
        case "object" where json["properties"] != nil:
            return object(json, name: name)
        default:
            return DynamicGenerationSchema(type: String.self)
        }
    }
}

/// billz's tools that only read: the on-device model runs these without asking.
/// Every other tool waits for a yes. A new read-only tool in billz asks until it's added here.
enum ReadOnly {
    static let tools: Set<String> = [
        "app_subscriptions", "calendar_agenda", "card_perks", "discover_subscriptions", "family_ledger",
        "find_meals", "find_purchases", "find_stuff", "find_transactions", "get_account_balances", "get_attention",
        "get_autopay", "get_budget", "get_calendar_year_events", "get_household_hours_owed", "get_investments",
        "get_life_story", "get_loan_locks", "get_loans", "get_local_events", "get_meal", "get_meal_plan",
        "get_money_goals", "get_paychecks", "get_thread", "get_utility_bills", "google_voice", "kept_texts",
        "list_bills", "list_calendar_events", "list_dates", "list_gcal_accounts", "list_household_expenses",
        "list_maintenance_tasks", "list_people", "list_planned_payments", "list_project_todos", "list_projects",
        "list_punches", "list_threads", "list_todo_items", "list_vehicles", "list_wants", "loan_suggestions",
        "mail_pieces", "payments_coming_up", "promo_deadlines", "property_books", "read_document", "read_email",
        "read_email_file", "rto_standing", "school_coming_up", "school_grades", "school_messages", "schoolwork",
        "search_documents", "search_email", "search_everything", "search_inventory", "stuff_places",
        "todo_history", "total_transactions", "work_meetings",
    ]
}
#endif
