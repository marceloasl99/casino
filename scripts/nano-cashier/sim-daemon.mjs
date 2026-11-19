import { startMock, addressFor } from './mock-nano.mjs';

const port = Number(process.env.NANO_SIM_PORT || 18080);
const server = await startMock(port);
console.log(`[NANO-SIM] Mock RPC Nano rodando em http://127.0.0.1:${port} (faucet=${addressFor(0)})`);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
