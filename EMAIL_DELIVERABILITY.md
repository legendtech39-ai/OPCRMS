# Applicant Email Deliverability

Password-reset messages must be sent from an authenticated college mailbox. Application code cannot override a receiving provider's spam decision; the sending domain and mailbox must establish trust.

## Required production configuration

1. Use a Google Workspace mailbox on the college domain for `GMAIL_USER`, such as `no-reply@college.edu`. Do not use a personal Gmail account or an address from another domain.
2. In the domain DNS provider, publish the SPF record supplied by Google Workspace. If an SPF record already exists, merge Google's `include:_spf.google.com` mechanism into that single record; do not publish a second SPF record.
3. In Google Workspace Admin, enable DKIM for the sending domain, publish the DNS TXT record Google provides, and wait until the status shows that authentication is active.
4. Publish a DMARC TXT record at `_dmarc.<college-domain>` with a monitoring policy first. Review the reports for aligned SPF or DKIM passes before moving to a stricter policy.
5. Set `APP_BASE_URL` to the public HTTPS address of this system, and set `MAIL_FROM_NAME` to the official college sender name.

## Verification

Send a reset message to a Gmail inbox, open **Show original**, and confirm SPF, DKIM, and DMARC all show `PASS` and align with the domain in the `From` address. Do not send production reset messages until these checks pass.

Google recommends SPF, DKIM, and DMARC for all domains sending to Gmail. See [Google's sender guidelines](https://support.google.com/mail/answer/81126).
