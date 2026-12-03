import SwiftUI

/// Ask Claude and the on-device model the same thing, side by side: the answer, how long it took
/// and which tools it used. Nothing is kept: the screen is for trying the two out.
struct CompareView: View {
    @State private var question = ""
    @State private var rounds: [Round] = []
    @State private var busy = false

    struct Side: Identifiable {
        let id = UUID()
        let brain: Brain
        let conversation: Conversation
        var answer: Answer?
        var error: String?
    }

    struct Round: Identifiable {
        let id = UUID()
        let question: String
        var sides: [Side]
    }

    var body: some View {
        List {
            Section {
                TextField("Ask billz anything", text: $question, axis: .vertical)
                    .lineLimit(1...4)
                Button("Ask both") { ask() }
                    .disabled(busy || question.trimmingCharacters(in: .whitespaces).isEmpty)
                if busy { ProgressView() }
            } footer: {
                Text("Follow-ups (\u{201C}yes\u{201D}, \u{201C}the second one\u{201D}) go on to the last question's conversations. Changes the on-device model wants wait for your tap.")
            }
            ForEach($rounds) { $round in
                Section(round.question) {
                    ForEach($round.sides) { $side in
                        SideView(side: $side)
                    }
                }
            }
            if !rounds.isEmpty {
                Button("Start over", role: .destructive) { rounds = [] }
            }
        }
        .navigationTitle("Compare")
    }

    private func ask() {
        let text = question.trimmingCharacters(in: .whitespacesAndNewlines)
        question = ""
        busy = true
        // A follow-up carries on each side's conversation; otherwise each starts afresh.
        let follows = rounds.first.map { last in last.sides.contains { $0.answer?.needsReply == true } } ?? false
        let sides = Brain.allCases.map { brain in
            Side(brain: brain, conversation: follows
                 ? rounds.first!.sides.first { $0.brain == brain }!.conversation
                 : Conversation(brain: brain))
        }
        rounds.insert(Round(question: text, sides: sides), at: 0)
        Task {
            await withTaskGroup(of: (Int, Answer?, String?).self) { group in
                for (index, side) in sides.enumerated() {
                    group.addTask {
                        do { return (index, try await side.conversation.say(text), nil) }
                        catch { return (index, nil, error.localizedDescription) }
                    }
                }
                for await (index, answer, error) in group {
                    rounds[0].sides[index].answer = answer
                    rounds[0].sides[index].error = error
                }
            }
            busy = false
        }
    }
}

private struct SideView: View {
    @Binding var side: CompareView.Side
    @State private var confirming = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(side.brain.label).font(.caption.bold()).foregroundStyle(.secondary)
            if let answer = side.answer {
                Text(answer.said).textSelection(.enabled)
                Text(detail(answer)).font(.caption).foregroundStyle(.secondary)
                if let pending = answer.pending {
                    Button(confirming ? "Doing it…" : "Yes, do it (\(pending.tool))") { confirm(pending) }
                        .disabled(confirming)
                }
            } else if let error = side.error {
                Text(error).foregroundStyle(.red)
            } else {
                ProgressView()
            }
        }
        .padding(.vertical, 4)
    }

    private func detail(_ answer: Answer) -> String {
        let time = String(format: "%.1f s", answer.seconds)
        if answer.brain == .claude { return "\(time) · \(answer.tools.count) tool calls" }
        return "\(time) · " + (answer.tools.isEmpty ? "no tools" : answer.tools.joined(separator: ", "))
    }

    private func confirm(_ pending: PendingCall) {
        confirming = true
        Task {
            do { side.answer = try await side.conversation.confirm(pending) }
            catch { side.error = error.localizedDescription; side.answer = nil }
            confirming = false
        }
    }
}
