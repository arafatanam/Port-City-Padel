// The look of every email: a light card with the club's navy header and lime accent.
// Tables and inline styles only, because that is what email apps (Gmail, Outlook, Apple Mail) all show the same way.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const SANS = "Manrope,'Segoe UI',Helvetica,Arial,sans-serif";
const HEAD = "'Barlow Condensed','Arial Narrow',Arial,sans-serif";

export function emailHtml(subject: string, text: string, appUrl?: string, code?: string) {
  const title = code ? 'Your login code' : subject;
  const paras = code
    ? ['Enter this code in the app to log in. It works for 10 minutes.', "If you didn't ask for it, you can ignore this email."]
    : text.split(/\n{2,}/);
  const body = paras.map((p) => `<p style="margin:0 0 14px;font:400 15px/1.6 ${SANS};color:#33415a">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const codeBox = code
    ? `<div style="margin:6px 0 20px;padding:18px 0;border-radius:12px;background:#f1f5fa;border:1px solid #dde5f0;text-align:center;font:800 34px/1 ${SANS};letter-spacing:10px;color:#070F1E">${esc(code)}</div>`
    : '';
  const button = appUrl && !code
    ? `<a href="${esc(appUrl)}" style="display:inline-block;margin-top:6px;padding:13px 26px;border-radius:999px;background:#d4f53c;color:#070F1E;font:700 15px/1 ${SANS};text-decoration:none">Open the app</a>`
    : '';
  const logo = appUrl ? `<img src="${esc(appUrl)}/icon-192.png" width="40" height="40" alt="" style="display:block;border-radius:50%">` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#eef2f7">
<div style="display:none;max-height:0;overflow:hidden">${esc(code ? `${code} is your code` : paras[0] ?? '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#070F1E;padding:18px 24px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px">${logo}</td>
<td style="font:italic 800 22px/1 ${HEAD};letter-spacing:.5px;text-transform:uppercase;color:#ffffff">Port City <span style="color:#d4f53c">Padel</span></td>
</tr></table></td></tr>
<tr><td style="height:4px;background:#d4f53c;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:28px 24px 26px">
<h1 style="margin:0 0 14px;font:italic 800 28px/1.1 ${HEAD};text-transform:uppercase;color:#070F1E">${esc(title)}</h1>
${codeBox}${body}${button}
</td></tr>
</table>
<p style="max-width:520px;margin:16px auto 0;font:400 12px/1.6 ${SANS};color:#7a879b;text-align:center">O2 Padel at Oxygen Sports Zone, Chattogram<br>You get this email because you use the Port City Padel app.</p>
</td></tr></table>
</body></html>`;
}
