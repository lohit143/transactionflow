# Transaction Flow

## Email-first sign-in

Use HTTPS or localhost. New accounts require an email address and a password of 8–128 characters. Spaces and Unicode are supported. Use a unique passphrase. Existing accounts can still sign in with their original password. The first successful sign-in replaces the legacy Base64 record with a salted PBKDF2-HMAC-SHA-256 verifier (600,000 iterations).

Offline sign-in uses a local browser lock. It cannot verify email ownership or encrypt transaction records. Anyone with access to the browser profile may be able to read or modify local data. After this update, sign in again to refresh your session.

**Transaction Flow** is a lightweight, offline-first personal and small-business finance tracker built for managing daily income (**Credit**) and expenses (**Debit**) in Indian Rupees (`₹`). It provides an instant overview of total money received, total money paid, and current net balance, along with smart filtering, searchable entries, and CSV/PDF reporting—all stored locally in your browser.

---

## Use Cases

| Use Case | How to Use It | Outcome |
| --- | --- | --- |
| **Daily Personal Expense Tracking** | Log daily **Debit (Paid)** and **Credit (Received)** entries with Cash or Online mode | Track where money goes and view your real-time net balance |
| **Shop / Cashbook Reconciliation** | Filter by today's date and `Cash` payment mode | Verify exact cash-in and cash-out totals at the end of the day |
| **Client & Vendor Payment History** | Use **Smart Search** by user name or `Reference ID` | Quickly locate when a payment was made or received, along with remarks |
| **Period-Based Financial Reporting** | Set `Date From` / `Date To` (and optional type/mode filters) and click **Export PDF** or **Export CSV** | Generate a clean, shareable A4 PDF report or spreadsheet backup |

---

## Key Features

- **Real-Time Summary Dashboard**:
  - Displays **Total Credit** (Money Received), **Total Debit** (Money Paid), and **Total Amount / Current Balance** (`Total Credit − Total Debit`).
  - Automatically recalculates totals based on the currently active filters.
- **Validated & Compact Transaction Form**:
  - Radio button selectors for **Transaction Type** (`Debit (Paid)` / `Credit (Received)`) and **Payment Mode** (`Cash` / `Online`).
  - Clear mandatory indicators (`*`) for required fields (`Transaction Type`, `Date`, `Time`, `Payment Mode`, `Amount`) while keeping `Reference ID`, `Paid to / Received from`, and `Remarks` optional.
  - Inline error messages, red input highlighting, and a shake animation when submitting invalid or missing required data.
  - **Dynamic User Label & Searchable Dropdown**: Automatically switches label between **Paid to** (for Debit) and **Received from** (for Credit), and suggests existing users from your history with keyboard navigation (`↑`, `↓`, `Enter`, `Esc`).
- **Compact Transaction Cards**:
  - Clean card layout showing **Debit** (with an outgoing arrow icon) and **Credit** (with an incoming arrow icon), payment mode badge, amount, optional counterparty/remarks/reference ID, timestamp, and a confirmation-protected **Delete** action.
  - Infinite-scroll loading (15 transactions at a time) for smooth performance with large histories.
- **Multi-Criteria Filtering & Smart Search**:
  - Filter by `Date From`, `Date To`, `Type` (`All` / `Credit` / `Debit`), `Payment Mode` (`All` / `Cash` / `Online`), and keyword search across `Ref ID`, `User`, `Remarks`, and `UUID`.
- **Data Backup & Reporting**:
  - **Export CSV** & **Import CSV** for portable backups and migrating records across browsers.
  - **Export PDF** to generate a formatted A4 report containing summary totals and a structured transaction table.
- **Light & Dark Mode + Local Account Lock**:
  - Toggle between Light and Dark themes (persisted in `localStorage`).
  - Client-side login screen to gate access on the current browser session.

---

## How It Helps Users

1. **Zero Setup & Offline-Ready**: Works directly in the browser with no backend server or external account required—your data stays private on your device.
2. **Faster Data Entry**: Pre-filled current date and time, one-click radio buttons, optional non-essential fields, and instant user suggestions reduce repetitive typing.
3. **Fewer Mistakes**: Immediate visual validation (red borders, shake feedback, and clear messages) prevents incomplete or invalid amounts from being saved, while a delete confirmation modal prevents accidental removals.
4. **Instant Clarity**: Visual color coding (green for Credit, red for Debit) with directional arrow icons and live filtered summaries make it easy to understand cash flow at a glance.

---

## Techniques & Tech Stack

| Technology / Technique | Role in the Application |
| --- | --- |
| **React 19 & TypeScript** | Modular, type-safe UI components (`TransactionForm`, `SummaryWidget`, `FilterControls`, `TransactionList`, `LoginScreen`, `ConfirmModal`) |
| **React Hook Form** | Form state management, custom validation rules, and error handling without unnecessary re-renders |
| **React Portal (`createPortal`)** | Renders the searchable user suggestion dropdown at `document.body` with `fixed` positioning so it never clips inside parent containers |
| **Tailwind CSS & Lucide React** | Responsive grid layouts, dark mode (`class` strategy), and crisp UI icons (`ArrowUpRight`, `ArrowDownLeft`, `Search`, etc.) |
| **Custom CSS Keyframes (`@keyframes shake`)** | Smooth horizontal shake animation on invalid form submission |
| **IndexedDB (`TransactionDB`) & UUID** | Client-side persistent storage with indexed fields (`date`, `time`, `type`, `paymentMode`, `counterparty`, `remarks`, `refId`) |
| **IntersectionObserver** | Incremental lazy-loading of transaction cards as the user scrolls |
| **PapaParse** | Fast client-side CSV parsing and serialization for import/export |
| **jsPDF & jsPDF-AutoTable** | Dynamically loaded A4 PDF report generation |
| **Vite 7** | Fast local development server and optimized production bundling |

---

## Running Locally

Requires **Node.js** (20.19+ or 22.12+) and **npm**.

```sh
npm install
npm run dev
```

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite local development server |
| `npm run build` | Type-check with TypeScript and build production assets to `dist/` |
| `npm run lint` | Run ESLint across the project |
| `npm run preview` | Preview the production build locally |

---

## Project Structure

- [src/App.tsx](src/App.tsx) — Core application logic, IndexedDB wrapper, dashboard widgets, form, filters, and transaction list.
- [src/index.css](src/index.css) — Tailwind directives and custom `@keyframes shake` animation.
- [package.json](package.json) — Dependencies and npm scripts.

## Install and use offline

Open the production site over HTTPS while online. Keep it open until the first download finishes (about 5 MB before compression). Use Install app in Chrome or Edge, or Share > Add to Home Screen in Safari. Installation is optional. Try reopening offline before travelling.

The service worker caches the app, both login themes and the PDF export tools. Transactions and local accounts stay in IndexedDB. Clearing site data can erase them. Save an encrypted backup for each account before clearing storage or changing browsers.

To pick up updates, open the site online, then close all Transaction Flow tabs and app windows and reopen it. Updates wait for open windows to close so an unfinished entry is not interrupted.

For local testing, run `npm run build` followed by `npm run preview`. Development mode does not register a worker. Run `npm run test:offline` with Chrome installed to test a production build in a temporary profile.

## Encrypted transaction backup and restore

1. Open **Import / Export → Backup & restore** for each local account. Choose a separate passphrase of 15–128 characters. Keep it in a password manager. Download the .tfb file and keep it outside browser storage.
2. Verify the file with **Restore → Preview backup** before removing any local data. Preview never writes to storage. Backup includes every active transaction in that account regardless of filters, plus the account email and export date. It excludes deleted entries, login credentials, sessions, settings, sync metadata and local shares.
3. On a new browser, sign in with the same email. Turn off Auto sync for that pair. Select the file, enter the backup passphrase and review the counts.
4. Choose **Restore missing entries**. Existing UUIDs, including edited entries and pending deletions, are kept. An interrupted write rolls back. Restoring does not contact Supabase. Later manual sync or re-enabling Auto sync includes restored entries and may require conflict review.

The 32 MiB limit applies to the encrypted file. The TFB1 format uses Web Crypto AES-256-GCM with a fresh 12-byte IV and a PBKDF2-SHA256 key derived with 600,000 iterations and a random 16-byte salt. A lost passphrase cannot be recovered. Only .tfb files are encrypted by this feature. IndexedDB records, CSV and PDF exports are not encrypted. Email matching helps avoid accidental account mix-ups. Anyone with the backup and passphrase can read it.

## Optional cloud storage

Enter an email and choose Continue. A saved profile goes straight to password entry. For a new browser, enter the email code or open the link. Use just one of these methods per email. If you open the link elsewhere, compare the device numbers and approve only your own request. Alternatively, continue on the device that opened the link. The original app checks every four seconds while visible and online, and when returning to the app. Refreshing that tab preserves the pending request for up to ten minutes. Closing the tab can discard it. Resending replaces the request and has a 60-second cooldown. Provider limits still apply. The app checks password status only for the verified user. Existing accounts enter their password. New accounts choose one. Verification alone never opens the local ledger. The email provider must deliver both signup and magic links.

When offline, a new profile can only set a device password. Reconnect and sign in again to finish registration. Connected profiles refresh the offline verifier after an online password change when the saved Supabase user ID matches. Older profiles with separate credentials retain their original pairing to avoid uploading local credentials or merging unrelated accounts.

Before deploying, apply missing migrations in order, including `supabase/migrations/20270101000100_device_pairing.sql`. Apply `supabase/migrations/20270104000100_space_entry_details.sql` before releasing the shared entry dialog, which saves time, payment mode, party and reference ID. Follow the [email and redirect setup](supabase/templates/README.md). Enable email signups and email confirmation. Configure SMTP before opening signup to external users. Supabase may generate a temporary password for magic-link signup, so a pending marker distinguishes a user-selected password. This marker is only a UI hint.

Pairing grants a trusted device access to the account. The requesting tab keeps a temporary P-256 private key in sessionStorage. Its public key travels in the redirect. Explicit approval encrypts the Supabase access token using jose (ECDH-ES and A256GCM). The relay never receives a plaintext token in its payload or a refresh token. A public RPC returns only ciphertext by mailbox ID. One envelope per user is readable for ten minutes, then removed on a subsequent approval or account deletion. The app checks the verified email again before showing the password screen. Expiry of the relay does not revoke an already delivered access token, which remains valid until its Supabase expiry.

The tab stores the cloud session in sessionStorage for the current local account. Reopening the panel verifies or refreshes it when online. Disconnect or local logout clears it immediately. Remote session revocation is best effort and unavailable offline. The client uses a public publishable key. Never put an administrative key in the web app.

A red dot on **Sync** means cloud changes are waiting. With Auto sync on, detected changes trigger a sync after a short delay while the app is visible and online. In manual mode, select **Sync** to receive them. Apply 20261231000100_sync_notifications.sql to enable private Realtime notifications. Inserts and updates send an empty event to the owner's channel. The receiving device compares cloud revisions with its own ledger before showing a dot. The sending device has already applied those revisions. While the app is visible and connected, it checks the latest cloud timestamp every 30 seconds and on focus or reconnect. On first check, after sync or when the timestamp changes, it compares IDs, versions and deletion markers. These checks do not download amounts, names or notes, upload changes or modify your ledger. Open Sync settings for details.

Choose **Sync** in the header to exchange all transactions for the current account, including filtered entries and deletions. Auto sync defaults to off. Without opt-in, signing in, editing, reconnecting and restarting never trigger transaction transfers. Local password hashes stay on this device. Sharing always goes through the cloud and needs an internet connection. The first sync reserves a one-to-one account pairing in this browser, even if the transfer is interrupted. Disconnecting does not remove the pairing or either copy.

A transaction keeps its UUID across devices. Retrying after a lost response compares both copies before writing. Different UUIDs remain distinct even with identical amounts and dates. The server keeps soft-deleted rows for other devices. Conflicting edits to the same UUID are skipped rather than overwritten. Open Sync settings to review both copies. Keep local writes your device copy to the cloud. Keep cloud replaces the local copy. Choosing a deletion removes the entry. Changed revisions require a fresh review. For an interrupted sync, reconnect and choose **Sync now** again. The Chrome offline test intercepts Supabase Auth and transaction requests and exercises signup, confirmation, reset, sign-in and disconnect without delivering emails.

Enable **Auto sync** in Sync settings to start syncing the entire ledger, including deletions, for this local and cloud account pair in this browser. The choice persists across login sessions. While signed in and visible the app checks after changes, reconnecting, returning to the tab and every five minutes. Closing the app pauses sync. You can switch it off offline and keep using Sync now. Turning it off cannot undo writes already committed. A conflict count in Sync settings indicates entries awaiting review.

The transactionflow production project received the schema in supabase/migrations/20261227000100_transactions.sql through SQL Editor. Do not run it again there. Before enabling CLI or GitHub migration deployment, compare the deployed schema and reconcile version 20261227000100 with the remote migration history.

For a fresh Supabase project apply both migrations in order. Each authenticated user owns a separate set of transaction identifiers. Omit user_id on insert. For edits, filter by uuid and the last known version, then check that one row changed. Set deleted_at to mark a deletion. Pull deletion markers as well as live rows. Filter deleted_at IS NULL for reports. The server maintains revision numbers and timestamps.

Run npm test to exercise local storage and the SQL migration in isolated PostgreSQL with simulated Supabase roles. Run npm run test:offline for the Chrome offline workflow.
