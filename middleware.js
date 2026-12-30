// 들어올 때 4자리 암호 (12-30) — 00 업무포털 전용.
//   암호는 아래 DEFAULT_PIN. Vercel 환경변수 PORTAL_PIN (숫자 4자리)을 넣으면 그것이 우선합니다.
//   서버가 페이지를 내보내기 전에 막으므로 소스 보기 · curl 로도 내용이 안 나갑니다.
//   /api/* 는 막지 않습니다 — 씨마켓 · 그룹웨어 자동 전송과 다른 사이트의 카드가 씁니다.
// shortcut: 4자리는 만 가지라 자동 대입에 약함, 개인정보를 이것만으로 지켜야 하면 Vercel Firewall 횟수 제한이나 긴 암호로
export const config = { matcher: '/((?!api/).*)' };

const COOKIE = 'fiti_pin';
const DEFAULT_PIN = '8124';

async function ticketOf(pin) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const b = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('fiti-portal'));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

function page(status, msg) {
  return new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Cdefs%3E%3CradialGradient id='g' cx='.7' cy='.32' r='.6'%3E%3Cstop offset='0' stop-color='%235ba3dc'/%3E%3Cstop offset='1' stop-color='%230050a0'/%3E%3C/radialGradient%3E%3CclipPath id='c'%3E%3Ccircle cx='50' cy='50' r='49'/%3E%3C/clipPath%3E%3C/defs%3E%3Cg clip-path='url(%23c)'%3E%3Cpath fill='url(%23g)' d='M0 0h100v100H0z'/%3E%3Cpath fill='none' stroke='%23fff' stroke-width='15' d='M41 0v58q0 17 17 17h42M0 33h78'/%3E%3C/g%3E%3C/svg%3E"><title>전략구매팀 업무포털 · FITI시험연구원</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font-family:Pretendard,system-ui,"Malgun Gothic",sans-serif;color:#14202e;word-break:keep-all;background:linear-gradient(180deg,#dfe8f4,#f6f8fb)}
form{width:100%;max-width:340px;background:#fff;border:1px solid #dde4ed;border-radius:16px;padding:28px 24px;text-align:center}
h1{margin:0 0 6px;font-size:20px}label,p{display:block;margin:0;font-size:14px;line-height:1.6;color:#52627a}
input{width:100%;margin:18px 0 10px;padding:12px;font:700 26px/1.2 inherit;font-size:26px;letter-spacing:.5em;text-indent:.5em;text-align:center;border:1px solid #c7d2e0;border-radius:10px}
button{width:100%;padding:13px;font:inherit;font-size:16px;font-weight:700;color:#fff;background:#0d4d8f;border:0;border-radius:10px;cursor:pointer}
input:focus-visible,button:focus-visible{outline:3px solid #7db2ea;outline-offset:2px}
.err{min-height:22px;margin-bottom:8px;color:#b42318;font-weight:600}
</style></head><body><form method="post"><h1>전략구매팀 로그인</h1><label for="pin">비밀번호 4자리를 넣어 주세요</label>
<input id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="current-password" required autofocus>
<p class="err" role="alert">${msg}</p><button>들어가기</button></form></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export default async function middleware(request) {
  const pin = process.env.PORTAL_PIN || DEFAULT_PIN;
  const ticket = await ticketOf(pin);

  if (request.method === 'POST') {
    const got = String((await request.formData().catch(() => null))?.get('pin') || '');
    if ((await ticketOf(got || ' ')) !== ticket) {
      await new Promise((r) => setTimeout(r, 1000));
      return page(401, '비밀번호가 맞지 않습니다.');
    }
    return new Response(null, { status: 303, headers: {
      Location: request.url, 'Cache-Control': 'no-store',
      'Set-Cookie': `${COOKIE}=${ticket}; Path=/; Max-Age=43200; HttpOnly; Secure; SameSite=Lax`   // 12시간
    } });
  }

  const cookies = (request.headers.get('cookie') || '').split(/;\s*/);
  if (cookies.includes(`${COOKIE}=${ticket}`)) return;   // 통과
  return page(401, '');
}
