import type { Mail } from "./mailer";

/**
 * Modèles d'e-mails (HTML sobre, compatible avec les messageries, + version texte).
 */

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function layout({ preheader, title, intro, cta, link, outro }: { preheader: string; title: string; intro: string; cta: string; link: string; outro: string }) {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#0f172a">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:40px 16px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px">
<tr><td style="padding:32px 32px 8px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;padding-right:8px;line-height:0">
<span style="display:inline-block;width:9px;height:9px;background:#e0bf8a;border-radius:50%;margin-right:2px"></span><span style="display:inline-block;width:9px;height:9px;background:#f6d522;border-radius:50%;margin-right:2px"></span><span style="display:inline-block;width:9px;height:9px;background:#bf1818;border-radius:50%;margin-right:2px"></span><span style="display:inline-block;width:9px;height:9px;background:#ef8b94;border-radius:50%"></span>
</td>
<td style="font-family:Syne,Manrope,Helvetica,Arial,sans-serif;font-size:17px;font-weight:700;color:#1c1316">planète bordeaux <span style="font-size:11px;font-weight:600;letter-spacing:2px;color:#a81515">× TRIAINA</span></td>
</tr></table>
</td></tr>
<tr><td style="padding:16px 32px 0">
<h1 style="margin:0 0 12px;font-family:Syne,Manrope,Helvetica,Arial,sans-serif;font-weight:700;font-size:26px;line-height:1.2;letter-spacing:-0.5px">${escape(title)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#334155">${intro}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:8px;background:#bf1818">
<a href="${escape(link)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${escape(cta)}</a>
</td></tr></table>
<p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#475569">${outro}</p>
</td></tr>
<tr><td style="padding:24px 32px 28px">
<p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;word-break:break-all">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>${escape(link)}</p>
</td></tr>
</table>
<p style="margin:20px 0 0;font-size:12px;color:#64748b">CMS de <a href="https://www.planete-bordeaux.fr" style="color:#64748b">planete-bordeaux.fr</a> · réalisé par <a href="https://www.triaina.fr" style="color:#64748b">Triaina</a></p>
</td></tr></table>
</body></html>`;
}

export function signInEmail(to: string, link: string): Mail {
  return {
    to,
    link,
    subject: "Votre lien de connexion au CMS Planète Bordeaux",
    html: layout({
      preheader: "Cliquez pour vous connecter. Le lien est valable 15 minutes.",
      title: "Connexion à votre espace",
      intro: "Cliquez sur le bouton ci-dessous pour vous connecter. Aucun mot de passe n'est nécessaire.",
      cta: "Me connecter",
      link,
      outro: "Ce lien est valable 15 minutes et ne fonctionne qu'une fois. Si vous n'avez rien demandé, ignorez simplement ce message.",
    }),
    text: `Connexion au CMS Planète Bordeaux\n\nOuvrez ce lien pour vous connecter (valable 15 minutes, une seule fois) :\n${link}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
  };
}

export function invitationEmail(to: string, link: string, { inviter, siteName }: { inviter: string; siteName: string }): Mail {
  return {
    to,
    link,
    subject: `${inviter} vous invite à modifier le site ${siteName}`,
    html: layout({
      preheader: `Accédez au contenu de ${siteName} en un clic.`,
      title: `Bienvenue sur ${siteName}`,
      intro: `<strong>${escape(inviter)}</strong> vous a donné accès au site <strong>${escape(siteName)}</strong>. Vous pourrez modifier textes, photos et informations pratiques, sans aucune compétence technique.`,
      cta: "Accéder au site",
      link,
      outro: "Ce lien est valable 15 minutes. Ensuite, connectez-vous simplement avec votre adresse e-mail : un nouveau lien vous sera envoyé.",
    }),
    text: `${inviter} vous invite à modifier le site ${siteName}.\n\nOuvrez ce lien pour accéder à votre espace (valable 15 minutes) :\n${link}`,
  };
}
