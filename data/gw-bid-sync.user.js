// ==UserScript==
// @name         FITI 그룹웨어 입찰정보 → 포털 자동 전송
// @namespace    fiti-procurement
// @version      1.1
// @description  입찰정보관리(CDTS5122)에서 「조회」하면 받아 온 목록을 업무포털 그룹웨어 칸으로 보냅니다
// @match        https://gw.fiti.re.kr/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      fiti-procurement-portal.vercel.app
// ==/UserScript==
/*
 * 2026-12-21 전략구매팀
 * 그룹웨어 화면이 스스로 부르는 목록 API 응답을 엿들어(서명을 새로 만들지 않음) 포털로 보냅니다.
 *   POST /customfitiows/bid/manage/purchaseDept/notice/list → resultData[]
 * 판정 규칙은 포털 index.html bmClassify() 와 같습니다 — 한쪽을 고치면 같이 고칠 것.
 * 이름 · 품명은 포털에 「누락 · 정체 · 유찰」 목록용으로만 가고, 단계 집계에는 날짜와 단계만 갑니다.
 */
(function () {
  'use strict';
  var W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  var PORTAL = 'https://fiti-procurement-portal.vercel.app/api/bid-monitor';
  var LIST_RE = /\/bid\/manage\/purchaseDept\/notice\/list/;
  var lastSig = '';

  /* ── 1. 응답 엿듣기 (XHR · fetch) ── */
  var XO = W.XMLHttpRequest.prototype.open, XS = W.XMLHttpRequest.prototype.send;
  W.XMLHttpRequest.prototype.open = function (m, u) { this.__fitiUrl = String(u || ''); return XO.apply(this, arguments); };
  W.XMLHttpRequest.prototype.send = function () {
    var x = this;
    if (LIST_RE.test(x.__fitiUrl)) x.addEventListener('load', function () {
      try { onList(typeof x.response === 'object' && x.response ? x.response : JSON.parse(x.responseText)); } catch (e) {}
    });
    return XS.apply(this, arguments);
  };
  if (W.fetch) {
    var F = W.fetch;
    W.fetch = function (input) {
      var p = F.apply(this, arguments), u = String((input && input.url) || input || '');
      if (LIST_RE.test(u)) p.then(function (r) { r.clone().json().then(onList).catch(function () {}); });
      return p;
    };
  }

  /* ── 2. 칸 이름 찾기 — 응답 키 이름이 확인 안 된 것은 모양으로 고릅니다 ── */
  function findKey(keys, res) {
    for (var i = 0; i < res.length; i++) for (var j = 0; j < keys.length; j++) if (res[i].test(keys[j])) return keys[j];
    return null;
  }
  var FIELD = {
    prNo:   [/^prNo$/i],
    item:   [/^mngtSj$/i],
    step:   [/^stepNm$/i, /step.*Nm$/i],
    stepCd: [/^stepCd$/i],
    dept:   [/^dmandDeptNm$/i],
    emp:    [/^dmandEmpNm$/i],
    work:   [/pobz.*Nm$/i],
    pobzCd: [/^pobzCd$/i],
    bidSt:  [/^bidStCd$/i],
    sendDt: [/^bidSendDt$/i, /(trnsm|trns|send|sndng).*(dt|dtm|date)$/i],
    endDt:  [/^bidEndDt$/i, /(clos|clse|end|ddln|dline).*(dt|dtm|date)$/i],
    state:  [/bid.*(sttus|stts|stat).*Nm$/i, /(sttus|stts|state|stat).*Nm$/i]
  };
  // 12-21 실측(조회 190건 ↔ 화면 대조). 95 는 1건뿐이라 화면 이름 미확인 → 계약진행으로 둠
  var STEP = { '50': '입찰진행(전송)', '65': '유찰', '70': '업체선정', '80': '업체선정품의진행', '90': '계약진행', '95': '계약진행', '99': '계약완료' };
  var BIDST = { A: '진행중', B: '마감', C: '낙찰', D: '계약완료', E: '유찰' };

  /* ── 3. 판정 (포털 bmClassify 와 같은 규칙) ── */
  function d8(v) {
    var m = String(v || '').match(/(\d{4})[.\-\/]?(\d{1,2})[.\-\/]?(\d{1,2})/);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d) ? null : d;
  }
  function iso(d) { return d ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : ''; }
  function f8(d) { return d ? iso(d).replace(/-/g, '.') : ''; }

  function classify(rows, K) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var out = { notSent: [], stalled: [], failed: [] }, total = 0;
    var steps = { sent: 0, today: 0, closed: 0, contract: 0, failed: 0, notSent: 0, total: 0 }, days = [], dmin = null, dmax = null;
    rows.forEach(function (r) {
      function at(k) { return K[k] && r[K[k]] != null ? String(r[K[k]]).replace(/\s+/g, ' ').trim() : ''; }
      var prNo = at('prNo');
      if (!/^C[A-Z]\d{10,}$/.test(prNo)) return;
      var work = at('work'), pobz = at('pobzCd');
      if (pobz ? pobz !== 'C00' : (work && !/소모품/.test(work))) return;   // 입찰-소모품만(C00)
      var st = at('state') || BIDST[at('bidSt')] || '', sp = at('step') || STEP[at('stepCd')] || at('stepCd'), sd = d8(at('sendDt')), ed = d8(at('endDt'));
      var pd = d8(prNo.replace(/^\D+/, '').slice(0, 8));
      if (pd) { if (!dmin || pd < dmin) dmin = pd; if (!dmax || pd > dmax) dmax = pd; }
      steps.total++;
      var kk;
      if (/유찰/.test(st + sp)) kk = 'failed';
      else if (/낙찰|계약/.test(st + sp)) kk = 'contract';
      else if (/마감/.test(st)) kk = 'closed';
      else if (sd || /전송|진행중/.test(st + sp)) { kk = 'sent'; if (ed && ed.getTime() === today.getTime()) steps.today++; }
      else kk = 'notSent';
      steps[kk]++;
      days.push([iso(sd), iso(ed), kk, iso(pd)]);
      total++;
      var rec = { prNo: prNo, item: at('item'), dept: at('dept'), emp: at('emp'), endDt: at('endDt'), step: sp };
      var base = ed || pd;
      rec.days = base ? Math.max(0, Math.round((today - base) / 86400000)) : 0;
      var live = /진행/.test(sp) || /진행/.test(st);
      if (/유찰/.test(sp) && !/구매계약|발주|재공고|취소/.test(st)) { out.failed.push(rec); return; }
      if (!sd) { if (base && rec.days <= 14) out.notSent.push(rec); return; }
      if (ed && ed < today && live && rec.days <= 14) out.stalled.push(rec);
    });
    steps.period = dmin ? f8(dmin) + ' ~ ' + f8(dmax) : '';
    return { out: out, total: total, steps: steps, days: days };
  }

  /* ── 4. 받아서 보내기 ── */
  function onList(j) {
    var rows = j && (j.resultData || (j.data && j.data.resultData));
    if (!Array.isArray(rows)) return;
    if (!rows.length) { toast('입찰정보 0건 — 보낼 것이 없습니다'); return; }
    var keys = Object.keys(rows[0]), K = {};
    Object.keys(FIELD).forEach(function (k) { K[k] = findKey(keys, FIELD[k]); });
    if (!K.prNo || (!K.step && !K.state && !K.stepCd)) {
      // 값은 빼고 칸 이름만 보여 줍니다 — 이걸 전략구매팀 개발 담당에게 주면 맞춰 고칩니다
      prompt('입찰정보 칸 이름을 못 찾았습니다. 아래 줄을 복사해 전해 주세요.', keys.join(','));
      return;
    }
    var g = classify(rows, K);
    var sig = g.steps.total + '|' + g.steps.period + '|' + JSON.stringify(g.steps);
    if (sig === lastSig) return;                               // 같은 조회 두 번은 한 번만
    lastSig = sig;
    var key = GM_getValue('bidKey', '');
    if (!key) { key = prompt('포털 수정 키(BID_EDIT_KEY)를 한 번만 넣어 주세요'); if (!key) return; GM_setValue('bidKey', key); }
    var miss = ['sendDt', 'endDt'].filter(function (k) { return !K[k]; });
    if (!K.step && !K.stepCd) miss.push('stepCd');
    GM_xmlhttpRequest({
      method: 'POST', url: PORTAL,
      headers: { 'Content-Type': 'application/json', 'X-Edit-Key': key },
      data: JSON.stringify({ scope: '입찰-소모품', totalRows: g.total, savedBy: '그룹웨어 자동',
        notSent: g.out.notSent, stalled: g.out.stalled, failed: g.out.failed, steps: g.steps, period: g.steps.period, days: g.days }),
      onload: function (r) {
        var res = {}; try { res = JSON.parse(r.responseText); } catch (e) {}
        if (res.success) {
          var S = g.steps;
          toast('포털로 보냄 · ' + S.total + '건 (진행 ' + S.sent + ' · 마감 ' + S.closed + ' · 낙찰 ' + S.contract + ' · 유찰 ' + S.failed + ')'
            + (miss.length ? '  ※ 못 찾은 칸: ' + miss.join(', ') + ' → 칸 이름 ' + keys.join(',') : ''), miss.length ? 15000 : 5000);
        } else {
          if (/키/.test(res.message || '')) GM_setValue('bidKey', '');
          toast('포털 전송 실패: ' + (res.message || ('HTTP ' + r.status)), 10000);
        }
      },
      onerror: function () { toast('포털 전송 실패: 연결 안 됨', 10000); }
    });
  }

  function toast(msg, ms) {
    var b = document.body; if (!b) return;
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:520px;padding:10px 14px;border-radius:8px;'
      + 'background:#0f2a4a;color:#fff;font:13px/1.5 sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);word-break:break-all';
    b.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 5000);
  }
})();
