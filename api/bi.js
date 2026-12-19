import { put, get } from '@vercel/blob';

// BI 팀별 실적(매출) 보관 — 01 「팀별 매출 대비 구매」 패널용 (11-17)
//   BI(bi.fiti.re.kr)는 사내망이라 Vercel 이 직접 못 읽습니다.
//   사내 PC 의 작업 스케줄러(38.구매시스템_개발/15.BI실적/bi_push.js, cscript)가 매일 표를 받아 여기로 올리고,
//   화면 「BI 붙여넣기」도 같은 곳에 올립니다.
//   저장 형식: { asOf:'YYYY-MM-DD', text:'BI 표를 탭으로 이은 글', savedAt, savedBy }
//   해석은 화면이 합니다(붙여넣기와 같은 해석기 하나).
//   /api/state 와 파일을 나눈 이유 — state 는 POST 때 파일 전체를 덮어써 BI 만 보내면 구매 자료가 지워집니다.

const FILE_NAME = 'procurement-bi.json';

const BLOB_OPT = (() => {
  const pick = (suffix) => {
    if (process.env['BLOB' + suffix]) return process.env['BLOB' + suffix];
    const key = Object.keys(process.env).find((n) => n.endsWith(suffix) && process.env[n]);
    return key ? process.env[key] : undefined;
  };
  const token = pick('_READ_WRITE_TOKEN');
  const storeId = pick('_STORE_ID');
  const o = {};
  if (token) o.token = token;
  else if (storeId) o.storeId = storeId;
  return o;
})();

async function readSaved() {
  try {
    const blob = await get(FILE_NAME, { access: 'private', ...BLOB_OPT });
    if (!blob || !blob.stream) return null;
    const text = await new Response(blob.stream).text();
    return text ? JSON.parse(text) : null;
  } catch (e) {
    const status = e?.status || e?.statusCode || e?.cause?.status;
    if (status === 404 || /404|not found/i.test(String(e?.message || ''))) return null;
    throw e;
  }
}

function nowKst() {
  const k = new Date(Date.now() + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

// 목표대비 요약표(BI dailyMainDashBoard_Budget*) 탭 글 → [[구분, 월목표, 월결과, 월%, 누계목표, 누계결과, 누계%, 연간목표, 연간결과, 연간%] …] (12-01)
function parseSum(text) {
  const rows = [];
  String(text || '').split(/\r?\n/).forEach((line) => {
    const c = line.split('\t').map((x) => x.trim());
    if (c.length < 10 || !/^(국내|해외|연구|소계|총계)$/.test(c[0])) return;
    rows.push([c[0], ...c.slice(1, 10).map((s) => Number(String(s).replace(/[^\d.\-]/g, '')) || 0)]);
  });
  return rows;
}

// 업무포털(00)이 이 요약을 읽어 시세 줄에 보여 줍니다 — 그 주소에만 GET 을 엽니다 (12-01)
const ALLOW = ['https://fiti-procurement-portal.vercel.app'];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const origin = String(req.headers?.origin || '');
  if (ALLOW.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const s = await readSaved();
      return res.status(200).json({ success: true, ...(s || {}) });
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      const asOf = String(b.asOf || '');
      const text = String(b.text || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return res.status(400).json({ success: false, message: 'asOf 형식 오류' });
      // 엉뚱한 글로 덮이지 않게 — BI 표 머리글이 있고 팀 줄이 충분해야 받습니다.
      const teamLines = text.split('\n').filter((l) => l.split('\t').length >= 10).length;
      if (!/목표|증감율/.test(text) || teamLines < 5 || text.length > 200000 || String(b.sumBiz || '').length + String(b.sumAll || '').length > 20000) {
        return res.status(400).json({ success: false, message: 'BI 표로 보이지 않습니다.' });
      }
      const saved = { asOf, text, savedAt: nowKst(), savedBy: String(b.savedBy || '').slice(0, 40) || '(미상)' };
      // 목표대비 요약(있으면) — sumBiz = 사업실적(연구과제 제외), sumAll = 연구과제 포함
      const biz = parseSum(b.sumBiz), all = parseSum(b.sumAll);
      if (biz.length || all.length) saved.summary = { asOf, biz, all };
      else { const prev = await readSaved().catch(() => null); if (prev && prev.summary) saved.summary = prev.summary; }   // 붙여넣기로 올릴 때 요약을 지우지 않게
      await put(FILE_NAME, JSON.stringify(saved), {
        access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, ...BLOB_OPT
      });
      return res.status(200).json({ success: true, asOf, savedAt: saved.savedAt, lines: teamLines });
    }
    return res.status(405).json({ success: false });
  } catch (e) {
    console.error('[bi]', e);
    return res.status(500).json({ success: false, message: String(e?.message || e).slice(0, 200) });
  }
}
