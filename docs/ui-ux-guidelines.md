# UI and UX guidelines

The people using EduCore are teachers on cheap Android phones, office staff on shared laptops, and parents who may read English as a second language. Every screen is judged by one question: **can a busy person do the job correctly on the first try?** (Spec v4.2 sections 16 and 17.)

## 1. Plain English (spec 17)

- **All words come from `packages/shared/src/words/en.ts`.** Components call `t("key")`; they never contain literal text. `pnpm check:words` fails the build on literal JSX text.
- Sentences: at most 15 words on screens; 25 for `help.*` and PDF text.
- **Do-not-show words** (checked automatically): Bursar, Marksheet, Examination Officer, submit, allocate, reconcile, reversal, void, invoice, credit, arrears, portal, module, tenant, MFA, TOTP and others listed in `words/check.ts`. Use: Finance Officer, Gradesheet, "Send to principal", "Cancel payment", "Bill", "Extra paid", "Parent page", "Security code".
- Error messages say what happened and what to do next. Never show codes, stack traces or database words.
- Money always shows the currency: `US$300.00`, `L$4,500.00`. LRD and USD are shown side by side, never added together, with the note "US$ and L$ are always kept apart."

## 2. Layout

| Area | Shell | Navigation |
|---|---|---|
| School staff | `AppShell`: dark sidebar on wide screens, drawer on phones, top bar with school name, sync status, notices and user menu | One list (`app/navigation.ts`) filtered by the person's permissions and the school's features: nobody sees an item they cannot use |
| Parents and students | `PortalShell`: light, single column, max 768 px | Child cards → child page with tabs (Attendance, Results, Fees) |
| EduCore team | `PlatformShell`: separate header labelled "EduCore team" | Schools, Plans — never mixed with school menus |
| Sign-in pages | `AuthLayout`: on the platform address, one centred card with the EduCore logo. On a school address (D72), the school's approved layout: `classic` (card, school logo above), `split` (school colour panel with logo, name, motto and welcome beside the card; stacks on phones) or `banner` (colour band with logo and name across the top). Unknown address: a plain message and no form. Paused school: a plain message and no branding. | Links between staff, parent and student sign-in |

Every page starts with `PageHeader`: a clear title, one sentence of help, and at most one main action on the right.

## 3. Components (apps/web/src/components/ui)

Button (primary, success, secondary, ghost, danger, link; sizes sm/md/lg), Card, Stat, Field with label/hint/error wired for screen readers, Input/Select/Textarea, Alert, EmptyState, ErrorState (with "Try again"), Skeleton, Spinner, StatusBadge (icon **and** words, never colour alone), DataTable (table on wide screens, cards on phones), Dialog and ConfirmDialog (Radix), Tabs, Toast, Money.

## 4. Rules that matter most

1. **Touch targets ≥ 44 px** (attendance buttons are 44 px; checked by the phone e2e test).
2. **Usable at 360 px wide.** Tables turn into cards; the roll's Save button stays visible at the bottom.
3. **A success message appears only after the server confirms.** Offline rolls say "Saved on this phone" — never "Sent".
4. **Dangerous actions ask first** with a ConfirmDialog that names the action ("Release grades", "Throw away rolls not sent").
5. **Reasons are required** for send-back, cancellation requests and settings changes; the hint says who will read it.
6. **Loading, empty and error states** exist for every list.
7. **Status = icon + word.** Colour is extra, not the message.
8. **Keyboard and screen readers:** skip link, labelled fields, `role="radiogroup"` for attendance, focus kept inside dialogs, `aria-live` toasts.
9. **Slow data:** the app shell is cached by the service worker; libraries are split into cached chunks; print layouts and EduCore team pages load only when opened.

## 4a. School branding (D72)

- Schools choose from 8 approved colours (green, blue, navy, maroon, purple, teal, brown, charcoal). Each passes 4.5:1 with white text. No free colour picker.
- The school's colour is used only on the sign-in pages: the side panel, the band or the top edge, and the initials circle. Buttons and the app itself keep EduCore's colours.
- The branding settings page shows a live preview beside the form, made with the same component as the real page.
- Text the school writes is shown as plain text. It is never read as markup.
- The logo has alt text "<school name> logo". With no logo, the school's initials are shown in a circle.

## 5. Colour and type

Tailwind tokens in `apps/web/tailwind.config.ts`: `brand` #102A43 (navy), `success` #15803D (green), `warning`, `danger`, `surface` (backgrounds and lines), `ink` (text). Font: Inter (self-hosted, no external requests). Body 15–16 px; headings 24–28 px.

## 6. Printed documents

Report cards (A4 landscape, six periods, two exams, yearly average, Aggregate/Average/Rank/Conduct/Progress/Days rows, grades below the pass mark in red), Nursery/KG rating cards, transcripts (A4 portrait with back page) and receipts follow the Liberian samples supplied by the client. **Signature lines and the stamp area are always blank.** EduCore never prints a signature image or a stamp it did not receive from the school, and the screen preview is labelled as a sample with made-up names.
