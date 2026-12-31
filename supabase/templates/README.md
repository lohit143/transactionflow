# Transaction Flow account emails

After connecting custom SMTP in Supabase Authentication → Emails, set these subjects and paste each HTML file into its matching template source.

| Template | Subject | Source |
| --- | --- | --- |
| Confirm sign up | Confirm your Transaction Flow email address | [confirmation.html](confirmation.html) |
| Magic Link | Continue to Transaction Flow | [magic-link.html](magic-link.html) |
| Reset password | Reset your Transaction Flow cloud password | [recovery.html](recovery.html) |

Keep `{{ .ConfirmationURL }}` intact so Supabase supplies the verification link and redirect. Disable link tracking in the mail provider. Check the logo at the production URL and test both flows with a test account before rollout. Committing these files alone does not update hosted Supabase.

## Device pairing

Keep both `{{ .Token }}` and `{{ .ConfirmationURL }}` in signup and magic link emails. The numeric code and link are alternatives. Using either consumes the verification. The device number on screen is separate from the emailed code.

In Authentication → URL Configuration, retain the exact root URLs used for recovery. Allow these additional redirect patterns for pairing, restricting development URLs to trusted environments.

- `https://transactionflow.netlify.app/?pair=**`
- `http://localhost:5173/?pair=**`

Use the production URL as Site URL. Apply the device pairing migration before publishing the client. Confirm that a real email link returns to the requesting app origin with the `pair` query intact and shows matching numbers in two independent browsers. If the redirect falls back to the Site URL, check the allowlist. Test an OTP in a separate request.
