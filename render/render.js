#!/usr/bin/env node
// Tạo ảnh bài đăng theo mẫu thương hiệu Tường Minh JSC.
// Cách dùng:  node render/render.js <job.json> <out.png>
// job.json:  xem docs/MAU-ANH.md
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const C = {
  navy: '#0A1F52', navyD: '#06143A', royal: '#1F4290', mid: '#2F5FA8', sky: '#5C93D8', light: '#A9C4EC',
  mist: '#DCE7F8', ice: '#F0F5FC', red: '#E5262D', redD: '#B71C22', pink: '#FBD0D2', rose: '#FDECEC',
  white: '#FFFFFF', cloud: '#F5F7FB', grey: '#5B6B93', tick: '#1BA86B',
};
const TEMPLATES = ['don-hang', 'cau-hoi', 'bia', 'danh-sach', 'anh-that'];
// Từ cấm TRÊN ẢNH (brand guide + kế hoạch marketing T12)
const BANNED = ['lương', 'thu nhập', 'miễn phí', 'cam kết', '100%', 'bao đậu', 'chắc chắn đi', 'bay nhanh', 'phí rẻ nhất', 'đảm bảo đỗ', '24/7', 'trọn đời', 'việc nhẹ lương cao'];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// *chữ* -> chữ nghiêng serif màu đỏ (nhấn)
const rich = (s) => esc(s).replace(/\*([^*]+)\*/g, '<span class="em">$1</span>').replace(/\n/g, '<br>');
const dataUri = (p) => {
  if (!p || !fs.existsSync(p)) return null;
  const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${fs.readFileSync(p).toString('base64')}`;
};

const fontDir = path.join(__dirname, 'node_modules/@fontsource/lora/files');
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215';
const VIET = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
const fontCss = [['latin', LATIN], ['vietnamese', VIET]]
  .map(([s, r]) => `@font-face{font-family:Lora;font-style:italic;font-weight:700;src:url(file://${fontDir}/lora-${s}-700-italic.woff2) format('woff2');unicode-range:${r}}`)
  .join('');

const css = (S) => `${fontCss}
*{margin:0;padding:0;box-sizing:border-box}
:root{--s:1}
body{width:${S}px;height:${S}px;font-family:Inter,sans-serif;overflow:hidden;color:${C.navy}}
.card{width:1080px;height:1080px;position:relative;overflow:hidden;transform-origin:0 0;transform:scale(${S / 1080})}
.logo{position:absolute;top:60px;left:72px;display:flex;align-items:center;gap:16px;font-weight:800;font-size:26px;letter-spacing:1px;z-index:2}
.logo img{height:62px;max-width:300px;object-fit:contain}
.mark{width:56px;height:56px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:24px}
.main{position:absolute;top:156px;left:72px;right:72px;bottom:226px;display:flex;flex-direction:column;z-index:1}
.bottom{position:absolute;left:72px;right:72px;bottom:56px;z-index:2}
.foot{display:flex;justify-content:space-between;align-items:center;font-size:26px;font-weight:600;margin-top:34px}
.btn{display:inline-flex;align-items:center;background:${C.red};color:#fff;font-weight:800;font-size:30px;letter-spacing:2px;padding:20px 44px;border-radius:999px;box-shadow:0 10px 24px rgba(229,38,45,.3)}
.tag{align-self:flex-start;font-weight:700;font-size:22px;letter-spacing:3px;padding:10px 22px;border-radius:999px;margin-bottom:20px;text-transform:uppercase}
.em{font-family:Lora,serif;font-style:italic;color:${C.red};font-weight:700}
.shadow{box-shadow:0 12px 32px rgba(10,31,82,.12)}
h1{font-weight:800;line-height:1.12;text-wrap:balance}
p,li,div{text-wrap:pretty}
.deco{position:absolute;border-radius:50%;z-index:0}
`;

function logo(job, dark) {
  const def = path.join(__dirname, '..', 'assets', dark ? 'logo-trang.png' : 'logo-do.png');
  const img = dataUri((dark ? job.logo_dark : job.logo_light) || def);
  if (img) return `<div class="logo"><img src="${img}"></div>`;
  return `<div class="logo" style="color:${dark ? '#fff' : C.navy}"><div class="mark" style="background:${dark ? 'transparent' : C.red};border:${dark ? '3px solid #fff' : 'none'};color:#fff">TM</div>${esc(job.brand || 'TƯỜNG MINH JSC').toUpperCase()}</div>`;
}
function bottom(job, dark, right) {
  const cta = job.cta === '' ? '' : `<span class="btn">${esc(job.cta || 'INBOX NGAY')}</span>`;
  return `<div class="bottom">${cta}<div class="foot" style="color:${dark ? C.light : C.grey}">
    <div>Hotline/Zalo: <b style="color:${dark ? '#fff' : C.navy}">${esc(job.hotline || '0988 523 586')}</b></div>
    <div>${esc(right ?? 'Chi phí rõ ràng. Quy trình minh bạch.')}</div></div></div>`;
}
function photoFrame(job, w, h, rot) {
  const img = dataUri(job.photo);
  const inner = img
    ? `<img src="${img}" style="width:100%;height:100%;object-fit:cover;border-radius:6px;display:block">`
    : `<div style="width:100%;height:100%;border-radius:6px;background:linear-gradient(160deg,${C.light},${C.mid} 55%,${C.royal})"></div>`;
  return `<div style="position:relative;width:${w}px;height:${h}px;transform:rotate(${rot}deg);background:#fff;padding:14px;border-radius:12px" class="shadow">${inner}
    <div style="position:absolute;top:-16px;left:50%;margin-left:-16px;width:32px;height:32px;border-radius:50%;background:${C.red};box-shadow:0 4px 8px rgba(0,0,0,.25)"></div></div>`;
}
const fs_ = (px) => `font-size:calc(${px}px * var(--s))`;

const T = {
  'don-hang': (j) => `<div class="card" style="background:linear-gradient(135deg,${C.mist} 70%,${C.pink})">
    ${logo(j, false)}
    <div class="main">
      <div class="tag" style="background:${C.red};color:#fff">${esc(j.tag || 'Đơn hàng mới')}</div>
      <h1 style="${fs_(60)};max-width:600px">${rich(j.title)}</h1>
      ${j.subtitle ? `<p style="${fs_(26)};color:${C.grey};font-weight:500;margin-top:10px;max-width:600px">${rich(j.subtitle)}</p>` : ''}
      <div style="margin-top:28px;width:560px;background:#fff;border-radius:28px;padding:34px 36px 26px" class="shadow">
        ${(j.items || []).map((t) => `<div style="display:flex;gap:18px;align-items:center;margin-bottom:18px;${fs_(28)};font-weight:600">
          <div style="flex:none;width:38px;height:38px;border-radius:50%;background:${C.tick};color:#fff;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:800">✓</div>${rich(t)}</div>`).join('')}
        ${j.note ? `<div style="${fs_(22)};color:${C.grey};font-weight:600;margin-top:4px">${rich(j.note).replace(/:\s*(.+)$/, ': <b style="color:' + C.red + '">$1</b>')}</div>` : ''}
      </div>
    </div>
    <div style="position:absolute;top:330px;right:80px;z-index:1">${photoFrame(j, 320, 380, 4)}</div>
    ${bottom(j, false)}</div>`,

  'cau-hoi': (j) => {
    const items = (j.items || []).slice(0, 4);
    return `<div class="card" style="background:${C.ice}">
    <div class="deco" style="right:-120px;top:-120px;width:420px;height:420px;background:${C.rose}"></div>
    ${logo(j, false)}
    <div class="main">
      ${j.tag ? `<div class="tag" style="background:${C.red};color:#fff">${esc(j.tag)}</div>` : ''}
      <h1 style="${fs_(56)}">${rich(j.title)}</h1>
      ${j.subtitle ? `<p style="${fs_(26)};color:${C.grey};margin-top:12px;font-weight:500">${rich(j.subtitle)}</p>` : ''}
      <div style="margin-top:32px;display:grid;grid-template-columns:${items.length === 3 ? '1fr 1fr 1fr' : '1fr 1fr'};gap:22px;flex:1;min-height:0">
        ${items.map((t, i) => `<div style="background:#fff;border-radius:24px;padding:28px;display:flex;flex-direction:column;gap:16px" class="shadow">
          <div style="flex:none;align-self:flex-start;width:52px;height:52px;border-radius:14px;background:${C.red};color:#fff;font-weight:800;font-size:28px;display:flex;align-items:center;justify-content:center">${i + 1}</div>
          <div style="${fs_(29)};font-weight:700;line-height:1.25">${rich(t)}</div></div>`).join('')}
      </div>
    </div>
    ${bottom(j, false)}</div>`;
  },

  'bia': (j) => {
    const steps = (j.items || []).slice(0, 4);
    return `<div class="card" style="background:linear-gradient(160deg,${C.navy},${C.navyD})">
    <div class="deco" style="right:-260px;top:-300px;width:640px;height:640px;border:2px solid ${C.royal}"></div>
    <div class="deco" style="right:-180px;top:-220px;width:480px;height:480px;border:2px solid ${C.royal}"></div>
    ${logo(j, true)}
    <div class="main" style="color:#fff;justify-content:center">
      ${j.tag ? `<div class="tag" style="background:${C.red};color:#fff">${esc(j.tag)}</div>` : ''}
      <h1 style="${fs_(78)};line-height:1.08">${rich(j.title)}</h1>
      ${j.subtitle ? `<p style="${fs_(30)};color:${C.light};margin-top:22px;font-weight:500">${rich(j.subtitle)}</p>` : ''}
      ${steps.length ? `<div style="display:flex;gap:18px;margin-top:56px">${steps.map((t, i) => `
        <div style="flex:1;background:${C.royal};border-radius:22px;padding:24px 22px">
          <div style="width:46px;height:46px;border-radius:50%;background:${C.red};font-weight:800;font-size:24px;display:flex;align-items:center;justify-content:center;margin-bottom:16px">${i + 1}</div>
          <div style="${fs_(28)};font-weight:700">${rich(t)}</div></div>`).join('')}</div>` : ''}
    </div>
    ${bottom(j, true, j.footer_right ?? 'Xuất khẩu lao động Đài Loan')}</div>`;
  },

  'danh-sach': (j) => `<div class="card" style="background:#fff">
    <div class="deco" style="left:-160px;bottom:-200px;width:520px;height:520px;background:${C.mist}"></div>
    ${logo(j, false)}
    <div class="main">
      ${j.tag ? `<div class="tag" style="background:${C.mist};color:${C.royal}">${esc(j.tag)}</div>` : ''}
      <h1 style="${fs_(56)}">${rich(j.title)}</h1>
      ${j.subtitle ? `<p style="${fs_(26)};color:${C.grey};margin-top:12px;font-weight:500">${rich(j.subtitle)}</p>` : ''}
      <div style="margin-top:30px;display:flex;flex-direction:column;gap:16px">
        ${(j.items || []).slice(0, 5).map((t, i) => `<div style="display:flex;gap:22px;align-items:center;background:${C.cloud};border-radius:20px;padding:18px 26px;border-left:6px solid ${C.red}">
          <div style="flex:none;width:44px;height:44px;border-radius:50%;background:${C.navy};color:#fff;font-weight:800;font-size:22px;display:flex;align-items:center;justify-content:center">${i + 1}</div>
          <div style="${fs_(28)};font-weight:600;line-height:1.3">${rich(t)}</div></div>`).join('')}
      </div>
    </div>
    ${bottom(j, false)}</div>`,

  'anh-that': (j) => {
    const img = dataUri(j.photo);
    return `<div class="card" style="background:${C.navy}">
    ${img ? `<img src="${img}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">` : ''}
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(6,20,58,.55) 0%,rgba(6,20,58,0) 28%,rgba(6,20,58,.15) 45%,rgba(6,20,58,.92) 78%,${C.navyD} 100%)"></div>
    ${logo(j, true)}
    <div class="main" style="color:#fff;justify-content:flex-end">
      ${j.tag ? `<div class="tag" style="background:${C.red};color:#fff">${esc(j.tag)}</div>` : ''}
      <h1 style="${fs_(64)}">${rich(j.title)}</h1>
      ${j.subtitle ? `<p style="${fs_(28)};color:${C.mist};margin-top:14px;font-weight:500">${rich(j.subtitle)}</p>` : ''}
    </div>
    ${bottom(j, true, j.footer_right ?? 'Chi phí rõ ràng. Quy trình minh bạch.')}</div>`;
  },
};

function lint(job) {
  const text = [job.tag, job.title, job.subtitle, job.note, job.cta, job.footer_right, ...(job.items || [])].join(' \n ').toLowerCase();
  const warns = [];
  for (const w of BANNED) if (text.includes(w)) warns.push(`Có từ cấm: "${w}"`);
  if (/\d-\d|\S-\s|\s-\S/.test(text.replace(/[a-zà-ỹ]-[a-zà-ỹ]/gi, ''))) warns.push('Dấu gạch ngang cần khoảng trắng hai bên: "18 - 30"');
  if (/#\w/.test(text)) warns.push('Không dùng hashtag trong ảnh');
  return warns;
}

async function render(job, out) {
  if (!TEMPLATES.includes(job.template)) throw new Error(`Mẫu không hợp lệ: ${job.template}. Có: ${TEMPLATES.join(', ')}`);
  const S = job.size || 1080;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: S, height: S } });
    await page.setContent(`<style>${css(S)}</style>${T[job.template](job)}`);
    await page.evaluate(() => document.fonts.ready);
    // Tự thu nhỏ chữ nếu nội dung dài quá khung
    const scale = await page.evaluate(() => {
      const m = document.querySelector('.main');
      let s = 1;
      while (s > 0.62 && m.scrollHeight > m.clientHeight + 1) {
        s -= 0.04;
        document.documentElement.style.setProperty('--s', s.toFixed(2));
      }
      return { s, overflow: m.scrollHeight > m.clientHeight + 1 };
    });
    await page.screenshot({ path: out });
    return { scale: +scale.s.toFixed(2), overflow: scale.overflow };
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  const [jobPath, out] = process.argv.slice(2);
  if (!jobPath || !out) { console.error('Dùng: node render/render.js job.json out.png'); process.exit(2); }
  const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const warns = lint(job);
  render(job, out).then((r) => {
    if (r.overflow) warns.push('Nội dung quá dài, vẫn tràn khung sau khi thu nhỏ chữ – hãy rút gọn');
    console.log(JSON.stringify({ ok: !r.overflow, out, font_scale: r.scale, warnings: warns }, null, 2));
    process.exit(r.overflow ? 1 : 0);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { render, lint, TEMPLATES };
