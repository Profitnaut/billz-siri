import AppIntents
import Foundation

// Each action Siri can run. All of them ask for Face ID on a locked phone: what billz
// knows is the household's, and anyone near the phone could otherwise ask.

struct SearchBillz: AppIntent {
    static let title: LocalizedStringResource = "Search billz"
    static let description: IntentDescription? = IntentDescription("Searches to-dos, calendars, threads, notes, documents, school messages, mail and where things are kept.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Words", requestValueDialog: "What should I look for in billz?")
    var words: String

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let said = try await BillzTools.search(words)
        return .result(value: said, dialog: "\(said)")
    }
}

struct ComingUp: AppIntent {
    static let title: LocalizedStringResource = "What's coming up"
    static let description: IntentDescription? = IntentDescription("Payments due in the next week, and what's on the family's calendars today and tomorrow.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let said = try await BillzTools.comingUp()
        return .result(value: said, dialog: "\(said)")
    }
}

struct WhatNeedsMe: AppIntent {
    static let title: LocalizedStringResource = "What needs my attention"
    static let description: IntentDescription? = IntentDescription("A short summary of the top of Attention: what's overdue, today, this week's payments, money warnings and anything urgent.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let said = try await BillzTools.attention()
        return .result(value: said, dialog: "\(said)")
    }
}

struct AddTodo: AppIntent {
    static let title: LocalizedStringResource = "Add a to-do"
    static let description: IntentDescription? = IntentDescription("Adds an item to the household to-do list.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "To-do", requestValueDialog: "What's the to-do?")
    var todo: String

    @Parameter(title: "Due")
    var due: Date?

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$todo) to billz, due \(\.$due)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let said = try await BillzTools.addTodo(todo, due: due)
        return .result(value: said, dialog: "\(said)")
    }
}

struct FindStuff: AppIntent {
    static let title: LocalizedStringResource = "Where's my stuff"
    static let description: IntentDescription? = IntentDescription("Says where a thing was last put, as people told billz.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Thing", requestValueDialog: "What are you looking for?")
    var thing: String

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let said = try await BillzTools.findStuff(thing)
        return .result(value: said, dialog: "\(said)")
    }
}

struct PutStuff: AppIntent {
    static let title: LocalizedStringResource = "I put something away"
    static let description: IntentDescription? = IntentDescription("Remembers where a thing was put, on billz's Stuff page.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Thing", requestValueDialog: "What did you put away?")
    var thing: String

    @Parameter(title: "Place", requestValueDialog: "Where did it go?")
    var place: String

    static var parameterSummary: some ParameterSummary {
        Summary("\(\.$thing) is in \(\.$place)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let said = try await BillzTools.putStuff(thing, place: place)
        return .result(value: said, dialog: "\(said)")
    }
}

struct MarkPaid: AppIntent {
    static let title: LocalizedStringResource = "I paid a bill"
    static let description: IntentDescription? = IntentDescription("Marks a payment billz is waiting on as paid, as Attention's Mark paid does, after saying which one.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Payment", requestValueDialog: "Which one did you pay?")
    var payment: String

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        switch try await BillzTools.findPayment(payment) {
        case .failure(let error):
            return .result(value: error.message, dialog: "\(error.message)")
        case .success(let owed):
            // Says which payment it found before changing anything: a near miss is only a "no" away.
            try await requestConfirmation(result: .result(dialog: "Mark \(owed.said) as paid?"),
                                          confirmationActionName: .set)
            let said = try await BillzTools.markPaid(owed)
            return .result(value: said, dialog: "\(said)")
        }
    }
}

/// Anything at all: the model chosen in the app (Claude on billz, or Apple's on this iPhone) works out
/// which of billz's tools to use. A question back ("Shall I?", "Which one?") is answered in the same go.
struct AskBillz: AppIntent {
    static let title: LocalizedStringResource = "Ask billz"
    static let description: IntentDescription? = IntentDescription("Ask or tell billz anything. Changes wait for your yes.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Request", requestValueDialog: "What would you like?")
    var request: String

    @Parameter(title: "Reply")
    var reply: String?

    static let turns = 4  // questions back and forth in one go

    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let conversation = Conversation(brain: Brain.current)
        var answer = try await conversation.say(request)
        for _ in 0..<Self.turns {
            if let pending = answer.pending {
                // The on-device model's change: nothing happens without this yes.
                try await requestConfirmation(result: .result(dialog: "\(answer.said)"), confirmationActionName: .set)
                answer = try await conversation.confirm(pending)
            } else if answer.needsReply {
                answer = try await conversation.say(try await $reply.requestValue("\(answer.said)"))
            } else {
                break
            }
        }
        return .result(value: answer.said, dialog: "\(answer.said)")
    }
}

/// The phrases Siri knows without any setup. Each must name the app ("billz").
/// Siri asks for the words, the to-do or the thing afterwards.
struct BillzShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: WhatNeedsMe(), phrases: [
            "What needs my attention in \(.applicationName)",
            "Ask \(.applicationName) what needs my attention",
            "Ask \(.applicationName) what's at the top of my attention",
            "What's at the top of my attention in \(.applicationName)",
        ], shortTitle: "What needs me", systemImageName: "exclamationmark.circle")
        AppShortcut(intent: ComingUp(), phrases: [
            "What's coming up in \(.applicationName)",
            "What's due in \(.applicationName)",
            "Ask \(.applicationName) what's coming up",
        ], shortTitle: "Coming up", systemImageName: "calendar")
        AppShortcut(intent: SearchBillz(), phrases: [
            "Search \(.applicationName)",
            "Look something up in \(.applicationName)",
        ], shortTitle: "Search", systemImageName: "magnifyingglass")
        AppShortcut(intent: AddTodo(), phrases: [
            "Add a to-do in \(.applicationName)",
            "Add a to-do to \(.applicationName)",
        ], shortTitle: "Add a to-do", systemImageName: "checklist")
        AppShortcut(intent: FindStuff(), phrases: [
            "Find something in \(.applicationName)",
            "Ask \(.applicationName) where something is",
        ], shortTitle: "Where's my stuff", systemImageName: "shippingbox")
        AppShortcut(intent: PutStuff(), phrases: [
            "Tell \(.applicationName) where I put something",
            "Remember where I put something in \(.applicationName)",
        ], shortTitle: "I put something away", systemImageName: "archivebox")
        AppShortcut(intent: MarkPaid(), phrases: [
            "I paid a bill in \(.applicationName)",
            "Mark a bill paid in \(.applicationName)",
            "Tell \(.applicationName) I paid a bill",
        ], shortTitle: "I paid a bill", systemImageName: "checkmark.circle")
        AppShortcut(intent: AskBillz(), phrases: [
            "Ask \(.applicationName)",
            "Talk to \(.applicationName)",
            "Ask \(.applicationName) something",
        ], shortTitle: "Ask billz", systemImageName: "bubble.left.and.text.bubble.right")
    }
}
