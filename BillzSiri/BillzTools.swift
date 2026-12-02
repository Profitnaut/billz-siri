import Foundation

/// The connector tools Siri uses, each turned into a few sentences to say.
/// What billz returns is people's and senders' words: it is only read out, never acted on.
enum BillzTools {
    static func search(_ words: String) async throws -> String {
        // Gmail's own search is slow; Siri waits only so long. The rest of billz is searched.
        let out = try await MCPClient.call("search_everything", ["words": words, "include_email": false, "limit": 3])
        if let error = out["error"] as? String { return error }
        let found = out["found"] as? [[String: Any]] ?? []
        guard !found.isEmpty else {
            let places = (out["searched"] as? [String] ?? []).map { $0.replacingOccurrences(of: "_", with: " ") }
            return "Nothing in billz has \u{201C}\(words)\u{201D}." + (places.isEmpty ? "" : " I looked in \(list(places)).")
        }
        var lines = found.prefix(4).map { hit -> String in
            var line = "\(text(hit["where"]) ?? "billz"): \(text(hit["what"]) ?? "")"
            if let when = Spoken.when(hit["when"]) { line += ", \(when)" }
            return line + "."
        }
        if out["partial"] != nil { lines.insert("Nothing has all those words; closest:", at: 0) }
        if let missing = out["not_on_a_calendar"] as? [[String: Any]], !missing.isEmpty {
            lines.append("\(missing.count == 1 ? "One appointment" : "\(missing.count) appointments") written down there \(missing.count == 1 ? "is" : "are") on no calendar.")
        }
        return lines.joined(separator: " ")
    }

    static func comingUp() async throws -> String {
        let pay = try await MCPClient.call("payments_coming_up", [:])
        let week = Calendar.current.date(byAdding: .day, value: 7, to: Date())!
        let payments = (pay["payments"] as? [[String: Any]] ?? []).filter { item in
            (item["late"] as? Bool == true) || (Spoken.date(item["on"]).map { $0 <= week } ?? true)
        }
        var parts: [String] = []
        if payments.isEmpty { parts.append("Nothing to pay this week.") }
        // Grouped by day, so each date is said once: "Due Sunday: the auto loan, $804.12."
        var days: [(day: String, items: [String])] = []
        for item in payments.prefix(8) {
            let day = item["late"] as? Bool == true ? "Overdue" : "Due \(Spoken.when(item["on"]) ?? "soon")"
            if let i = days.firstIndex(where: { $0.day == day }) { days[i].items.append(payment(item)) }
            else { days.append((day, [payment(item)])) }
        }
        for (day, items) in days { parts.append("\(day): \(items.joined(separator: "; and ")).") }
        if payments.count > 8 { parts.append("And \(payments.count - 8) more.") }

        // The family's Google calendars are a parent's only: anyone else just hears the payments.
        if let agenda = try? await MCPClient.call("calendar_agenda", ["days": 2]), agenda["error"] == nil {
            let events = agenda["events"] as? [[String: Any]] ?? []
            if events.isEmpty { parts.append("Nothing on the calendars today or tomorrow.") }
            // One mention per title a day, with each start time: the same event on two
            // calendars, or a run of "Work Meetings", is said once.
            var order: [String] = []
            var titles: [String: [String]] = [:]
            var starts: [String: [String: [String]]] = [:]
            for event in events {
                let day = Spoken.when(event["on"]) ?? "soon"
                let title = text(event["what"]) ?? "Something"
                if titles[day] == nil { order.append(day); titles[day] = []; starts[day] = [:] }
                if !titles[day]!.contains(title) { titles[day]!.append(title) }
                if let at = start(text(event["hours"])), !starts[day]![title, default: []].contains(at) {
                    starts[day]![title, default: []].append(at)
                }
            }
            for (n, day) in order.enumerated() {
                let all = titles[day]!
                let said = all.prefix(8).map { title -> String in
                    let at = starts[day]![title] ?? []
                    return at.isEmpty ? title : "\(title) at \(list(at))"
                }
                let head = n == 0 ? "On the calendar \(day)" : day.prefix(1).uppercased() + day.dropFirst()
                parts.append("\(head): " + said.joined(separator: "; ") + (all.count > 8 ? "; and \(all.count - 8) more." : "."))
            }
        }
        return parts.joined(separator: " ")
    }

    /// The top of Attention, summed up to say in about half a minute: what's overdue, today,
    /// this week's payments, money warnings and urgent suggestions. The rest stays on the page.
    static func attention() async throws -> String {
        let out = try await MCPClient.call("get_attention", [:])
        if let error = out["error"] as? String { return error }
        return attentionSummary(out)
    }

    static func attentionSummary(_ out: [String: Any]) -> String {
        func items(_ section: String) -> [[String: Any]] { out[section] as? [[String: Any]] ?? [] }
        var parts: [String] = []

        let overdue = titles(items("act_now"))
        if !overdue.isEmpty {
            parts.append("\(overdue.count == 1 ? "One thing is" : "\(overdue.count) things are") overdue: \(some(overdue, 3)).")
        }
        let today = titles(items("today"))
        if !today.isEmpty { parts.append("Today: \(some(today, 4)).") }

        let week = Calendar.current.date(byAdding: .day, value: 7, to: Date())!
        let payments = items("payments").filter { item in
            (item["late"] as? Bool == true) || (Spoken.date(item["on"]).map { $0 <= week } ?? false)
        }
        if !payments.isEmpty {
            let said = payments.prefix(3).map { item -> String in
                let when = item["late"] as? Bool == true ? "overdue" : Spoken.when(item["on"]) ?? "soon"
                return "\(payment(item)), \(when)"
            }
            let more = payments.count > 3 ? "; plus \(payments.count - 3) more" : ""
            parts.append("To pay this week: \(said.joined(separator: "; "))\(more).")
        }
        // "Home Depot Credit Card ...: payments fall short of the promo", "short by $38.60 · pay $115.00 a month"
        for warning in items("money").prefix(2) {
            let what = (text(warning["what"]) ?? "").components(separatedBy: ": ")
            var line = "Heads up: " + ([name(what[0])] + what.dropFirst()).joined(separator: " ")
            if var detail = text(warning["detail"]) {
                // "fall short of the promo, short by $38.60" says it twice: "…of the promo by $38.60".
                if line.contains("short"), detail.hasPrefix("short by ") { detail.removeFirst("short ".count) }
                line += (detail.hasPrefix("by ") ? " " : ", ") + money(detail.replacingOccurrences(of: " · ", with: "; "))
            }
            parts.append(line + ".")
        }
        let urgent = titles(items("proposed").filter { (text($0["detail"]) ?? "").hasPrefix("Urgent") })
        if !urgent.isEmpty { parts.append("Urgent: \(some(urgent, 2)).") }
        if let sort = items("to_fill_in").first.flatMap({ text($0["what"]) }) { parts.append("And \(sort).") }
        return parts.isEmpty ? "Nothing needs you on Attention right now." : parts.joined(separator: " ")
    }

    /// Each item's title once, short enough to say.
    private static func titles(_ items: [[String: Any]]) -> [String] {
        var seen: [String] = []
        for item in items {
            let title = short(text(item["what"]) ?? "")
            if !title.isEmpty, !seen.contains(title) { seen.append(title) }
        }
        return seen
    }

    /// The first few, then how many more: "A, B, C, plus 3 more".
    private static func some(_ items: [String], _ n: Int) -> String {
        items.count <= n ? list(items) : items.prefix(n).joined(separator: ", ") + ", plus \(items.count - n) more"
    }

    /// A title cut to what's worth saying: before its first aside or colon, and before a
    /// trailing clause ("Get EcoShield to bring the bait boxes they promised to both properties…").
    static func short(_ raw: String) -> String {
        var said = raw
        if said.hasPrefix("Done? ") { said.removeFirst("Done? ".count) }
        // "Ryan: 2 assignments due" → "Ryan has 2 assignments due"
        said = said.replacingOccurrences(of: #"^(\w+): (\d+ assignments? due)$"#, with: "$1 has $2", options: .regularExpression)
        for stop in [" (", ": ", "; ", ". ", " – ", " - "] where said.count > 40 {
            if let cut = said.range(of: stop) { said = String(said[..<cut.lowerBound]) }
        }
        let words = said.split(separator: " ").map(String.init)
        guard words.count > 10 else { return said }
        let clause: Set<String> = ["they", "that", "which", "who", "so", "because", "before", "after", "using", "from", "with"]
        if let i = words.indices.dropFirst(3).first(where: { clause.contains(words[$0].lowercased()) }) {
            return words[..<i].joined(separator: " ")
        }
        return words.prefix(10).joined(separator: " ")
    }

    /// A payment billz is still waiting on, as Siri asks to confirm it.
    struct Owed {
        let key: String
        let said: String
    }

    /// The payment billz lists that best fits what was said ("Home Depot", "the solar loan"):
    /// the most of its words in the payment's name, a late one first, then the soonest.
    static func findPayment(_ words: String) async throws -> Result<Owed, BillzError> {
        let pay = try await MCPClient.call("payments_coming_up", [:])
        if let error = pay["error"] as? String { return .failure(BillzError(message: error)) }
        let filler: Set<String> = ["the", "my", "a", "an", "bill", "payment", "for", "on", "i", "paid", "to"]
        let wanted = words.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber })
            .map(String.init).filter { !filler.contains($0) }
        let items = (pay["payments"] as? [[String: Any]] ?? []).filter { $0["kind"] as? String == "payment" }
        let scored = items.compactMap { item -> (Int, [String: Any])? in
            let name = name(text(item["what"]) ?? "").lowercased()
            let hits = wanted.filter { name.contains($0) }.count
            return hits > 0 ? (hits, item) : nil
        }
        guard let best = scored.max(by: { a, b in
            if a.0 != b.0 { return a.0 < b.0 }
            let lateA = a.1["late"] as? Bool == true, lateB = b.1["late"] as? Bool == true
            if lateA != lateB { return !lateA }
            return (text(a.1["on"]) ?? "") > (text(b.1["on"]) ?? "")
        })?.1, let key = text(best["key"]) else {
            return .failure(BillzError(message: "billz isn't waiting on a payment called \u{201C}\(words)\u{201D}."))
        }
        let when = best["late"] as? Bool == true ? "overdue" : Spoken.when(best["on"]).map { "due \($0)" } ?? ""
        return .success(Owed(key: key, said: [payment(best), when].filter { !$0.isEmpty }.joined(separator: ", ")))
    }

    static func markPaid(_ owed: Owed) async throws -> String {
        let out = try await MCPClient.call("mark_payment_paid", ["key": owed.key])
        if let error = out["error"] as? String { return error }
        return "Marked paid: \(owed.said). It's off the reminders now."
    }

    /// A payment as said aloud: "Citi Card, $29 minimum due" or "Dividend Solar Loan, $338.14, on autopay".
    private static func payment(_ item: [String: Any]) -> String {
        var line = name(text(item["what"]) ?? "A payment")
        let segments = (text(item["detail"]) ?? "").components(separatedBy: " · ")
        if let first = segments.first, first.contains("$") { line += ", " + money(first) }
        if let autopay = segments.first(where: { $0.hasPrefix("autopay") }) {
            let amount = autopay.split(separator: " ").first(where: { $0.hasPrefix("$") })
            line += amount.map { ", autopay pays \(money(String($0)))" } ?? ", on autopay"
        }
        if let short = segments.first(where: { $0.contains("not enough") || $0.contains("short") }) {
            line += ", " + money(short.replacingOccurrences(of: "···", with: "ending "))
        }
        return line
    }

    /// billz names an account after its bank and then its own name, which often starts
    /// with the bank again ("Citi Citi Card"), and may end in its number: both are noise aloud.
    static func name(_ raw: String) -> String {
        var said = raw.replacingOccurrences(of: "®", with: "")
        if said.hasPrefix("Past due: ") { said.removeFirst("Past due: ".count) }
        // "Home Depot Credit Card - Personal Credit Card The Home Depot Consumer Credit Card"
        if let cut = said.range(of: " - ") { said = String(said[..<cut.lowerBound]) }
        var words = said.split(separator: " ").map(String.init)
        for n in stride(from: min(3, words.count / 2), through: 1, by: -1)
        where Array(words[0..<n]) == Array(words[n..<(2 * n)]) {
            words.removeFirst(n)
            break
        }
        if words.count > 1, let last = words.last, last.allSatisfy(\.isNumber) { words.removeLast() }
        return words.joined(separator: " ")
    }

    /// "$29.00" is said "twenty-nine dollars and zero cents": drop whole cents.
    static func money(_ text: String) -> String {
        text.replacingOccurrences(of: #"(\$[\d,]+)\.00\b"#, with: "$1", options: .regularExpression)
    }

    /// The start of billz's hours ("9:30–10 am" → "9:30 am"), taking the end's am or pm when the start has none.
    static func start(_ hours: String?) -> String? {
        guard let hours, !hours.isEmpty else { return nil }
        let ends = hours.components(separatedBy: "–")
        var first = ends[0].trimmingCharacters(in: .whitespaces)
        if !first.hasSuffix("am"), !first.hasSuffix("pm"),
           let suffix = ["am", "pm"].first(where: { ends.last?.hasSuffix($0) == true }) {
            first += " \(suffix)"
        }
        return first
    }

    static func addTodo(_ title: String, due: Date?) async throws -> String {
        var arguments: [String: Any] = ["title": title]
        if let due { arguments["due_date"] = Spoken.isoDay(due) }
        let out = try await MCPClient.call("add_todo_item", arguments)
        if let error = out["error"] as? String { return error }
        var said = "Added \u{201C}\(title)\u{201D} to the to-do list"
        if let due, let when = Spoken.when(Spoken.isoDay(due)) { said += ", due \(when)" }
        said += "."
        if out["warning"] != nil { said += " It reads like an appointment that's on no calendar: add it to the calendar too." }
        return said
    }

    static func findStuff(_ thing: String) async throws -> String {
        let out = try await MCPClient.call("find_stuff", ["words": thing])
        if let error = out["error"] as? String { return error }
        let things = out["things"] as? [[String: Any]] ?? []
        guard !things.isEmpty else {
            if let owned = (out["on_inventory"] as? [[String: Any]])?.first, let name = text(owned["name"]) {
                return "Nobody has said where \(thing) is, but Inventory has \(name)" + (text(owned["where"]).map { ", at \($0)." } ?? ".")
            }
            return "Nobody has told billz where \(thing) is. Tell me where it is and I'll remember."
        }
        return things.prefix(3).map { item -> String in
            var line = "\(text(item["name"]) ?? thing): \(text(item["where"]) ?? "nobody has said")"
            if let since = Spoken.when(item["since"]) { line += ", since \(since)" }
            return line + "."
        }.joined(separator: " ")
    }

    static func putStuff(_ thing: String, place: String) async throws -> String {
        let out = try await MCPClient.call("put_stuff", ["things": [thing], "where": place])
        if let error = out["error"] as? String { return error }
        if let unsure = (out["unsure"] as? [[String: Any]])?.first {
            let choices = (unsure["choices"] as? [String] ?? []).prefix(4)
            return "\(text(unsure["error"]) ?? "That fits more than one.")" + (choices.isEmpty ? "" : " Say one of: \(list(Array(choices))).")
        }
        guard let put = (out["put"] as? [[String: Any]])?.first else { return "billz didn't record it." }
        var said = "Got it: \(text(put["name"]) ?? thing) is in \(text(put["where"]) ?? place)."
        if put["new_place"] as? Bool == true { said += " That's a new place on Stuff." }
        return said
    }

    private static func text(_ value: Any?) -> String? {
        guard let value = value as? String, !value.isEmpty else { return nil }
        return value
    }

    private static func list(_ items: [String]) -> String {
        ListFormatter.localizedString(byJoining: items)
    }
}

/// Dates as billz gives them (an ISO day, or a time with its offset), said the way people do.
enum Spoken {
    static func date(_ value: Any?) -> Date? {
        guard let raw = value as? String else { return nil }
        if raw.count == 10 { return dayFormatter.date(from: raw) }
        return withFraction.date(from: raw) ?? plain.date(from: raw)
    }

    static func when(_ value: Any?) -> String? {
        guard let raw = value as? String, let date = date(raw) else { return nil }
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        let day = calendar.startOfDay(for: date)
        let days = calendar.dateComponents([.day], from: today, to: day).day ?? 0
        let dayWords: String
        switch days {
        case 0: dayWords = "today"
        case 1: dayWords = "tomorrow"
        case -1: dayWords = "yesterday"
        case 2...6: dayWords = date.formatted(.dateTime.weekday(.wide))
        default: dayWords = date.formatted(.dateTime.month(.abbreviated).day())
        }
        guard raw.count > 10 else { return dayWords }
        return "\(dayWords) at \(date.formatted(date: .omitted, time: .shortened))"
    }

    static func isoDay(_ date: Date) -> String { dayFormatter.string(from: date) }

    private static let dayFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    private static let withFraction: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    private static let plain = ISO8601DateFormatter()
}
