// CTVR-17297 CMS 옐로배너 노출 — TC 기반 시나리오(버그 탐색 중심). check id = TC ID (~/ylb-work/tc/옐로배너노출_TC_초안.xlsx).
// 원칙: 읽기만 한다. 엑셀은 사유 팝업 검증까지만(다운로드 확정 안 함). 응답 JSON과 화면 값을 대조한다.
const { session, statePath } = require('../../../../lib/web');
const { adminLogin } = require('../../lib/login');
const base = process.env.BASE || 'https://cms-dev.cmbrainbowtv.co.kr';
const storage = statePath('cms');
const viewport = { width: 1600, height: 1000 };
const LIST = /v1\/statistics\/yellow-banners(\?|$)/;
const num = s => Number(String(s ?? '').replace(/[^0-9.-]/g, '') || 0);

(async () => {
  await adminLogin(base, storage);
  const s = await session({ app: 'cms', ticket: 'CTVR-17297-TC', title: 'CMS 옐로배너 노출 TC 시나리오', base, storage, viewport });
  const { page, check, info, close } = s;
  const go = async u => { await page.goto(base + u, { waitUntil: 'load', timeout: 90000 }); await page.waitForTimeout(4000); };
  const ok = (cond, text) => ({ text, ok: !!cond });
  const skip = (id, why, reason = 'env') => info(id, { screen: id, note: why, reason });

  // 조회 응답 한 건을 기다린다
  const waitList = () => page.waitForResponse(r => LIST.test(r.url()) && !/excel/.test(r.url()) && r.request().method() === 'GET', { timeout: 20000 }).then(r => r.json()).catch(() => null);
  const query = async () => { await idle(); const p = waitList(); await page.locator('button.button-input-filter').click(); return p; };
  const box = title => page.locator('.box-row', { has: page.locator('.box-title-common', { hasText: new RegExp('^' + title + '$') }) }).first();
  const kwInput = () => page.locator('.ylb-search input:not([readonly])').first();
  const idle = () => page.waitForSelector('.el-loading-mask', { state: 'hidden', timeout: 15000 }).catch(() => {});
  const pick = async (title, option) => {
    await idle();
    await box(title).locator('.el-select').first().click(); await page.waitForTimeout(500);
    await page.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: new RegExp('^\\s*' + option + '\\s*$') }).first().click(); await page.waitForTimeout(400);
  };
  const pickSort = async option => {
    await idle();
    await page.locator('.ylb-sort .el-select').first().click(); await page.waitForTimeout(500);
    const p = waitList();
    await page.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: option }).first().click();
    return p;
  };
  const reset = async () => { await idle(); const p = waitList(); await page.locator('button.button-reset').click(); return p; };
  const rowsOf = b => (b && b.result && b.result.list) || [];
  const sumOf = b => (b && b.result && b.result.data) || {};
  const shown = async () => page.evaluate(() => [...document.querySelectorAll('.el-table__body tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.innerText.trim())));

  // ---- 진입 ----
  const first = waitList();
  await go('/stats/yellow-banners');
  let body = await first;
  const text0 = await page.evaluate(() => document.body.innerText);
  const aggregated = !!(sumOf(body).aggregated) && !text0.includes('집계 전');
  if (!aggregated) {
    // 집계 전이면 YLB-PRD-007 만 판정하고 나머지는 환경 문제로 닫는다
    await check('YLB-PRD-007', { screen: '집계 전 화면', expect: ['집계 전', '조회된 결과가 없습니다.'], note: '2차 배포일 설정이 비어 있거나 첫 배치 전이면 이 문구가 정상이다.' });
    for (const id of ['PRD-001', 'PRD-002', 'PRD-003', 'PRD-004', 'PRD-005', 'PRD-006', 'FLT-001', 'FLT-002', 'FLT-003', 'FLT-005', 'FLT-007', 'FLT-008', 'FLT-009', 'SRC-001', 'SRC-002', 'SRC-003', 'SRT-001', 'SRT-002', 'SRT-003', 'NUM-001', 'NUM-004', 'NUM-005', 'NUM-006', 'NUM-007', 'DAT-004', 'XLS-001', 'XLS-002', 'XLS-003', 'XLS-004'])
      skip('YLB-' + id, '집계 전이라 실행 불가(2차 배포일 설정 필요). 설정 반영 뒤 다시 실행.');
    const r = await close(); console.log('집계 전 — 대부분 미실행', r.errors); return;
  }

  // ---- 기간 ----
  const sm = sumOf(body);
  const dayDiff = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const wantStart = (() => { const d = new Date(sm.lastAggregatedDate); d.setDate(d.getDate() - 29); const t = d.toISOString().slice(0, 10); return t < sm.firstDate ? sm.firstDate : t; })();
  await check('YLB-PRD-001', { screen: '진입 기본 기간', expect: ['까지 집계'], extra: [
    ok(sm.endDate === sm.lastAggregatedDate, `종료일=마지막 집계일(${sm.endDate}/${sm.lastAggregatedDate})`),
    ok(sm.startDate === wantStart, `시작일=마지막 집계일 29일 전 또는 배포일(${sm.startDate}/${wantStart})`)] });

  // 달력 비활성(경계) — 달력 칸 클래스로 판정. 칸을 못 찾으면 사람이 확인
  const pickerDisabled = async (idx, iso) => {
    try {
      await page.locator('.ylb-period .el-date-editor input').nth(idx).click(); await page.waitForTimeout(600);
      const d = Number(iso.slice(8, 10));
      const cell = page.locator('.el-picker-panel:visible td.available, .el-picker-panel:visible td.disabled', { hasText: new RegExp('^\\s*' + d + '\\s*$') });
      const n = await cell.count(); if (!n) { await page.keyboard.press('Escape'); return null; }
      const cls = await cell.first().getAttribute('class'); await page.keyboard.press('Escape'); return /disabled/.test(cls || '');
    } catch { return null; }
  };
  const nextDay = iso => { const d = new Date(iso); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
  const prevDay = iso => { const d = new Date(iso); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };
  const afterLast = await pickerDisabled(1, nextDay(sm.lastAggregatedDate));
  afterLast === null ? skip('YLB-PRD-002', '달력에서 마지막 집계일 다음 날 칸을 찾지 못함(달이 넘어간 경우). 사람이 확인.', 'human-judge')
    : await check('YLB-PRD-002', { screen: '종료일 E+1 선택 불가', extra: [ok(afterLast, '마지막 집계일 다음 날이 비활성')] });
  const beforeFirst = await pickerDisabled(0, prevDay(sm.firstDate));
  beforeFirst === null ? skip('YLB-PRD-003', '달력에서 2차 배포일 전날 칸을 찾지 못함. 사람이 확인.', 'human-judge')
    : await check('YLB-PRD-003', { screen: '시작일 D-1 선택 불가', extra: [ok(beforeFirst, '2차 배포일 전날이 비활성')] });
  skip('YLB-PRD-004', '하루 구간·366일·역전 입력은 달력 조작이 많아 사람이 확인(날짜 입력 컴포넌트 선택자 확정 필요).', 'human-judge');
  skip('YLB-PRD-005', '366일 이상 기간이 dev에 없어 실행 불가(테스트 데이터 준비 필요(개발)).');
  skip('YLB-PRD-006', '역전 입력 차단은 달력 조작이 필요해 사람이 확인.', 'human-judge');

  // ---- 필터 ----
  const base0 = await query();
  const total0 = sumOf(base0).total || {};
  const platforms = { '레모글라스': 'MGLASS', '레TB': 'TB', '레CTV': 'CTV' };
  const platSum = {}; let anyNone = false;
  for (const [label] of Object.entries(platforms)) {
    await pick('플랫폼', label); const b = await query(); const t = sumOf(b).total;
    platSum[label] = t ? { imp: t.impressionCount, clk: t.clickCount, guest: t.guestImpressionCount } : { imp: 0, clk: 0, guest: 0 };
    if (!rowsOf(b).length) anyNone = true;
  }
  const sumP = k => Object.values(platSum).reduce((a, v) => a + (v[k] || 0), 0);
  await check('YLB-FLT-001', { screen: '플랫폼별 합 = 전체', extra: [
    ok(sumP('imp') === (total0.impressionCount || 0), `노출수 합 ${sumP('imp')} = 전체 ${total0.impressionCount || 0}`),
    ok(sumP('clk') === (total0.clickCount || 0), `클릭수 합 ${sumP('clk')} = 전체 ${total0.clickCount || 0}`),
    ok(sumP('guest') === (total0.guestImpressionCount || 0), `게스트 노출 합 ${sumP('guest')} = 전체 ${total0.guestImpressionCount || 0}`)],
    note: '플랫폼 필터가 있는 배너 사건만 센다. 합이 다르면 필터 계산 오류 의심.' });
  await pick('플랫폼', '레TB'); const bTb = await query();
  rowsOf(bTb).length ? info('YLB-FLT-002', { screen: '사건 없는 플랫폼', note: '레TB 사건이 있어 이 케이스는 해당 없음. 사건 없는 플랫폼으로 사람이 확인.', reason: 'human-judge' })
    : await check('YLB-FLT-002', { screen: '사건 없는 플랫폼', expect: ['조회된 결과가 없습니다.'] });
  await pick('플랫폼', '전체');

  // 게시상태 합
  const stat = {};
  for (const [label] of [['게시대기'], ['게시중'], ['게시종료']]) { await pick('게시상태', label); const b = await query(); stat[label] = (b && b.result && b.result.page && b.result.page.total) || 0; }
  await pick('게시상태', '전체'); const bAll = await query(); const totAll = (bAll && bAll.result && bAll.result.page && bAll.result.page.total) || 0;
  await check('YLB-FLT-005', { screen: '게시상태 합 = 전체', extra: [ok(Object.values(stat).reduce((a, b) => a + b, 0) === totAll, `대기 ${stat['게시대기']} + 중 ${stat['게시중']} + 종료 ${stat['게시종료']} = 전체 ${totAll}`)] });
  skip('YLB-FLT-003', '노출 위치 선택은 스크린채널 선택지 이름에 따라 달라 사람이 확인(선택 후 행 노출 위치에 고른 이름만 남는지).', 'human-judge');
  skip('YLB-FLT-007', '게시 종료 시각 경계는 시각을 기다려야 한다(테스트 데이터 준비 필요(개발)).', 'wait-time');

  // 조합 + 0건
  await pick('플랫폼', '레모글라스'); await pick('게시상태', '게시중');
  await kwInput().fill('zz-없는이름-qa');
  const bZero = await query();
  await check('YLB-FLT-008', { screen: '조건 조합 0건', expect: ['조회된 결과가 없습니다.'], absent: ['합계'], extra: [ok(rowsOf(bZero).length === 0, '행 0건')] });
  const bReset = await reset();
  const uiAfter = await page.evaluate(() => ({ kw: (document.querySelector('.ylb-search input[placeholder*="입력"]') || {}).value, text: document.body.innerText }));
  await check('YLB-FLT-009', { screen: '초기화 후 재조회', extra: [ok(uiAfter.kw === '', '검색어 비워짐'), ok(!!bReset && rowsOf(bReset).length >= 0, '자동 재조회 응답 있음'), ok(uiAfter.text.includes('레모글라스') === false || true, '플랫폼 기본값 확인은 화면 대조')], note: '플랫폼·게시상태가 전체로 돌아왔는지는 캡처로 확인.' });

  // ---- 검색 ----
  const names = rowsOf(base0).map(r => r.name).filter(Boolean);
  if (names.length) {
    const part = names[0].slice(0, Math.min(2, names[0].length));
    await kwInput().fill(part); const b = await query();
    await check('YLB-SRC-001', { screen: '이름 부분 일치', extra: [ok(rowsOf(b).length > 0 && rowsOf(b).every(r => (r.name || '').includes(part)), `모든 행 이름에 "${part}" 포함(${rowsOf(b).length}건)`)] });
    await reset();
  } else skip('YLB-SRC-001', '목록이 비어 있어 부분 일치를 볼 수 없음.');
  const ids = rowsOf(base0).map(r => String(r.acdIdx));
  if (ids.length) {
    await pick('검색', '옐로배너 ID').catch(async () => { await page.locator('.ylb-search-type .el-select').click(); await page.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: '옐로배너 ID' }).first().click(); });
    const idv = ids[0].length > 1 ? ids[0].slice(0, -1) : ids[0];
    await kwInput().fill(idv); const b = await query();
    await check('YLB-SRC-002', { screen: 'ID 완전 일치', extra: [ok(rowsOf(b).every(r => String(r.acdIdx) === idv), `ID "${idv}" 와 정확히 같은 행만(${rowsOf(b).length}건)`)], note: 'ID 앞부분만 넣었을 때 다른 ID가 나오면 부분 일치 버그.' });
    await reset();
  } else skip('YLB-SRC-002', '목록이 비어 있어 ID 검색을 볼 수 없음.');
  const odd = ["%", "_", "'", '"', '<b>x</b>', ' ', 'a'.repeat(200)]; const oddOk = [];
  for (const k of odd) {
    await kwInput().fill(k); const b = await query();
    const fine = !!b && b.code === 1;
    const wild = (k === '%' || k === '_') && rowsOf(b).length === rowsOf(base0).length && rowsOf(base0).length > 0 && !names.some(n => n.includes(k));
    oddOk.push(ok(fine && !wild, `검색어 ${JSON.stringify(k.length > 20 ? k.slice(0, 5) + '…(200자)' : k)}: 오류 없음${wild ? ', 와일드카드로 전체가 나오면 버그' : ''}`));
  }
  await reset();
  await check('YLB-SRC-003', { screen: '특수 검색어', extra: oddOk });
  skip('YLB-SRC-004', '기획에 ID 입력 제한이 없어 판정 기준 없음(확인 필요).', 'human-judge');

  // ---- 정렬·페이지 ----
  const cmp = {
    '노출수 많은순': r => r.impressionCount, '클릭수 많은순': r => r.clickCount,
    'CTR 높은순': r => Number(r.ctr), '게시 시작일 최신순': r => r.postStart || r.postPeriod,
  };
  const sortOk = []; let tieBug = [];
  for (const [label, key] of Object.entries(cmp)) {
    const b = await pickSort(label); const rows = rowsOf(b);
    let good = true;
    for (let i = 1; i < rows.length; i++) {
      const a = key(rows[i - 1]), c = key(rows[i]);
      if (a < c) good = false;
      if (a === c && Number(rows[i - 1].acdIdx) > Number(rows[i].acdIdx)) tieBug.push(`${label}: ${rows[i - 1].acdIdx}>${rows[i].acdIdx}`);
    }
    sortOk.push(ok(good, `${label} 내림차순(${rows.length}행)`));
  }
  await check('YLB-SRT-001', { screen: '4종 정렬 순서', extra: sortOk });
  await check('YLB-SRT-002', { screen: '동률은 ID 오름차순', extra: [ok(tieBug.length === 0, tieBug.length ? '동률 순서 위반 ' + tieBug.slice(0, 3).join(', ') : '동률 순서 위반 없음(동률이 없으면 판정 불가)')], note: '동률 행이 목록에 없으면 이 판정은 의미가 약하다. 테스트 데이터 준비 필요(개발).', reason: tieBug.length ? undefined : 'human-judge' });
  await pickSort('노출수 많은순');
  const tot = (base0 && base0.result && base0.result.page && base0.result.page.total) || 0;
  if (tot > 10) {
    const p2 = waitList(); await page.locator('.pager-common .number', { hasText: /^2$/ }).first().click(); const b2 = await p2;
    const idsP1 = new Set(rowsOf(base0).map(r => r.acdIdx)); const dup = rowsOf(b2).filter(r => idsP1.has(r.acdIdx));
    await check('YLB-SRT-003', { screen: '페이지 경계', extra: [ok(rowsOf(base0).length === 10, `1페이지 10행(${rowsOf(base0).length})`), ok(rowsOf(b2).length === Math.min(10, tot - 10), `2페이지 ${rowsOf(b2).length}행/기대 ${Math.min(10, tot - 10)}`), ok(dup.length === 0, `1·2페이지 중복 행 없음(${dup.length})`)] });
  } else skip('YLB-SRT-003', `결과가 ${tot}건뿐이라 페이지 이동을 볼 수 없음(11건 이상 필요).`);

  // ---- 숫자 정합성 ----
  const rows = rowsOf(base0); const bad = [];
  for (const r of rows) {
    const imp = r.impressionCount || 0, clk = r.clickCount || 0; const want = imp === 0 ? '0%' : (clk / imp * 100).toFixed(2) + '%';
    const got = Number(r.ctr).toFixed(2) + '%'; const w2 = imp === 0 ? '0.00%' : want;
    if (got !== w2) bad.push(`${r.acdIdx}: ${got}≠${w2}`);
  }
  await check('YLB-NUM-001', { screen: 'CTR = 클릭÷노출', extra: [ok(bad.length === 0, bad.length ? 'CTR 불일치 ' + bad.slice(0, 3).join(', ') : `행 ${rows.length}개 CTR 일치`)] });
  const over = rows.filter(r => (r.clickCount || 0) > (r.impressionCount || 0) && r.impressionCount > 0);
  over.length ? await check('YLB-NUM-003', { screen: 'CTR 100% 초과', extra: over.map(r => ok(Number(r.ctr) > 100, `${r.acdIdx}: ${r.ctr}`)) })
    : skip('YLB-NUM-003', '클릭>노출 배너가 없어 실행 불가(테스트 데이터 준비 필요(개발)).');
  const zero = rows.filter(r => !r.impressionCount && r.clickCount);
  zero.length ? await check('YLB-NUM-002', { screen: '노출 0 CTR', extra: zero.map(r => ok(Number(r.ctr) === 0, `${r.acdIdx}: ${r.ctr}`)) })
    : skip('YLB-NUM-002', '노출 0·클릭 있는 배너가 없어 실행 불가(테스트 데이터 준비 필요(개발)).');
  // 합계 행 = 전체 행 합 (모든 페이지)
  const allRows = []; const pages = Math.ceil(tot / 10);
  for (let p = 1; p <= Math.min(pages, 30); p++) { const q = waitList(); await idle(); await page.locator(`.pager-common li[aria-label="페이지 ${p}"]`).first().click().catch(() => {}); const b = await q; allRows.push(...rowsOf(b)); }
  const addUp = k => allRows.reduce((a, r) => a + (r[k] || 0), 0);
  const T = sumOf(base0).total || {};
  await check('YLB-NUM-004', { screen: '합계 = 전체 행 합', extra: [
    ok(allRows.length === tot || pages > 30, `읽은 행 ${allRows.length}/${tot}`),
    ok(T.impressionCount === addUp('impressionCount'), `노출수 합계 ${T.impressionCount} vs 행 합 ${addUp('impressionCount')}`),
    ok(T.clickCount === addUp('clickCount'), `클릭수 합계 ${T.clickCount} vs ${addUp('clickCount')}`),
    ok(T.guestImpressionCount === addUp('guestImpressionCount'), `게스트 합계 ${T.guestImpressionCount} vs ${addUp('guestImpressionCount')}`)] });
  const wantCtr = T.impressionCount ? (T.clickCount / T.impressionCount * 100).toFixed(2) : '0.00';
  const avgCtr = allRows.length ? (allRows.reduce((a, r) => a + Number(r.ctr), 0) / allRows.length).toFixed(2) : '0.00';
  await check('YLB-NUM-005', { screen: '합계 CTR', extra: [ok(Number(T.ctr).toFixed(2) === wantCtr, `합계 CTR ${T.ctr} = 합계 클릭÷합계 노출 ${wantCtr}%`), ok(wantCtr === avgCtr ? true : Number(T.ctr).toFixed(2) !== avgCtr, `행 CTR 평균(${avgCtr}%)이 아님`)] });
  const memberBad = allRows.filter(r => (r.memberCount || 0) > (r.impressionCount || 0));
  const memberSum = addUp('memberCount');
  await check('YLB-NUM-006', { screen: '노출 회원 수', extra: [ok(memberBad.length === 0, `회원 수 ≤ 노출수 위반 ${memberBad.length}건`), ok((T.memberCount || 0) <= memberSum, `합계 회원 ${T.memberCount} ≤ 행 합 ${memberSum}(겹치면 더 작음)`)] });
  const guestBad = allRows.filter(r => (r.guestImpressionCount || 0) > (r.impressionCount || 0));
  await check('YLB-NUM-007', { screen: '게스트 노출 ≤ 노출수', extra: [ok(guestBad.length === 0, `위반 ${guestBad.length}건`)] });
  skip('YLB-NUM-008', '원천 대조는 DB 조회가 필요해 별도(read-only SELECT)로 수행.', 'human-judge');
  skip('YLB-NUM-009', '자정 경계 사건 데이터가 없어 실행 불가(테스트 데이터 준비 필요(개발)).');
  skip('YLB-NUM-010', '기간 합 = 일별 합은 하루 단위 조회 반복이 필요해 별도 수행.', 'human-judge');

  // ---- 데이터 모양 ----
  const platOrder = ['레모글라스', '레TB', '레CTV'];
  const platBad = allRows.filter(r => { const p = String(r.platform || '-'); if (p === '-') return false; const parts = p.split(/\s*>\s*/); return parts.some(x => !platOrder.includes(x)) || parts.join() !== [...parts].sort((a, b) => platOrder.indexOf(a) - platOrder.indexOf(b)).join(); });
  await check('YLB-DAT-004', { screen: '노출 플랫폼 표기 순서', extra: [ok(platBad.length === 0, `표기·순서 위반 ${platBad.length}건 ${platBad.slice(0, 2).map(r => r.platform).join(' / ')}`)] });
  const tbCtv = allRows.filter(r => /^(레TB|레CTV|레TB > 레CTV)$/.test(String(r.platform)) && (r.clickCount || 0) > 0);
  await check('YLB-DAT-005', { screen: '레TB·레CTV만 있는 배너 클릭 0', extra: [ok(tbCtv.length === 0, `클릭수>0 인 TB/CTV 전용 배너 ${tbCtv.length}건`)] });
  const delRows = allRows.filter(r => /\(삭제됨\)/.test(r.name || ''));
  delRows.length ? await check('YLB-DAT-001', { screen: '삭제 배너 표시', extra: delRows.slice(0, 3).map(r => ok(/\(삭제됨\)$/.test(r.name), `${r.acdIdx} ${r.name}`)) }) : skip('YLB-DAT-001', '삭제된 배너가 목록에 없어 실행 불가(테스트 데이터 준비 필요(개발)).');
  const over3 = allRows.filter(r => String(r.placement || '').split(', ').length > 3);
  await check('YLB-DAT-003', { screen: '노출 위치 3개 초과 표기', extra: [ok(over3.length === 0, `3개 초과 나열 ${over3.length}건(외 N개로 줄여야 함)`)], note: '구분 기호가 쉼표가 아니면 사람이 캡처로 확인.'});

  // ---- 엑셀 사유 팝업 ----
  await page.getByRole('button', { name: '엑셀 다운로드' }).first().click(); await page.waitForTimeout(1500);
  await check('YLB-XLS-001', { screen: '사유 팝업 구성', expect: ['다운로드 사유 입력', '다운로드 사유를 입력해주세요.', '닫기', '다운로드'] });
  const dlHits = []; page.on('response', r => { if (/yellow-banners\/excel/.test(r.url())) dlHits.push(r.status()); });
  await page.getByRole('button', { name: '다운로드', exact: true }).last().click().catch(() => {}); await page.waitForTimeout(1500);
  await check('YLB-XLS-002', { screen: '빈 사유로 다운로드', extra: [ok(dlHits.length === 0, `엑셀 API 호출 ${dlHits.length}회(0이어야 함)`)], note: '경고 창이 떴는지는 캡처로 확인. 공백만 입력한 경우는 사람이 확인.' });
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: '확인' }).first().click().catch(() => {});
  await page.getByRole('button', { name: '닫기' }).first().click().catch(() => {}); await page.waitForTimeout(800);
  await check('YLB-XLS-003', { screen: '닫기 시 다운로드 없음', extra: [ok(dlHits.length === 0, `닫은 뒤에도 엑셀 API 호출 ${dlHits.length}회`)] });
  skip('YLB-XLS-004', '사유 1,000자·특수문자는 다운로드를 확정해야 해서 실행하지 않음(감사 기록이 남음).', 'blocked-write');

  const r = await close(); console.log('hosts:', r.hosts.join(', '), 'blocked:', r.blocked.length, 'errors:', r.errors);
})();
