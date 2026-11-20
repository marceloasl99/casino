import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const BASE = process.env.MATRIX_TEST_URL;
assert.ok(BASE, 'Defina MATRIX_TEST_URL de um ambiente de testes isolado.');

async function api(path, options = {}, token = null) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json response (e.g. HTML)
  }
  return { status: res.status, json, text };
}

async function run() {
  let passed = 0;
  const check = (name) => {
    passed++;
    console.log(`✔ [${passed}] ${name}`);
  };

  // 1. Health check
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ONLINE');
  assert.match(health.json.version, /^\d+\.\d+\.\d+$/);
  check(`GET /api/health returns ONLINE v${health.json.version}`);

  // 2. Auth and preferences for a new demo account.
  const username = `e2e_${crypto.randomBytes(6).toString('hex')}`;
  const password = crypto.randomBytes(20).toString('hex');
  // Desde a 6.0 o cadastro pede e-mail. A conta nasce logada e sem confirmação: joga, mas não usa o caixa.
  const email = `${username}@exemplo.test`;
  const noEmail = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  assert.equal(noEmail.status, 400);
  assert.equal(noEmail.json.code, 'INVALID_EMAIL');
  const registered = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, email, password }),
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.json.user.role, 'USER');
  assert.equal(registered.json.user.emailVerified, false);
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: email, password }),
  });
  assert.equal(login.status, 200);
  const neoToken = login.json.token;
  const cashier = await api('/api/wallet/nano/account', { method: 'POST', body: '{}' }, neoToken);
  assert.equal(cashier.status, 403);
  assert.equal(cashier.json.code, 'EMAIL_NOT_VERIFIED');

  const meRes = await api('/api/auth/me', {}, neoToken);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json.username, username);

  const prefRes = await api(
    '/api/auth/preferences',
    {
      method: 'PUT',
      body: JSON.stringify({
        preferences: { theme: 'neon', volume: 0.6, soundMuted: false, reducedMotion: false, crtEnabled: true },
      }),
    },
    neoToken
  );
  assert.equal(prefRes.status, 200);
  check('Cadastro com e-mail, login pelo e-mail, caixa fechado sem confirmação, perfil e preferências');

  assert.equal((await api('/api/auth/web3/nonce')).status, 503);
  check('Autenticação Web3 indisponível durante a homologação');

  // 3. Wallet & Ledger
  const walletRes = await api('/api/wallet', {}, neoToken);
  assert.equal(walletRes.status, 200);
  assert.ok(typeof walletRes.json.demoBalance === 'number');
  const ledgerRes = await api('/api/wallet/ledger', {}, neoToken);
  assert.equal(ledgerRes.status, 200);
  assert.ok(Array.isArray(ledgerRes.json.records));
  check('Wallet & CreditLedger accessible');

  // 4. Blackjack: deal, 409 duplicate guard, invalid split balance check, finish hand
  const bjPreWallet = (await api('/api/wallet', {}, neoToken)).json.demoBalance;
  const dealRes = await api(
    '/api/games/blackjack/deal',
    {
      method: 'POST',
      body: JSON.stringify({ mode: 'DEMO', variant: 'classic', betsCents: [500], clientSeed: 'e2e-bj-seed' }),
    },
    neoToken
  );
  assert.equal(dealRes.status, 200);
  let bjSession = dealRes.json.session;

  if (!bjSession.isGameOver) {
    // 409 duplicate-deal guard
    const dupDeal = await api(
      '/api/games/blackjack/deal',
      {
        method: 'POST',
        body: JSON.stringify({ mode: 'DEMO', variant: 'classic', betsCents: [500] }),
      },
      neoToken
    );
    assert.equal(dupDeal.status, 409);

    // Invalid split check (if cards differ, must return 400 and NOT deduct money!)
    const h0 = bjSession.hands[0];
    if (h0.cards[0].weight !== h0.cards[1].weight) {
      const balBeforeInvalidSplit = (await api('/api/wallet', {}, neoToken)).json.demoBalance;
      const badSplit = await api(
        '/api/games/blackjack/action',
        { method: 'POST', body: JSON.stringify({ action: 'split' }) },
        neoToken
      );
      assert.equal(badSplit.status, 400);
      const balAfterInvalidSplit = (await api('/api/wallet', {}, neoToken)).json.demoBalance;
      assert.equal(balAfterInvalidSplit, balBeforeInvalidSplit);
    }

    // Complete hand via stand
    const standRes = await api(
      '/api/games/blackjack/action',
      { method: 'POST', body: JSON.stringify({ action: 'stand' }) },
      neoToken
    );
    assert.equal(standRes.status, 200);
    bjSession = standRes.json.session;
    assert.equal(bjSession.isGameOver, true);
    assert.ok(bjSession.serverSeed);
    assert.ok(bjSession.serverSeedHash);
  }
  const bjPostWallet = (await api('/api/wallet', {}, neoToken)).json.demoBalance;
  assert.ok(typeof bjPostWallet === 'number' && bjPreWallet >= 0);
  check('Blackjack deal, 409 guard, invalid split balance protection & completion');

  // 5. Roulette: valid multi-type spin & strict bet validation rejection
  const validRoulette = await api(
    '/api/games/roulette/spin',
    {
      method: 'POST',
      body: JSON.stringify({
        mode: 'DEMO',
        variant: 'european',
        bets: [
          { type: 'straight', value: '17', amountCents: 100 },
          { type: 'split', value: [1, 2], amountCents: 100 },
          { type: 'street', value: [4, 5, 6], amountCents: 100 },
          { type: 'corner', value: [7, 8, 10, 11], amountCents: 100 },
          { type: 'sixline', value: [13, 14, 15, 16, 17, 18], amountCents: 100 },
          { type: 'red', value: 'red', amountCents: 100 },
        ],
        clientSeed: 'e2e-roulette-seed',
      }),
    },
    neoToken
  );
  assert.equal(validRoulette.status, 200);
  assert.ok(validRoulette.json.spinResult.serverSeedHash);

  const badSplitRoulette = await api(
    '/api/games/roulette/spin',
    {
      method: 'POST',
      body: JSON.stringify({
        mode: 'DEMO',
        variant: 'european',
        bets: [{ type: 'split', value: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], amountCents: 100 }],
      }),
    },
    neoToken
  );
  assert.equal(badSplitRoulette.status, 400);

  const badCornerRoulette = await api(
    '/api/games/roulette/spin',
    {
      method: 'POST',
      body: JSON.stringify({
        mode: 'DEMO',
        variant: 'european',
        bets: [{ type: 'corner', value: [1, 2, 10, 35], amountCents: 100 }],
      }),
    },
    neoToken
  );
  assert.equal(badCornerRoulette.status, 400);

  const bad00European = await api(
    '/api/games/roulette/spin',
    {
      method: 'POST',
      body: JSON.stringify({
        mode: 'DEMO',
        variant: 'european',
        bets: [{ type: 'straight', value: '00', amountCents: 100 }],
      }),
    },
    neoToken
  );
  assert.equal(bad00European.status, 400);
  check('Roulette valid inside/outside spin & forged bet rejection (400)');

  // 6. Slots: configs, state, spin all 6 machines
  const configsRes = await api('/api/games/slots/configs');
  assert.equal(configsRes.status, 200);
  assert.ok(configsRes.json.configs.morpheus);

  const stateRes = await api('/api/games/slots/state?machine=oracle&mode=DEMO', {}, neoToken);
  assert.equal(stateRes.status, 200);
  assert.ok(typeof stateRes.json.freeSpinsRemaining === 'number');

  for (const machine of ['red_pill', 'matrix_code', 'oracle', 'morpheus', 'cyber_fruits', 'neon_vault']) {
    const spin = await api(
      '/api/games/slots/spin',
      {
        method: 'POST',
        body: JSON.stringify({ machine, betCents: 200, mode: 'DEMO', clientSeed: 'e2e-slots' }),
      },
      neoToken
    );
    assert.equal(spin.status, 200, `Slot ${machine} failed: ${spin.text}`);
    assert.ok(spin.json.spinResult.serverSeedHash);
    assert.ok(Array.isArray(spin.json.spinResult.grid));
  }
  check('Slots configs, server-side free spins state, and all 6 machines');

  // 7. Matrix Mines: invalid mineCount, start, 409 guard, /current, reveal + cashout & mine-hit coverage
  const badMines = await api(
    '/api/games/mines/start',
    {
      method: 'POST',
      body: JSON.stringify({ mode: 'DEMO', betCents: 100, mineCount: 25 }),
    },
    neoToken
  );
  assert.equal(badMines.status, 400);

  let sawCashout = false;
  let sawMineLoss = false;
  for (let attempt = 0; attempt < 15 && (!sawCashout || !sawMineLoss); attempt++) {
    // Use 1 mine when needing cashout, 20 mines when needing mine hit!
    const targetMines = !sawCashout ? 1 : 20;
    const startRes = await api(
      '/api/games/mines/start',
      {
        method: 'POST',
        body: JSON.stringify({ mode: 'DEMO', variant: 'sentinel', betCents: 100, mineCount: targetMines }),
      },
      neoToken
    );
    assert.equal(startRes.status, 200);
    assert.equal(startRes.json.session.minePositions, undefined);
    assert.equal(startRes.json.session.serverSeed, undefined);
    assert.ok(startRes.json.session.serverSeedHash);

    if (attempt === 0) {
      const dupMines = await api(
        '/api/games/mines/start',
        { method: 'POST', body: JSON.stringify({ mode: 'DEMO', betCents: 100, mineCount: 3 }) },
        neoToken
      );
      assert.equal(dupMines.status, 409);

      const curMines = await api('/api/games/mines/current', {}, neoToken);
      assert.equal(curMines.status, 200);
      assert.equal(curMines.json.session.sessionId, startRes.json.session.sessionId);
    }

    const revRes = await api(
      '/api/games/mines/reveal',
      { method: 'POST', body: JSON.stringify({ tileIndex: attempt % 25 }) },
      neoToken
    );
    assert.equal(revRes.status, 200);
    if (revRes.json.session.status === 'LOST') {
      assert.ok(Array.isArray(revRes.json.session.minePositions));
      assert.ok(revRes.json.session.serverSeed);
      sawMineLoss = true;
    } else if (!revRes.json.session.isGameOver) {
      const cashRes = await api('/api/games/mines/cashout', { method: 'POST' }, neoToken);
      assert.equal(cashRes.status, 200);
      assert.equal(cashRes.json.session.status, 'CASHED_OUT');
      assert.ok(cashRes.json.session.payoutCents > 100);
      assert.ok(Array.isArray(cashRes.json.session.minePositions));
      sawCashout = true;
    } else {
      sawCashout = true;
    }
  }
  assert.ok(sawCashout && sawMineLoss, 'Mines should verify both safe cashout and mine explosion paths');
  check('Matrix Mines start, 409 guard, /current, hidden-seed security, cashout & mine hit');

  const previousBalance = (await api('/api/wallet', {}, neoToken)).json.demoBalance;
  const requestId = crypto.randomBytes(16).toString('hex');
  const sendMines = () => api('/api/games/mines/start', {
    method: 'POST', body: JSON.stringify({ betCents: 100, mineCount: 2, requestId }),
  }, neoToken);
  const [first, repeated] = await Promise.all([sendMines(), sendMines()]);
  assert.equal(first.status, 200);
  assert.equal(repeated.status, 200);
  assert.equal(first.json.session.sessionId, repeated.json.session.sessionId);
  assert.equal((await api('/api/wallet', {}, neoToken)).json.demoBalance, previousBalance - 100);
  check('Mines registra uma única aposta sob reenvio concorrente');

  // Crash with server-side automatic resolution.
  const started = await api('/api/games/crash/start', {
    method: 'POST',
    body: JSON.stringify({ mode: 'DEMO', betCents: 500, autoCashoutMultiplier: 1.01 }),
  }, neoToken);
  assert.equal(started.status, 200);
  const sessionId = started.json.session.sessionId;
  assert.equal(started.json.session.status, 'ACTIVE');
  assert.equal(started.json.session.serverSeed, undefined);
  assert.equal((await api('/api/games/crash/start', {
    method: 'POST', body: JSON.stringify({ mode: 'DEMO', betCents: 500 }),
  }, neoToken)).status, 409);

  const readCrash = () => api(`/api/games/crash/current?sessionId=${sessionId}`, {}, neoToken);
  let settled;
  for (let check = 0; check < 12; check++) {
    settled = await readCrash();
    if (settled.json.session.isGameOver) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const finished = settled.json.session;
  assert.equal(finished.isGameOver, true);
  assert.equal(finished.payoutCents, finished.status === 'WON' ? 505 : 0);
  assert.equal(crypto.createHash('sha256').update(finished.serverSeed).digest('hex'), started.json.session.serverSeedHash);
  const calculated = await api('/api/games/verify-fair', {
    method: 'POST',
    body: JSON.stringify({ serverSeed: finished.serverSeed, clientSeed: finished.clientSeed, rngVersion: 'crash-hmac-v1' }),
  });
  assert.equal(calculated.json.crashPoint, finished.crashPoint);
  check('Crash encerra a rodada automaticamente e permite recalcular o ponto de parada');

  // 7c. Katakana Plinko: configs, binomial drop path, payout calculation
  const plinkoConfigs = await api('/api/games/plinko/configs');
  assert.equal(plinkoConfigs.status, 200);
  assert.ok(plinkoConfigs.json.payouts && plinkoConfigs.json.payouts['12'].medium);

  const plinkoDrop = await api(
    '/api/games/plinko/drop',
    {
      method: 'POST',
      body: JSON.stringify({
        mode: 'DEMO',
        betCents: 1000,
        rows: 12,
        risk: 'medium',
        clientSeed: 'katakana_plinko_seed',
      }),
    },
    neoToken
  );
  assert.equal(plinkoDrop.status, 200);
  assert.ok(plinkoDrop.json.sessionId);
  assert.equal(plinkoDrop.json.result.rows, 12);
  assert.equal(plinkoDrop.json.result.path.length, 12);
  assert.ok(plinkoDrop.json.result.multiplier > 0);
  assert.ok(plinkoDrop.json.result.serverSeed);
  check('Katakana Plinko: configs, cryptographic deflection path, and binomial payout');

  assert.equal((await api('/api/crypto/invoice', { method: 'POST' }, neoToken)).status, 503);
  assert.equal((await api('/api/games/mines/start', {
    method: 'POST', body: JSON.stringify({ mode: 'REAL' }),
  }, neoToken)).status, 403);
  check('Depósitos e modo real temporariamente bloqueados');

  // 9. Live Feed, Player Stats, Provably Fair
  const feedRes = await api('/api/games/live-feed');
  assert.equal(feedRes.status, 200);
  assert.ok(feedRes.json.feed.length > 0);

  const statsMe = await api('/api/games/stats/me', {}, neoToken);
  assert.equal(statsMe.status, 200);
  assert.ok(statsMe.json.stats.totalRounds > 0);

  const testSeed = 'abcdef123456';
  const expectedSha = crypto.createHash('sha256').update(testSeed).digest('hex');
  const fairRes = await api('/api/games/verify-fair', {
    method: 'POST',
    body: JSON.stringify({ serverSeed: testSeed, clientSeed: 'neo', nonce: 1 }),
  });
  assert.equal(fairRes.status, 200);
  assert.equal(fairRes.json.serverSeedHash, expectedSha);
  assert.equal(fairRes.json.verified, true);
  check('Live feed, personal stats/me, and SHA-256 Provably Fair verifier');

  assert.equal((await api('/api/admin/stats', {}, neoToken)).status, 403);
  check('Conta demo não recebe permissões administrativas');

  // 11. Socket.IO Handshake
  const sioRes = await api('/socket.io/?EIO=4&transport=polling');
  assert.equal(sioRes.status, 200);
  assert.ok(sioRes.text.includes('"sid"'));
  check('Socket.IO polling handshake returns valid session ID');

  // 12. Frontend SSR & Route checks in the test deployment
  const routes = [
    '/',
    '/login',
    '/lobby',
    '/games/blackjack/classic',
    '/games/roulette/european',
    '/games/slots/morpheus',
    '/games/mines/sentinel',
    '/games/crash/bullet_time',
    '/games/plinko/katakana',
    '/wallet',
    '/history',
    '/admin',
  ];
  for (const r of routes) {
    const page = await api(r);
    assert.equal(page.status, 200, `Route ${r} returned ${page.status}`);
    assert.ok(!page.text.includes('__next_error__'), `Route ${r} had Next error digest`);
  }
  check(`All ${routes.length} frontend routes render HTTP 200 no ambiente de teste`);

  console.log(`\n✅ ALL ${passed} E2E TEST SUITES PASSED SUCCESSFULLY!`);
}

run().catch((err) => {
  console.error('\n❌ E2E TEST FAILURE:', err);
  process.exit(1);
});
