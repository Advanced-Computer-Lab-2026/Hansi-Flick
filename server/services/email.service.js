// Owner: Arwa (password reset, req 2). Also used by Adham (req 13).
//
// Placeholder so everyone can call sendEmail today. It only logs; Arwa replaces
// the body with real SMTP sending (settings in .env) and keeps the signature.
export async function sendEmail(to, subject, html) {
  console.log(`[email] to=${to} subject="${subject}"\n${html}`)
}
