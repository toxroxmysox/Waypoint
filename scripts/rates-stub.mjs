#!/usr/bin/env node
// Stand-in for the public exchange-rate service (#603), so no test calls the
// network. Started by backend-harnesses.sh and e2e-clean-pb.sh, which point
// PocketBase at it through WAYPOINT_RATES_URL.
//
//   node scripts/rates-stub.mjs <port> <pid>   exits when process <pid> does
//
// ZZZ is an unknown currency (422). XAF has no rows for any date: no estimate,
// but no outage either, so browser specs use it (an outage pauses every rate for
// a minute, which would break a spec running alongside). XOF is down (503) until a test sets it:
//   POST /set?currency=XOF&rate=0.0018     (no rate = down again)
import { createServer } from 'node:http';

const [port, watchPid] = process.argv.slice(2).map(Number);
const rates = { MXN: 0.05, JPY: 0.0067, KES: 0.0077, XAF: 0, XOF: null };

const server = createServer((req, res) => {
	const url = new URL(req.url, 'http://stub');
	const send = (status, body) => {
		res.writeHead(status, { 'Content-Type': 'application/json' });
		res.end(JSON.stringify(body));
	};
	if (req.method === 'POST' && url.pathname === '/set') {
		rates[url.searchParams.get('currency')] = Number(url.searchParams.get('rate')) || null;
		return send(200, rates);
	}
	const base = url.searchParams.get('base');
	if (!(base in rates)) return send(422, { status: 422, message: `invalid currency: ${base}` });
	if (rates[base] === null) return send(503, { status: 503, message: 'down' });
	if (rates[base] === 0) return send(200, []);
	send(200, [{ date: url.searchParams.get('to'), base, quote: 'USD', rate: rates[base] }]);
});

// The previous run's stub can still be leaving.
let tries = 0;
server.on('error', (err) => {
	if (err.code !== 'EADDRINUSE' || ++tries > 20) throw err;
	setTimeout(() => server.listen(port, '127.0.0.1'), 250);
});
server.listen(port, '127.0.0.1');

setInterval(() => {
	try {
		process.kill(watchPid, 0);
	} catch {
		process.exit(0);
	}
}, 250);
