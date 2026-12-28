// Historic runs: super-fast-agent-browser, bench/results, Dec 23, 2026.
const runs = {
  "all": [
    {
      "name": "super-fast-agent-browser",
      "version": "0.1.0",
      "flagship": true,
      "solved": "40/40",
      "tokens_median": 30518,
      "tokens_mean": 36712,
      "calls_median": 5,
      "seconds_median": 23.7,
      "cost_mean": 0.063,
      "load_tokens": 507
    },
    {
      "name": "browser-harness",
      "version": "0.1.16",
      "flagship": false,
      "solved": "40/40",
      "tokens_median": 61612,
      "tokens_mean": 72390,
      "calls_median": 5,
      "seconds_median": 81.7,
      "cost_mean": 0.116,
      "load_tokens": 4905
    },
    {
      "name": "chrome-devtools-axi",
      "version": "0.1.46",
      "flagship": false,
      "solved": "40/40",
      "tokens_median": 87521,
      "tokens_mean": 127472,
      "calls_median": 7,
      "seconds_median": 53.9,
      "cost_mean": 0.187,
      "load_tokens": 615
    },
    {
      "name": "vercel-agent-browser",
      "version": "0.45.1",
      "flagship": false,
      "solved": "40/40",
      "tokens_median": 88023,
      "tokens_mean": 96624,
      "calls_median": 6,
      "seconds_median": 25.2,
      "cost_mean": 0.157,
      "load_tokens": 1199
    },
    {
      "name": "playwright-cli",
      "version": "0.1.27",
      "flagship": false,
      "solved": "40/40",
      "tokens_median": 92685,
      "tokens_mean": 105625,
      "calls_median": 5,
      "seconds_median": 39.8,
      "cost_mean": 0.138,
      "load_tokens": 6790
    },
    {
      "name": "playwright-mcp",
      "version": "0.0.88",
      "flagship": false,
      "solved": "40/40",
      "tokens_median": 96060,
      "tokens_mean": 123853,
      "calls_median": 19,
      "seconds_median": 23,
      "cost_mean": 0.214,
      "load_tokens": 1011
    },
    {
      "name": "chrome-devtools-mcp",
      "version": "1.17.0",
      "flagship": false,
      "solved": "40/40",
      "tokens_median": 140528,
      "tokens_mean": 174343,
      "calls_median": 16,
      "seconds_median": 28.8,
      "cost_mean": 0.241,
      "load_tokens": 1669
    }
  ],
  "unseen": [
    {
      "name": "super-fast-agent-browser",
      "version": "0.1.0",
      "flagship": true,
      "solved": "16/16",
      "tokens_median": 55415,
      "tokens_mean": 52862,
      "calls_median": 8,
      "seconds_median": 36,
      "cost_mean": 0.082,
      "load_tokens": 507
    },
    {
      "name": "browser-harness",
      "version": "0.1.16",
      "flagship": false,
      "solved": "16/16",
      "tokens_median": 100217,
      "tokens_mean": 98689,
      "calls_median": 6,
      "seconds_median": 94,
      "cost_mean": 0.15,
      "load_tokens": 4905
    },
    {
      "name": "vercel-agent-browser",
      "version": "0.45.1",
      "flagship": false,
      "solved": "16/16",
      "tokens_median": 151266,
      "tokens_mean": 137542,
      "calls_median": 8,
      "seconds_median": 33.9,
      "cost_mean": 0.197,
      "load_tokens": 1199
    },
    {
      "name": "playwright-cli",
      "version": "0.1.27",
      "flagship": false,
      "solved": "16/16",
      "tokens_median": 151785,
      "tokens_mean": 149641,
      "calls_median": 7,
      "seconds_median": 65.6,
      "cost_mean": 0.18,
      "load_tokens": 6790
    },
    {
      "name": "playwright-mcp",
      "version": "0.0.88",
      "flagship": false,
      "solved": "16/16",
      "tokens_median": 187641,
      "tokens_mean": 190971,
      "calls_median": 27,
      "seconds_median": 33.6,
      "cost_mean": 0.288,
      "load_tokens": 1011
    },
    {
      "name": "chrome-devtools-axi",
      "version": "0.1.46",
      "flagship": false,
      "solved": "16/16",
      "tokens_median": 211112,
      "tokens_mean": 189381,
      "calls_median": 11,
      "seconds_median": 81.6,
      "cost_mean": 0.245,
      "load_tokens": 615
    },
    {
      "name": "chrome-devtools-mcp",
      "version": "1.17.0",
      "flagship": false,
      "solved": "16/16",
      "tokens_median": 216479,
      "tokens_mean": 235877,
      "calls_median": 22,
      "seconds_median": 32.2,
      "cost_mean": 0.298,
      "load_tokens": 1669
    }
  ],
  "speed": [
    {
      "name": "vercel-agent-browser",
      "version": "0.45.1",
      "flagship": false,
      "latency_ms": 148,
      "fastest_ms": 134,
      "slowest_ms": 185
    },
    {
      "name": "browser-harness",
      "version": "0.1.16",
      "flagship": false,
      "latency_ms": 536,
      "fastest_ms": 523,
      "slowest_ms": 568
    },
    {
      "name": "super-fast-agent-browser",
      "version": "0.2.0",
      "flagship": true,
      "latency_ms": 644,
      "fastest_ms": 601,
      "slowest_ms": 731
    },
    {
      "name": "chrome-devtools-mcp",
      "version": "1.17.0",
      "flagship": false,
      "latency_ms": 702,
      "fastest_ms": 655,
      "slowest_ms": 719
    },
    {
      "name": "playwright-mcp",
      "version": "0.0.88",
      "flagship": false,
      "latency_ms": 1780,
      "fastest_ms": 1737,
      "slowest_ms": 1805
    },
    {
      "name": "chrome-devtools-axi",
      "version": "0.1.46",
      "flagship": false,
      "latency_ms": 3451,
      "fastest_ms": 3352,
      "slowest_ms": 3533
    },
    {
      "name": "playwright-cli",
      "version": "0.1.27",
      "flagship": false,
      "latency_ms": 4714,
      "fastest_ms": 4545,
      "slowest_ms": 5107
    }
  ]
};
