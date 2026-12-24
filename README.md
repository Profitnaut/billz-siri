# billz for Siri

A small iPhone app that lets Siri use billz. It is a client of billz's MCP connector, like
Claude: it signs in once through billz's own approval page, then each Siri action calls
one connector tool and reads the answer out.

| Say | Tool |
| --- | --- |
| "What needs my attention in billz" | `get_attention` (a spoken summary: overdue, today, this week's payments, money warnings, urgent) |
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

## Backpack Capture in Safari

`BackpackSafari/` is a Safari extension that ships inside the app. It updates a child's
schoolwork on schoolz from an iPhone. Turn it on in Settings › Apps › Safari › Extensions.

- **Reading** (`walk.js`): the pages run the update themselves. Each one reads itself, saves
  what it read and the update's place, and opens the next. There is no background script,
  because Safari may stop one at any time. Classroom first, then Genesis.
- **Looking over and sending** (`update.js`, the popup): connects the phone to schoolz with a
  code, shows what each class gave, and sends it only when asked.
- It never signs in or clicks anything on those sites. A sign-in page waits for the person.
- A class page is kept only once it has stopped growing. The popup shows how many items are
  marked done, because schoolz reads a missing "Completed" as not done.
- **Instructions** (`details.js`, on unless unticked): opens the assignments' own pages, after every class.
  Only unfinished work due within 14 days or posted within 7, never one already sent from this
  phone, at most 15 an update. One crash there ends them.
- `core-reduce.js`, `reducer.js`, `genesis-reducer.js`, `accounts.js`, `genesis-walk.js` and
  `auto-walk.js` are Backpack Capture's own, with their comments removed.

## First-time setup (after the Apple Developer membership is approved)

1. **Agreements.** At appstoreconnect.apple.com, accept the agreements it shows.
   Uploads fail until you do.
2. **Team ID.** developer.apple.com/account → Membership details → Team ID
   (10 characters). In the Apple Developer app: Account → Membership.
3. **API key.** App Store Connect → Users and Access → Integrations → App Store
   Connect API → Team Keys.
   - The first time, click **Request Access** and accept.
   - Click **+**, name it "billz CI", and pick the **Admin** role. Cloud signing needs
     Admin.
   - **Issuer ID** is above the key list. **Key ID** is in the key's row.
   - **Download** gives `AuthKey_<KeyID>.p8`. You can download it only once, so put it
     in 1Password right away.
4. **App record.** App Store Connect → Apps → **+** → New App: iOS, name "billz for
   Siri", bundle ID `com.profitnaut.billzsiri`, any SKU. If the bundle ID isn't
   listed, register it under developer.apple.com → Identifiers first.
5. **Secrets.** Each command prompts for its value; the last reads the file:
   ```
   gh secret set APPLE_TEAM_ID -R Profitnaut/billz-siri
   gh secret set ASC_KEY_ID -R Profitnaut/billz-siri
   gh secret set ASC_ISSUER_ID -R Profitnaut/billz-siri
   gh secret set ASC_KEY_P8 -R Profitnaut/billz-siri < ~/Downloads/AuthKey_XXXXXXXXXX.p8
   ```
   Or use GitHub → Settings → Secrets and variables → Actions → New repository secret,
   and paste the whole `.p8`, BEGIN and END lines included. Then delete the `.p8` from
   Downloads.
6. **Upload.** Actions → TestFlight → Run workflow. Install from the TestFlight app,
   open billz for Siri, sign in, and try "Hey Siri, what's coming up in billz".

## Building

The Xcode project is generated from `project.yml` with [XcodeGen](https://github.com/yonaskolb/XcodeGen):
`xcodegen generate`. It needs Xcode 26 (App Store uploads require it).

- **Build** (every push and pull request) compiles for the simulator, unsigned.
- **TestFlight** (run by hand) archives, signs with Xcode's cloud signing using an App Store
  Connect API key, and uploads. It needs the repository secrets listed at the top of
  `.github/workflows/testflight.yml`, and the app record `com.profitnaut.billzsiri` in
  App Store Connect. The build number is the workflow's run number.
