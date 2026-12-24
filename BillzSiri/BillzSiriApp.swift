import AppIntents
import SwiftUI

@main
struct BillzSiriApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

/// The app is only for signing in and trying it out: the real use is through Siri.
struct ContentView: View {
    @State private var signedIn = false
    @State private var busy = false
    @State private var message: String?
    @State private var brain = Brain.current

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if signedIn {
                        Label("Signed in to billz", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                        Button("Try it: what needs my attention") { run { try await BillzTools.attention() } }
                        Button("Try it: what's coming up") { run { try await BillzTools.comingUp() } }
                        NavigationLink("Compare Claude and on-device") { CompareView() }
                        Picker("\u{201C}Ask billz\u{201D} uses", selection: $brain) {
                            ForEach(Brain.allCases) { Text($0.label).tag($0) }
                        }
                        .onChange(of: brain) { _, chosen in Brain.current = chosen }
                        Button("Sign out", role: .destructive) {
                            Task {
                                await Auth.shared.signOut()
                                signedIn = false
                                message = "Signed out. To cut it off on billz's side too, revoke it under Admin › MCP logins."
                            }
                        }
                    } else {
                        Text("Sign in once and approve the app on billz's page. Then ask Siri.")
                        Button("Sign in to billz") {
                            run {
                                try await Auth.shared.signIn()
                                signedIn = true
                                return "Signed in. Try \u{201C}Hey Siri, what's coming up in billz\u{201D}."
                            }
                        }
                    }
                    if busy { ProgressView() }
                    if let message { Text(message).font(.callout).textSelection(.enabled) }
                }
                Section("Say to Siri") {
                    ForEach(Self.phrases, id: \.self) { Text("\u{201C}\($0)\u{201D}") }
                    SiriTipView(intent: ComingUp())
                }
                Section("Backpack Capture in Safari") {
                    Text("Turn it on in Settings › Apps › Safari › Extensions › Backpack Capture. Then open Classroom in Safari, tap the button by the address, and choose Backpack Capture.")
                        .font(.callout)
                    Text("It reads your child's Classroom and Genesis pages when you ask, shows you what it found, and sends it to schoolz only when you say so.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    Text("Siri asks for the words, the to-do or the thing after you say the phrase. Each one asks for Face ID when the phone is locked.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("billz for Siri")
            .disabled(busy)
            .task { signedIn = await Auth.shared.signedIn }
        }
    }

    private static let phrases = [
        "Ask billz",
        "What needs my attention in billz",
        "What's coming up in billz",
        "Search billz",
        "Add a to-do in billz",
        "Find something in billz",
        "Tell billz where I put something",
        "I paid a bill in billz",
    ]

    private func run(_ work: @escaping () async throws -> String) {
        busy = true
        message = nil
        Task {
            do { message = try await work() } catch { message = error.localizedDescription }
            busy = false
        }
    }
}
