#!/usr/bin/env node
/*
  atlas_csv_fetch.js — получение последних N баров в CSV для «Атласа паттернов V3».

  Источник: Binance USD-M Futures (по умолчанию) или Bybit Linear.
  Даёт: time;open;high;low;close;volume;delta;oi

  Дельта = объём покупок по рынку − объём продаж по рынку (taker buy − taker sell),
  берётся из поля takerBuyBaseVolume свечи. Это точная дельта, а не приближение по цвету свечи.

  Примеры:
    node atlas_csv_fetch.js
    node atlas_csv_fetch.js --symbol=ETHUSDT --interval=15m --limit=48
    node atlas_csv_fetch.js --symbol=BTCUSDT --interval=1h --limit=96 --oi=false
    node atlas_csv_fetch.js --exchange=bybit --symbol=ETHUSDT --interval=5m
    node atlas_csv_fetch.js --utc --out=my.csv
    node atlas_csv_fetch.js --excel          (BOM + запятая как десятичный разделитель)

  Требуется Node.js 18+ (встроенный fetch). Внешних зависимостей нет.
*/

const fs = require('fs');
const path = require('path');

const cfg = {
  exchange: 'binance',   // binance | bybit
  market: 'futures',     // futures | spot (только binance; у spot нет дельты)
  symbol: 'BTCUSDT',
  interval: '5m',
  limit: 48,
  oi: true,
  live: false,           // true — включить ещё не закрытую свечу
  utc: false,            // true — время в UTC, иначе локальное
  excel: false,          // true — BOM и запятая вместо точки
  out: ''
};

for (const arg of process.argv.slice(2)) {
  const m = arg.match(/^--([^=]+)(?:=(.*))?$/);
  if (!m) continue;
  const k = m[1].toLowerCase();
  const v = m[2] == null ? 'true' : m[2];
  if (k === 'oi' || k === 'live' || k === 'utc' || k === 'excel') cfg[k] = !/^(0|false|no|off)$/i.test(v);
  else if (k === 'limit') cfg.limit = Math.max(1, Math.min(4000, parseInt(v, 10) || 48));
  else if (k in cfg) cfg[k] = String(v);
}

const BINANCE_HOSTS = ['https://fapi.binance.com', 'https://fapi1.binance.com', 'https://fapi2.binance.com'];
const BYBIT = 'https://api.bybit.com';

const BINANCE_INTERVALS = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M']);
const OI_PERIODS = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '2h': '2h', '4h': '4h', '6h': '6h', '12h': '12h', '1d': '1d' };
const BYBIT_INTERVALS = { '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720', '1d': 'D', '1w': 'W', '1M': 'M' };
const BYBIT_OI = { '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1d': '1d' };

function fail(msg) {
  console.error('\nОшибка: ' + msg + '\n');
  process.exit(1);
}

async function getJSON(url, tries) {
  let lastErr = null;
  for (let i = 0; i < (tries || 1); i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'atlas-csv-fetch/1.0' } });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + r.statusText);
      return await r.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('network');
}

function pad(n) { return String(n).padStart(2, '0'); }

function fmtTime(ms, utc) {
  const d = new Date(ms);
  const Y = utc ? d.getUTCFullYear() : d.getFullYear();
  const M = (utc ? d.getUTCMonth() : d.getMonth()) + 1;
  const D = utc ? d.getUTCDate() : d.getDate();
  const h = utc ? d.getUTCHours() : d.getHours();
  const mi = utc ? d.getUTCMinutes() : d.getMinutes();
  return Y + '-' + pad(M) + '-' + pad(D) + ' ' + pad(h) + ':' + pad(mi);
}

function trimNum(v, digits) {
  if (v == null || v === '' || !isFinite(Number(v))) return '';
  let n = Number(v);
  if (digits != null) n = Number(n.toFixed(digits));
  return String(n);
}

function csvNum(v) {
  const t = String(v == null ? '' : v);
  return cfg.excel ? t.replace('.', ',') : t;
}

async function fetchBinance() {
  if (cfg.market !== 'futures') {
    fail('Для дельты нужен рынок фьючерсов Binance (--market=futures). На spot в свечах нет разделения покупок/продаж.');
  }
  if (!BINANCE_INTERVALS.has(cfg.interval)) {
    fail('Неизвестный интервал "' + cfg.interval + '". Допустимо: ' + [...BINANCE_INTERVALS].join(', '));
  }
  const want = cfg.limit + (cfg.live ? 0 : 1);
  let raw = null;
  let lastErr = null;
  for (const host of BINANCE_HOSTS) {
    try {
      raw = await getJSON(host + '/fapi/v1/klines?symbol=' + encodeURIComponent(cfg.symbol) +
        '&interval=' + encodeURIComponent(cfg.interval) + '&limit=' + want);
      break;
    } catch (e) { lastErr = e; }
  }
  if (!raw) fail('Binance недоступен: ' + (lastErr && lastErr.message));
  if (!Array.isArray(raw) || !raw.length) fail('Binance вернул пустой ответ. Проверьте символ.');

  const now = Date.now();
  let rows = raw
    .filter(k => cfg.live || Number(k[6]) <= now)
    .map(k => {
      const volume = Number(k[5]);
      const takerBuy = Number(k[9]);
      return {
        start: Number(k[0]),
        t: fmtTime(Number(k[0]), cfg.utc),
        o: trimNum(k[1]),
        h: trimNum(k[2]),
        l: trimNum(k[3]),
        c: trimNum(k[4]),
        v: trimNum(volume, 6),
        d: trimNum(2 * takerBuy - volume, 4),
        oi: ''
      };
    });

  rows = rows.slice(-cfg.limit);
  if (!rows.length) fail('После отбрасывания незакрытой свечи не осталось данных.');

  if (cfg.oi) {
    const period = OI_PERIODS[cfg.interval];
    if (!period) {
      console.warn('OI: для интервала ' + cfg.interval + ' история открытого интереса недоступна, колонка останется пустой.');
    } else {
      try {
        let oi = null, oiErr = null;
        for (const host of BINANCE_HOSTS) {
          try {
            oi = await getJSON(host + '/futures/data/openInterestHist?symbol=' + encodeURIComponent(cfg.symbol) +
              '&period=' + period + '&limit=500');
            break;
          } catch (e) { oiErr = e; }
        }
        if (Array.isArray(oi)) {
          const map = new Map();
          oi.forEach(x => map.set(Number(x.timestamp), Number(x.sumOpenInterest)));
          let filled = 0;
          rows.forEach(r => {
            const v = map.get(r.start);
            if (v != null && isFinite(v)) { r.oi = trimNum(v, 3); filled++; }
          });
          if (!filled) console.warn('OI: история есть, но не совпала по времени со свечами.');
        } else {
          console.warn('OI: не удалось получить (' + (oiErr && oiErr.message) + ').');
        }
      } catch (e) {
        console.warn('OI: ' + e.message);
      }
    }
  }
  return rows;
}

async function fetchBybit() {
  const bi = BYBIT_INTERVALS[cfg.interval];
  if (!bi) fail('Неизвестный интервал "' + cfg.interval + '". Допустимо: ' + Object.keys(BYBIT_INTERVALS).join(', '));
  const j = await getJSON(BYBIT + '/v5/market/kline?category=linear&symbol=' + encodeURIComponent(cfg.symbol) +
    '&interval=' + bi + '&limit=' + Math.min(1000, cfg.limit + (cfg.live ? 0 : 1)));
  if (!j || j.retCode !== 0) fail('Bybit: ' + ((j && j.retMsg) || 'нет ответа'));
  const list = (j.result && j.result.list) || [];
  if (!list.length) fail('Bybit вернул пустой ответ. Проверьте символ.');

  const msPer = intervalMs(cfg.interval);
  const now = Date.now();
  let rows = list
    .map(k => ({
      start: Number(k[0]),
      t: fmtTime(Number(k[0]), cfg.utc),
      o: trimNum(k[1]), h: trimNum(k[2]), l: trimNum(k[3]), c: trimNum(k[4]),
      v: trimNum(k[5], 6), d: '', oi: ''
    }))
    .filter(r => cfg.live || (r.start + msPer) <= now)
    .sort((a, b) => a.start - b.start)
    .slice(-cfg.limit);

  if (!rows.length) fail('После отбрасывания незакрытой свечи не осталось данных.');

  if (cfg.oi) {
    const iv = BYBIT_OI[cfg.interval];
    if (!iv) {
      console.warn('OI: для интервала ' + cfg.interval + ' история OI на Bybit недоступна.');
    } else {
      try {
        const o = await getJSON(BYBIT + '/v5/market/open-interest?category=linear&symbol=' + encodeURIComponent(cfg.symbol) +
          '&intervalTime=' + iv + '&limit=200');
        const list2 = (o && o.retCode === 0 && o.result && o.result.list) || [];
        const map = new Map();
        list2.forEach(x => map.set(Number(x.timestamp), Number(x.openInterest)));
        rows.forEach(r => {
          const v = map.get(r.start);
          if (v != null && isFinite(v)) r.oi = trimNum(v, 3);
        });
      } catch (e) { console.warn('OI: ' + e.message); }
    }
  }
  return rows;
}

function intervalMs(iv) {
  const m = String(iv).match(/^(\d+)([mhdwM])$/);
  if (!m) return 0;
  const n = Number(m[1]);
  return n * ({ m: 60000, h: 3600000, d: 86400000, w: 604800000, M: 2592000000 }[m[2]] || 0);
}

(async () => {
  const source = cfg.exchange.toLowerCase();
  if (source !== 'binance' && source !== 'bybit') fail('Неизвестная биржа "' + cfg.exchange + '". Есть binance и bybit.');
  if (source === 'bybit') cfg.market = 'futures';

  console.log('Источник: ' + source + (source === 'binance' ? ' ' + cfg.market : ' linear') +
    ' · ' + cfg.symbol + ' · ' + cfg.interval + ' · ' + cfg.limit + ' бар(ов)' + (cfg.live ? ' (с текущей)' : ' (только закрытые)'));

  const rows = source === 'bybit' ? await fetchBybit() : await fetchBinance();

  const delim = ';';
  const head = ['time', 'open', 'high', 'low', 'close', 'volume', 'delta', 'oi'].join(delim);
  const lines = [head];
  rows.forEach(r => {
    lines.push([r.t, csvNum(r.o), csvNum(r.h), csvNum(r.l), csvNum(r.c), csvNum(r.v), csvNum(r.d), csvNum(r.oi)].join(delim));
  });

  const bom = cfg.excel ? '\uFEFF' : '';
  const body = bom + lines.join('\r\n') + '\r\n';
  const out = cfg.out || path.join(process.cwd(),
    'atlas_' + cfg.symbol.replace(/[^\w.-]+/g, '_') + '_' + cfg.interval + '_' + rows.length + '.csv');
  fs.writeFileSync(out, body, 'utf8');

  const first = rows[0], last = rows[rows.length - 1];
  const hasDelta = rows.some(r => r.d !== '');
  const hasOi = rows.some(r => r.oi !== '');
  let deltaSum = 0;
  rows.forEach(r => { if (r.d !== '') deltaSum += Number(r.d); });
  const oiChange = hasOi ? Number(rows[rows.length - 1].oi) - Number(rows[0].oi) : null;

  console.log('Бары: ' + rows.length + ' · ' + first.t + ' → ' + last.t);
  console.log('Цена: ' + first.o + ' → ' + last.c);
  console.log('Дельта: ' + (hasDelta ? (deltaSum >= 0 ? '+' : '') + trimNum(deltaSum, 2) + ' (сумма за период)' : 'нет'));
  console.log('OI: ' + (hasOi ? (oiChange >= 0 ? '+' : '') + trimNum(oiChange, 3) + ' (изменение)' : 'нет'));
  console.log('Файл: ' + out);
  console.log('Дальше: откройте «Атлас» → вкладка «Данные» → выберите файл (лимит поставьте ' + rows.length + ').');

  if (!hasDelta) {
    console.log('\nПримечание: у Bybit в свечах нет разделения на покупки/продажи по рынку, поэтому колонка delta пустая.');
    console.log('Если нужна дельта — используйте Binance: node atlas_csv_fetch.js --symbol=' + cfg.symbol + ' --interval=' + cfg.interval);
  }
})().catch(e => fail(e && e.message ? e.message : String(e)));
