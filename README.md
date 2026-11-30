# billz for Siri

A small iPhone app that lets Siri use billz. It is a client of billz's MCP connector, like
Claude: it signs in once through billz's own approval page, then each Siri action calls
one connector tool and reads the answer out.

| Say | Tool |
| --- | --- |
| "What's coming up in billz" | `payments_coming_up`, `calendar_agenda` |
| "Search billz" | `search_everything` (not Gmail: too slow for Siri) |
| "Add a to-do in billz" | `add_todo_item` |
| "Find something in billz" | `find_stuff` |
| "Tell billz where I put something" | `put_stuff` |

Siri asks for the words, the to-do or the thing after the phrase. The same actions show up
in the Shortcuts app.

## How it signs in

- The app registers itself with billz (dynamic client registration) and keeps its client
  secret and tokens in the Keychain, on this device only.
- Sign-in is OAuth with PKCE in a sign-in sheet that shares Safari's billz session. The
  approval page names the app and lets the person pick its tools.
- billz accepts the app's callback, `com.profitnaut.billzsiri:/oauth/callback`, by exact
  match (`SIRI_APP_CALLBACK` in billz's `backend/mcp_oauth_provider.py`). Change both
  together.
- Each action asks for Face ID on a locked phone.
- Revoke the app in billz under Admin › MCP logins.

## Building

The Xcode project is generated from `project.yml` with [XcodeGen](https://github.com/yonaskolb/XcodeGen):
`xcodegen generate`. It needs Xcode 26 (App Store uploads require it).

- **Build** (every push and pull request) compiles for the simulator, unsigned.
- **TestFlight** (run by hand) archives, signs with Xcode's cloud signing using an App Store
  Connect API key, and uploads. It needs the repository secrets listed at the top of
  `.github/workflows/testflight.yml`, and the app record `com.profitnaut.billzsiri` in
  App Store Connect. The build number is the workflow's run number.
