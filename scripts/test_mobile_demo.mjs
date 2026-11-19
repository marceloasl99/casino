import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const base = process.env.MATRIX_TEST_URL;
assert.ok(base, 'Defina MATRIX_TEST_URL de um ambiente de testes isolado.');
const { chromium } = await import(process.env.MATRIX_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch();

try {
  const context = await browser.newContext({
    viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const navigate = (route) => page.goto(new URL(route, base).href, { waitUntil: 'domcontentloaded' });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });

  async function assertFits() {
    const dimensions = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      available: document.documentElement.clientWidth,
    }));
    assert.ok(dimensions.content <= dimensions.available + 1, `Rolagem horizontal em ${page.url()}: ${JSON.stringify(dimensions)}`);
  }

  await navigate('/lobby');
  await assertFits();
  await link('Explorar demonstração').tap();
  await page.getByRole('heading', { name: 'Matrix Mines' }).waitFor();
  await assertFits();
  await link('Entrar para jogar').tap();
  await button('Criar conta de demonstração').tap();
  await page.getByLabel('Nome de usuário').fill(`mobile_${randomBytes(6).toString('hex')}`);
  await page.getByLabel('Senha', { exact: true }).fill(randomBytes(18).toString('hex'));
  await button('Criar conta').tap();
  await page.waitForURL('**/games/mines/sentinel');

  const current = () => page.evaluate(async () => {
    const token = localStorage.getItem('matrix_auth_token');
    return fetch('/api/games/mines/current', { headers: { authorization: `Bearer ${token}` } }).then((res) => res.json());
  });

  // The server commits the debit and the browser loses the response.
  const startRoute = '**/api/games/mines/start';
  await page.route(startRoute, async (route) => {
    const result = await route.fetch();
    assert.equal(result.status(), 200);
    await route.abort('internetdisconnected');
  }, { times: 1 });
  await page.getByLabel('Quantidade de minas').selectOption('1');
  await button('Apostar 5,00 MXC em demo').tap();
  await page.getByText('A confirmação da ação ainda está pendente.').waitFor();
  const initialSession = (await current()).session;
  assert.equal(initialSession.betCents, 500);

  // Reload restores the committed round without sending another debit.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button('Casa 1, fechada').waitFor();
  const resumedSession = (await current()).session;
  assert.equal(resumedSession.sessionId, initialSession.sessionId);

  const action = button('Casa 1, fechada');
  const box = await action.boundingBox();
  assert.ok(box.width >= 43.9 && box.height >= 43.9, 'Alvo de toque do tabuleiro muito pequeno');
  await action.tap();
  await page.getByRole('status').filter({ hasText: /casas seguras reveladas|Rodada concluída/ }).waitFor();
  const activeSession = (await current()).session;
  if (activeSession) {
    await page.getByRole('button', { name: /^Retirar [1-9]/ }).tap();
  }
  await page.getByText('Resultado líquido', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Ver histórico' }).tap();
  await page.getByText('Demonstração', { exact: false }).filter({ hasText: '· Demonstração' }).first().waitFor();
  await page.locator('summary').first().tap();
  await page.getByText(/Aposta 5,00 MXC · Retorno total/).waitFor();
  await button('Ver dados da rodada').tap();
  await page.getByRole('dialog').filter({ hasText: 'Dados da rodada' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Ver dados da rodada');
  await button('Extrato').tap();
  await page.getByText('Aposta', { exact: true }).waitFor();
  assert.equal(await page.getByText('Aposta', { exact: true }).count(), 1, 'A mesma aposta apareceu mais de uma vez no extrato');

  await navigate('/wallet');
  await page.getByRole('heading', { name: 'Saldo de demonstração' }).waitFor();
  await assertFits();

  const gameControls = {
    '/games/blackjack/multihand': 'Distribuir cartas',
    '/games/roulette/american': 'Confirmar e girar',
    '/games/slots/red_pill': 'Girar rolos',
    '/games/plinko/16_high': 'Lançar peça',
  };
  for (const [width, height] of [[320, 740], [390, 844], [768, 550], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    for (const route of [
      '/lobby', '/wallet', '/history', '/games/mines/sentinel', '/games/crash/bullet_time',
      '/games/blackjack/multihand', '/games/roulette/american', '/games/slots/red_pill', '/games/plinko/16_high',
    ]) {
      await navigate(route);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      if (gameControls[route]) {
        await page.getByRole('button', { name: gameControls[route], exact: typeof gameControls[route] === 'string' }).waitFor();
      }
      await assertFits();
    }
  }
  assert.deepEqual(errors, [], 'O navegador registrou erros de execução');
  console.log('Jornada demo, perda de resposta, débito único, histórico, foco do diálogo e quatro larguras aprovados.');
} finally {
  await browser.close();
}
