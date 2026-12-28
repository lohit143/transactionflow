# Transaction Flow account emails

After connecting custom SMTP in Supabase Authentication → Emails, set these subjects and paste each HTML file into its matching template source.

| Template | Subject | Source |
| --- | --- | --- |
| Confirm sign up | Confirm your Transaction Flow email address | [confirmation.html](confirmation.html) |
| Reset password | Reset your Transaction Flow cloud password | [recovery.html](recovery.html) |

Keep `{{ .ConfirmationURL }}` intact so Supabase supplies the verification link and redirect. Disable link tracking in the mail provider. Check the logo at the production URL and test both flows with a test account before rollout. Committing these files alone does not update hosted Supabase.
