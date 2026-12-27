# Transaction Flow

## Local sign-in

Use HTTPS or localhost. New accounts require an email address and a password of 15–128 characters. Spaces and Unicode are supported. Use a unique passphrase. Existing accounts can still sign in with their original password. The first successful sign-in replaces the legacy Base64 record with a salted PBKDF2-HMAC-SHA-256 verifier (600,000 iterations).

Sign-in is a local browser lock. It does not verify email ownership or encrypt transaction records. Anyone with access to the browser profile may be able to read or modify local data. After this update, sign in again to refresh your session.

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
