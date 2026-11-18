// CTVR-17297 CMS 통계관리 > 옐로배너 노출. 조회·필터·사유 팝업 열기까지만 한다(저장·다운로드 확정은 누르지 않는다).
const { session, statePath } = require('../../../../lib/web');
const { adminLogin } = require('../../lib/login');
const base = process.env.BASE || 'https://cms-dev.cmbrainbowtv.co.kr';
const storage = statePath('cms');
const viewport = { width: 1600, height: 1000 };
const HEADERS = ['옐로배너 ID', '옐로배너명', '노출 위치', '노출지역', '노출 플랫폼', '게시기간', '노출수', '노출 회원 수', '클릭수', 'CTR', '게스트 노출수'];

(async () => {
  await adminLogin(base, storage);
  const s = await session({ app: 'cms', ticket: 'CTVR-17297', title: 'CMS 옐로배너 노출 목록·엑셀', base, storage, viewport });
  const { page, check, info, result } = s;
  const go = async u => { await page.goto(base + u, { waitUntil: 'load', timeout: 90000 }); await page.waitForTimeout(5000); };

  await go('/stats/yellow-banners');
  await check('01-list', { screen: '옐로배너 노출 목록(진입 기본 조회)', expect: ['집계 기간', '플랫폼', '노출 위치', '게시상태', '검색', ...HEADERS, '합계', '까지 집계'], absent: ['집계 전'], full: true });

  await page.getByText('플랫폼', { exact: true }).first().locator('xpath=following::div[contains(@class,"el-select")][1]').click().catch(() => {});
  await page.waitForTimeout(800);
  await page.getByRole('option', { name: '레모글라스' }).first().click().catch(() => {});
  await page.locator('button.button-input-filter').click().catch(() => {}); await page.waitForTimeout(4000);
  await check('02-platform-mglass', { screen: '플랫폼=레모글라스 조회', expect: ['레모글라스', '합계'], absent: ['레TB', '레CTV'], note: '노출 플랫폼 열에 다른 플랫폼이 섞이지 않아야 한다(행이 없으면 human-judge).', reason: 'human-judge' });

  await page.getByText('노출수 많은순').first().click().catch(() => {}); await page.waitForTimeout(800);
  await check('03-sort-options', { screen: '정렬 선택지 4종', expect: ['노출수 많은순', '클릭수 많은순', 'CTR 높은순', '게시 시작일 최신순'] });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '엑셀 다운로드' }).first().click().catch(() => {}); await page.waitForTimeout(2000);
  await check('04-excel-reason', { screen: '엑셀 다운로드 사유 팝업', expect: ['다운로드', '닫기'], note: '팝업만 열고 다운로드는 확정하지 않음.' });
  await page.getByRole('button', { name: '닫기' }).first().click().catch(() => {});
  info('05-excel-file', { screen: '엑셀 파일명·열', note: '다운로드를 확정하면 감사 기록이 남아 실행하지 않음. 파일명 규칙은 단위 테스트로 확인.', reason: 'blocked-write' });

  const r = await s.close();
  console.log('hosts:', r.hosts.join(', '), 'blocked:', r.blocked.length, 'errors:', r.errors);
})();
