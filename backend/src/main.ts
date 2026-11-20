import { gameOdds, oddsSpecs } from './config/gameOdds';
import { JWT_SECRET } from './config/auth';
import http from 'http';
import path from 'node:path';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import authRouter from './modules/auth/auth.router';
import geoRouter from './modules/geo/geo.router';
import { CENTS_PER_XNO, realBettingEnabled, configuredNetwork, isLiveAllowedOnRequest } from './modules/nano/cashier';
import nanoRouter from './modules/nano/cashier.router';
import tempAdminRouter from './modules/nano/temp-admin.router';
import walletRouter from './modules/wallet/wallet.router';
import gamesRouter from './modules/games/games.router';
import adminRouter from './modules/admin/admin.router';
import { rateLimit, redis } from './utils/redis';
import { TokenPayload } from './modules/auth/auth.service';
import { accountState } from './modules/auth/account-state';
import { emailStatus, purgeEmailData } from './modules/email/mailer';
import { startBankHousekeeping } from './modules/bank/recovery';
import { touchPlayerActivity } from './modules/admin/activity';
import { setIO } from './utils/socket';
import { warmLiveFeedFromDb } from './utils/liveFeed';
import prisma from './utils/db';
import { settleDueCrashRounds } from './modules/games/crash/crash.router';

const app = express();
if (process.env.TRUST_LOOPBACK_PROXY === 'true') app.set('trust proxy', 'loopback');
const server = http.createServer(app);

const PORT = parseInt(process.env.PORT || '3001', 10);

// Setup Socket.IO
export const io = new SocketIOServer(server, {
  cors: {
    origin: process.env.FRONTEND_URL || false,
    methods: ['GET', 'POST'],
  },
});
setIO(io);

io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
  if (!token) {
    return next(); // Allow anonymous connection for public tickers, but no private rooms
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as TokenPayload;
    // Conta bloqueada ou com sessões encerradas conecta só como visitante.
    const state = await accountState(decoded.userId);
    if (state && state.status !== 'BLOCKED' && (decoded.tv ?? 0) === state.tokenVersion) socket.data.user = decoded;
    next();
  } catch {
    next();
  }
});

io.on('connection', (socket) => {
  const user = socket.data.user;
  if (user) {
    const userRoom = `user_${user.userId}`;
    socket.join(userRoom);
    touchPlayerActivity({ userId: user.userId, username: user.username, action: 'Conectado no site', socketDelta: 1 });
    socket.on('presence:game', (payload: unknown) => {
      const rawGame = typeof payload === 'string' ? payload : (payload && typeof payload === 'object' ? (payload as any).game : null);
      const rawVariant = payload && typeof payload === 'object' ? (payload as any).variant : null;
      const validGame = typeof rawGame === 'string' && ['blackjack','roulette','slots','crash','plinko','mines'].includes(rawGame) ? rawGame : null;
      socket.data.game = validGame;
      touchPlayerActivity({
        userId: user.userId,
        username: user.username,
        game: validGame,
        variant: typeof rawVariant === 'string' ? rawVariant : null,
        action: validGame ? `Na mesa de ${validGame}` : 'No lobby / navegando',
      });
    });
    console.log(`[SOCKET.IO] User ${user.username} joined room ${userRoom}`);
  }

  socket.on('join_game', (gameKey) => {
    socket.join(`game_${gameKey}`);
  });

  socket.on('disconnect', () => {
    if (user) {
      touchPlayerActivity({ userId: user.userId, username: user.username, socketDelta: -1 });
    }
  });
});

// Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  cors({
    origin: process.env.FRONTEND_URL || false,
    credentials: true,
  })
);
app.use('/api/crypto-admin/cashouts/import-settlement', express.json({ limit: '512kb' }));
app.use(express.json({ limit: '32kb' }));

// Redis Rate Limiter Middleware
app.use(async (req: Request, res: Response, next: NextFunction) => {
  // Exclude health checks and internal geo locale detection
  if (req.path === '/api/health' || req.path === '/api/ready' || req.path === '/api/geo/locale') return next();

  const ip = req.ip || req.socket.remoteAddress || 'unknown-ip';
  const limiterKey = `ratelimit:${ip}:${req.path.split('/')[2] || 'api'}`;

  // Allow 180 requests per minute
  const result = await rateLimit(limiterKey, 180, 60);
  if (!result.allowed) {
    return res.status(429).json({
      error: 'Too Many Requests in the Matrix. Rate limit exceeded. Try again in a minute.',
    });
  }

  next();
});

// Health Check
app.get('/api/health', (req, res) => {
  const net = configuredNetwork();
  const activeNet = net === 'live' && !isLiveAllowedOnRequest(req.secure) ? null : net;
  res.json({
    status: 'ONLINE',
    system: 'xCyber MatriX Casino Engine',
    version: '8.2.0',
    revision: process.env.APP_REVISION || 'v8.2',
    realBetting: realBettingEnabled(),
    cryptoNetwork: activeNet,
    gameOdds,
    mxcPerXno: Number(CENTS_PER_XNO) / 100,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/ready', async (_req, res) => {
  const [database, cache] = await Promise.allSettled([
    prisma.$queryRaw`SELECT 1`,
    redis.ping(),
  ]);
  const ready = database.status === 'fulfilled' && cache.status === 'fulfilled';
  return res.status(ready ? 200 : 503).json({ status: ready ? 'READY' : 'DEGRADED' });
});

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/geo', geoRouter);
app.use('/api/wallet', walletRouter);
app.use('/api/wallet/nano', nanoRouter);
app.use('/api/crypto-admin', tempAdminRouter);
app.get('/admin.html', (_req, res) => {
  if (process.env.DISABLE_TEMP_ADMIN === 'true') {
    return res.status(404).json({ error: 'Painel temporário desabilitado.' });
  }
  res.set('Cache-Control', 'no-store');
  return res.sendFile(path.resolve(__dirname, '../../admin.html'));
});
app.get('/admin2.html', (_req, res) => {
  if (process.env.DISABLE_TEMP_ADMIN === 'true') {
    return res.status(404).json({ error: 'Painel temporário desabilitado.' });
  }
  res.set('Cache-Control', 'no-store');
  return res.sendFile(path.resolve(__dirname, '../../admin2.html'));
});
app.use(['/api/webhooks', '/api/crypto'], (_req, res) => {
  res.status(503).json({ error: 'Pagamentos estão indisponíveis durante a homologação.' });
});
app.get('/api/games/odds', (_req, res) => res.json({ active: gameOdds, specs: oddsSpecs }));
app.use('/api/games', gamesRouter);
app.use('/api/admin', adminRouter);

// Error Handling Middleware
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('[UNCAUGHT BACKEND ERROR]', err);
  res.status(500).json({
    error: 'Internal Matrix Anomaly',
    details: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// Start Server
server.listen(PORT, process.env.BIND_HOST || '0.0.0.0', () => {
  console.log(`=======================================================`);
  console.log(`⚡ xCyber MatriX Casino Server v8.2.0 is running on port ${PORT}`);
  console.log(`⚡ WebSocket Server initialized with Socket.IO`);
  console.log(`⚡ Environment: ${process.env.NODE_ENV || 'production'}`);
  console.log(`=======================================================`);
  let settlingCrash = false;
  setInterval(async () => {
    if (settlingCrash) return;
    settlingCrash = true;
    try {
      await settleDueCrashRounds();
    } catch (error) {
      console.error('[CRASH] Failed to settle due rounds:', error);
    } finally {
      settlingCrash = false;
    }
  }, 2000).unref();
  warmLiveFeedFromDb().catch((err) => {
    console.warn('[LIVE_FEED] Warmup error:', err?.message);
  });

  // Banca: abre o saldo de prêmios, devolve rodadas interrompidas e mantém as reservas em dia.
  void startBankHousekeeping();

  // E-mails: avisa como o envio está configurado e limpa códigos e textos antigos a cada seis horas.
  const mail = emailStatus();
  if (mail.transport === 'outbox') {
    console.warn('[EMAIL] Sem SMTP_HOST: os e-mails não saem do servidor, ficam só na caixa de saída do painel de gestão.');
  } else {
    console.log(`[EMAIL] Envio por SMTP em ${mail.host}:${mail.port}, remetente ${mail.from}`);
  }
  if (mail.keepBody && process.env.NODE_ENV === 'production') {
    console.warn('[EMAIL] O texto dos e-mails (com os códigos) está sendo guardado. Em operação real, defina EMAIL_KEEP_BODY=false.');
  }
  const purge = () => purgeEmailData().catch((error) => console.error('[EMAIL] Falha na limpeza:', error?.message));
  purge();
  setInterval(purge, 6 * 3600_000).unref();
});
