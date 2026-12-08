// Copyright (c) 2026 HeiuNG. All Rights Reserved.
'use strict';

const site = 'https://mathcenter.example.com';
const supportEmail = 'lienhe@example.com';
const palette = {
  navy: '#073f94',
  primary: '#0b5cc9',
  ink: '#0f2342',
  body: '#1e3350',
  muted: '#475d76',
  subtle: '#5a7089',
  link: '#0b5cc9',
  canvas: '#eef3f9',
  paper: '#ffffff',
  surface: '#f8fafd',
  footerBg: '#f5f8fc',
  rule: '#dde7f3',
  accent: '#ffbe00'
};

const badgeBorders = {
  '#eaf1fc': '#c7dbf7',
  '#e9f1ff': '#c7dbf7',
  '#dcfce7': '#bbf7d0',
  '#eaf8ee': '#bbf7d0',
  '#e0f2fe': '#bae6fd',
  '#fef3c7': '#fde68a',
  '#fff3d9': '#fde68a',
  '#fee2e2': '#fecaca',
  '#fcebed': '#fecaca',
  '#ede9fe': '#ddd6fe'
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function isLongInfoItem(item) {
  if (!item || item.full) return true;
  const labelLen = String(item.label || '').trim().length;
  const valueStr = String(item.value || '').trim();
  return valueStr.length > 26 || labelLen > 24 || valueStr.includes('@');
}

function fitsThreeColumns(items) {
  return items.every(item => {
    const labelLen = String(item.label || '').trim().length;
    const valueLen = String(item.value || '').trim().length;
    return valueLen <= 19 && labelLen <= 18;
  });
}

function buildInfoGridRows(infoRows = []) {
  const clean = (Array.isArray(infoRows) ? infoRows : []).filter(
    item => item && String(item.label || '').trim() && String(item.value ?? '').trim() !== ''
  );
  const rows = [];
  let shortRun = [];

  const flushShortRun = () => {
    let i = 0;
    while (i < shortRun.length) {
      const rem = shortRun.length - i;
      if (rem === 3 && fitsThreeColumns(shortRun.slice(i, i + 3))) {
        rows.push(shortRun.slice(i, i + 3));
        i += 3;
      } else if (rem >= 2) {
        rows.push(shortRun.slice(i, i + 2));
        i += 2;
      } else {
        rows.push([shortRun[i]]);
        i += 1;
      }
    }
    shortRun = [];
  };

  for (const item of clean) {
    if (isLongInfoItem(item)) {
      flushShortRun();
      rows.push([item]);
    } else {
      shortRun.push(item);
    }
  }
  flushShortRun();
  return rows;
}

function renderHtmlLayout({
  preheader, badgeText, badgeBg = '#eaf1fc', badgeColor = palette.primary, title,
  greetingHtml, leadHtml, summary, infoTitle, infoRows = [], calloutHtml,
  bulletsTitle, bullets = [], ctaLabel, ctaUrl, footerNote
}) {
  const fontStack = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
  const monoStack = "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,'Courier New',monospace";
  const wrap = 'overflow-wrap:anywhere;word-break:break-word;';
  const paragraph = `margin:0 0 11px;font-size:15px;line-height:1.58;color:${palette.body};`;
  const sectionHeading = `margin:0 0 8px;font-size:13px;font-weight:700;line-height:1.35;color:${palette.navy};`;
  const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
  const pillBorder = badgeBorders[String(badgeBg).toLowerCase()] || palette.rule;

  const badge = badgeText
    ? `<div style="margin:0 0 10px;"><span style="display:inline-block;padding:3px 11px;background:${badgeBg};color:${badgeColor};border:1px solid ${pillBorder};border-radius:999px;font-size:12px;font-weight:700;line-height:1.4;">${escapeHtml(badgeText)}</span></div>`
    : '';

  const gridRows = buildInfoGridRows(infoRows);
  const detailsGrid = gridRows.map((rowItems, rowIndex) => {
    const colWidths = rowItems.length === 3
      ? ['33%', '33%', '34%']
      : rowItems.length === 2
        ? ['50%', '50%']
        : ['100%'];
    const topBorder = rowIndex ? 'border-top:1px solid #e4edf7;' : '';
    const cells = rowItems.map((item, colIndex) => {
      const sepClass = colIndex ? ' em-kv-cell-sep' : '';
      const leftBorder = colIndex ? 'border-left:1px solid #e4edf7;' : '';
      return `<td class="em-kv-cell${sepClass}" width="${colWidths[colIndex]}" valign="top" style="${topBorder}${leftBorder}padding:8px 14px;"><div class="em-kv-k" style="margin:0 0 2px;font-size:11px;font-weight:600;line-height:1.3;color:${palette.muted};">${escapeHtml(item.label)}</div><div class="em-kv-v" style="font-size:13.5px;font-weight:700;line-height:1.38;color:${palette.ink};${wrap}">${escapeHtml(item.value)}</div></td>`;
    }).join('');
    return `<table class="em-kv-grid-row" ${table} style="table-layout:fixed;border-collapse:collapse;"><tr>${cells}</tr></table>`;
  }).join('');

  const summaryPanel = summary ? (summary.code
    ? `<table ${table} style="margin:16px 0;"><tr><td align="center" bgcolor="#f4f8fe" style="background:#f4f8fe;border:1px solid #c7dbf7;border-radius:10px;padding:18px 16px;">
      <div style="font-size:13px;font-weight:600;line-height:1.4;color:${palette.muted};">${escapeHtml(summary.label)}</div>
      <div class="em-otp" style="margin:8px 0 6px;font-size:32px;font-weight:700;line-height:1.2;color:${palette.primary};font-family:${monoStack};letter-spacing:0.2em;">${escapeHtml(summary.value)}</div>
      ${summary.detail ? `<div style="font-size:13px;line-height:1.45;color:${palette.muted};">${escapeHtml(summary.detail)}</div>` : ''}
    </td></tr></table>`
    : `<table ${table} style="margin:14px 0;"><tr><td bgcolor="${badgeBg}" style="background:${badgeBg};border:1px solid ${pillBorder};border-left:4px solid ${badgeColor};border-radius:8px;padding:13px 16px;color:${badgeColor};">
      <div style="font-size:12px;font-weight:600;line-height:1.35;">${escapeHtml(summary.label)}</div>
      <div class="em-summary-val" style="margin-top:3px;font-size:20px;font-weight:700;line-height:1.28;">${escapeHtml(summary.value)}</div>
      ${summary.detail ? `<div style="margin-top:3px;font-size:13px;line-height:1.42;">${escapeHtml(summary.detail)}</div>` : ''}
    </td></tr></table>`
  ) : '';

  const detailsPanel = detailsGrid ? `<table class="em-kv-card" ${table} bgcolor="${palette.surface}" style="margin:14px 0;background:${palette.surface};border:1px solid #d8e4f2;border-radius:10px;overflow:hidden;">${
    infoTitle
      ? `<tr><td bgcolor="#eef4fc" style="padding:7px 14px;background:#eef4fc;border-bottom:1px solid #d8e4f2;border-radius:9px 9px 0 0;font-size:11px;font-weight:700;line-height:1.3;letter-spacing:0.04em;text-transform:uppercase;color:${palette.navy};">${escapeHtml(infoTitle)}</td></tr>`
      : ''
  }<tr><td style="padding:0;">${detailsGrid}</td></tr></table>` : '';

  const guide = bullets.length ? `<table ${table} bgcolor="${palette.surface}" style="margin:14px 0;background:${palette.surface};border:1px solid ${palette.rule};border-radius:10px;"><tr><td style="padding:12px 16px;">
    ${bulletsTitle ? `<h2 style="${sectionHeading}">${escapeHtml(bulletsTitle)}</h2>` : ''}
    <table ${table}>${bullets.map((item, idx) => `<tr>
      <td width="14" valign="top" style="padding:${idx ? '5px' : '1px'} 6px 0 0;font-size:13.5px;line-height:1.45;color:${palette.primary};font-weight:700;">&#8226;</td>
      <td valign="top" style="padding:${idx ? '3px' : '0'} 0;font-size:13.5px;line-height:1.5;color:${palette.body};${wrap}">${escapeHtml(item)}</td>
    </tr>`).join('')}</table>
  </td></tr></table>` : '';

  const action = ctaLabel && ctaUrl ? `<table ${table} style="margin:18px 0 4px;"><tr><td align="left">
    <table class="em-btn-wrap" role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td class="em-btn-cell" align="center" bgcolor="${palette.primary}" style="background:${palette.primary};border-radius:8px;">
        <a class="em-btn" href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 24px;font-size:14.5px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(ctaLabel)}</a>
      </td>
    </tr></table>
    <div style="margin-top:8px;font-size:12px;line-height:1.45;color:${palette.muted};${wrap}">Nếu nút không mở được, truy cập trực tiếp: <a href="${escapeHtml(ctaUrl)}" style="color:${palette.link};text-decoration:underline;${wrap}">${escapeHtml(ctaUrl)}</a></div>
  </td></tr></table>` : '';

  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="only light">
<meta name="supported-color-schemes" content="light">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<title>${escapeHtml(title)}</title><style>
:root,html,body{color-scheme:light;color-scheme:only light;supported-color-schemes:light}
body,table,td,p,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0pt;mso-table-rspace:0pt;border-collapse:collapse}
img{-ms-interpolation-mode:bicubic;border:0;outline:none;text-decoration:none}
@media only screen and (max-width:640px){
  .em-outer{padding:16px 12px!important}
  .em-hdr{padding:15px 22px!important}
  .em-body{padding:22px 22px 20px!important}
  .em-ftr{padding:14px 22px!important}
}
@media only screen and (max-width:480px){
  .em-outer{padding:10px 8px!important}
  .em-card{border-radius:10px!important}
  .em-hdr{padding:14px 16px!important;border-radius:9px 9px 0 0!important}
  .em-hdr-link{display:none!important}
  .em-body{padding:18px 16px 16px!important}
  .em-ftr{padding:14px 16px!important;border-radius:0 0 9px 9px!important}
  .em-h1{font-size:20px!important;line-height:1.3!important}
  .em-lead{font-size:14.5px!important}
  .em-otp{font-size:26px!important;letter-spacing:0.14em!important}
  .em-summary-val{font-size:19px!important}
  .em-kv-grid-row,.em-kv-grid-row tbody,.em-kv-grid-row tr{display:block!important;width:100%!important}
  .em-kv-cell{display:block!important;width:100%!important;box-sizing:border-box!important;border-left:0!important;padding:7px 12px!important}
  .em-kv-cell-sep{border-top:1px solid #e4edf7!important}
  .em-btn-wrap,.em-btn-wrap tbody,.em-btn-wrap tr,.em-btn-cell{display:block!important;width:100%!important}
  .em-btn{display:block!important;width:100%!important;box-sizing:border-box!important;padding:13px 16px!important;text-align:center!important}
}
</style></head>
<body style="margin:0;padding:0;background:${palette.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;">${escapeHtml(preheader || title)}</div>
<table ${table} bgcolor="${palette.canvas}" style="background:${palette.canvas};font-family:${fontStack};color:${palette.ink};">
<tr><td class="em-outer" align="center" style="padding:24px 16px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table class="em-card" ${table} bgcolor="${palette.paper}" style="max-width:600px;width:100%;background:${palette.paper};border:1px solid #d5e1ef;border-radius:12px;overflow:hidden;box-shadow:0 4px 18px rgba(11,92,201,0.08);">
<tr><td bgcolor="${palette.navy}" class="em-hdr" style="background:linear-gradient(135deg,#0b5cc9 0%,#073f94 100%);padding:16px 28px;border-top:4px solid ${palette.accent};border-radius:11px 11px 0 0;">
  <table ${table}><tr>
    <td valign="middle">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td valign="middle" style="padding-right:12px;"><img src="${site}/logo.png?v=20261207_brand_v3" alt="Logo Trung tâm bồi dưỡng năng khiếu" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:8px;"></td>
        <td valign="middle">
          <div style="color:#ffffff;font-weight:700;font-size:17px;line-height:1.25;">Trung tâm bồi dưỡng năng khiếu</div>
          <div style="color:#c7dbf7;font-size:12px;line-height:1.35;margin-top:2px;">Hiểu bản chất &ndash; Vững tư duy</div>
        </td>
      </tr></table>
    </td>
    <td class="em-hdr-link" align="right" valign="middle" style="padding-left:12px;">
      <a href="${site}/overview" style="display:inline-block;padding:6px 12px;border:1px solid rgba(255,255,255,0.28);border-radius:6px;color:#ffffff;font-size:12px;font-weight:600;line-height:1.2;text-decoration:none;white-space:nowrap;">Cổng học tập</a>
    </td>
  </tr></table>
</td></tr>
<tr><td class="em-body" style="padding:24px 28px 22px;">
  ${badge}
  <h1 class="em-h1" style="margin:0 0 12px;color:${palette.navy};font-size:22px;line-height:1.28;font-weight:700;${wrap}">${escapeHtml(title)}</h1>
  ${greetingHtml ? `<p class="em-lead" style="${paragraph}">${greetingHtml}</p>` : ''}
  ${leadHtml ? `<p class="em-lead" style="${paragraph}">${leadHtml}</p>` : ''}
  ${summaryPanel}
  ${detailsPanel}
  ${calloutHtml || ''}
  ${guide}
  ${action}
  ${footerNote ? `<p style="margin:16px 0 0;padding-top:12px;border-top:1px solid ${palette.rule};font-size:13.5px;line-height:1.55;color:${palette.muted};">${footerNote}</p>` : ''}
</td></tr>
<tr><td class="em-ftr" bgcolor="${palette.footerBg}" style="padding:15px 28px;border-top:1px solid ${palette.rule};border-radius:0 0 11px 11px;color:${palette.muted};font-size:13px;line-height:1.55;${wrap}">
  <div style="font-weight:700;color:${palette.navy};">Ban Quản trị Trung tâm bồi dưỡng năng khiếu</div>
  <div style="margin-top:2px;font-size:12px;color:${palette.subtle};">Không gian học tập &amp; luyện thi môn Toán THCS &ndash; THPT</div>
  <div style="margin-top:6px;">
    <a href="${site}/overview" style="color:${palette.link};font-weight:600;text-decoration:none;">Cổng học tập</a>
    &nbsp;&middot;&nbsp;
    <a href="mailto:${supportEmail}" style="color:${palette.link};font-weight:600;text-decoration:none;">Liên hệ hỗ trợ</a>
  </div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

module.exports = { escapeHtml, buildInfoGridRows, renderHtmlLayout };
