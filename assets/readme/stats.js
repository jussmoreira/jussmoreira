/* Genera assets/readme/stats-{light,dark}.svg usando la API GraphQL de GitHub.
 * Incluye contribuciones en repositorios privados si STATS_TOKEN tiene scopes `repo` y `read:user`.
 *
 * Uso: STATS_TOKEN=ghp_... node assets/readme/stats.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const FRONT = path.join(ROOT, "frontend");
const OUT = __dirname;
const GITHUB_USER = "jussmoreira";
const TOKEN = process.env.STATS_TOKEN || process.env.GITHUB_TOKEN;

if (!TOKEN) {
  console.error("Falta STATS_TOKEN en las variables de entorno.");
  process.exit(1);
}

/* ---------- Colores del portafolio (tokens HSL de index.css) ---------- */
const css = fs.readFileSync(path.join(FRONT, "src/index.css"), "utf8");
const block = (selector) => {
  const start = css.indexOf(`${selector} {`);
  return css.slice(start, css.indexOf("}", start));
};
function hsl(h, s, l) {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return "#" + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}
const tokens = (text) =>
  Object.fromEntries(
    [...text.matchAll(/--([\w-]+):\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/g)].map((m) => [m[1], hsl(+m[2], +m[3], +m[4])]),
  );
const lightTokens = tokens(block(":root"));
const THEMES = {
  light: lightTokens,
  dark: { ...lightTokens, ...tokens(block(".dark")) },
};
const palette = (t) => ({
  bg: t.background,
  fg: t.foreground,
  muted: t["muted-foreground"],
  accent: t.accent,
});

/* ---------- Consulta GraphQL a GitHub ---------- */
async function graphql(query, variables = {}) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "jussmoreira-readme-stats",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(JSON.stringify(json.errors || json));
  }
  return json.data;
}

async function fetchStats() {
  const base = await graphql(
    `query($login: String!) {
      user(login: $login) {
        name
        createdAt
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
          totalCount
          nodes { stargazerCount }
        }
        repositoriesContributedTo(first: 1, contributionTypes: [COMMIT, PULL_REQUEST, ISSUE], includeUserRepositories: true) {
          totalCount
        }
      }
    }`,
    { login: GITHUB_USER },
  );

  const user = base.user;
  const startYear = new Date(user.createdAt).getUTCFullYear();
  const currentYear = new Date().getUTCFullYear();

  let commits = 0;
  let prs = 0;
  let issues = 0;
  let reviews = 0;
  let contributions = 0;

  for (let year = startYear; year <= currentYear; year++) {
    const data = await graphql(
      `query($login: String!, $from: DateTime!, $to: DateTime!) {
        user(login: $login) {
          contributionsCollection(from: $from, to: $to) {
            totalCommitContributions
            restrictedContributionsCount
            totalPullRequestContributions
            totalIssueContributions
            totalPullRequestReviewContributions
            contributionCalendar { totalContributions }
          }
        }
      }`,
      {
        login: GITHUB_USER,
        from: `${year}-01-01T00:00:00Z`,
        to: `${year}-12-31T23:59:59Z`,
      },
    );
    const col = data.user.contributionsCollection;
    commits += col.totalCommitContributions + col.restrictedContributionsCount;
    prs += col.totalPullRequestContributions;
    issues += col.totalIssueContributions;
    reviews += col.totalPullRequestReviewContributions;
    contributions += col.contributionCalendar.totalContributions;
  }

  const stars = user.repositories.nodes.reduce((sum, r) => sum + r.stargazerCount, 0);

  return {
    name: user.name || GITHUB_USER,
    stars,
    commits,
    prs,
    issues,
    reviews,
    followers: user.followers.totalCount,
    repos: user.repositories.totalCount,
    contributedTo: user.repositoriesContributedTo.totalCount,
    contributions,
  };
}

/* ---------- Cálculo de Rank (fórmula estándar de github-readme-stats) ---------- */
function calculateRank({ commits, prs, issues, reviews, stars, followers }) {
  const expCdf = (x) => 1 - 2 ** -x;
  const logCdf = (x) => x / (1 + x);
  const totalWeight = 2 + 3 + 1 + 1 + 4 + 1;
  const score =
    (2 * expCdf(commits / 1000) +
      3 * expCdf(prs / 50) +
      1 * expCdf(issues / 25) +
      1 * expCdf(reviews / 2) +
      4 * logCdf(stars / 50) +
      1 * logCdf(followers / 10)) /
    totalWeight;
  const percentile = (1 - score) * 100;
  const levels = [
    [1, "S+"], [12.5, "S"], [25, "A+"], [37.5, "A"], [50, "A-"],
    [62.5, "B+"], [75, "B"], [87.5, "B-"], [100, "C+"],
  ];
  const level = (levels.find(([max]) => percentile <= max) || [100, "C"])[1];
  return { level, progress: Math.max(0.08, Math.min(1, 1 - percentile / 100)) };
}

/* ---------- Generación de SVG (495x195, igual proporción que Streak Stats) ---------- */
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (n) => Number(n).toLocaleString("en-US");

function renderSvg(data, c) {
  const rank = calculateRank(data);
  const r = 36;
  const circ = +(2 * Math.PI * r).toFixed(2);
  const dashOffset = +(circ * (1 - rank.progress)).toFixed(2);

  const rows = [
    { label: "Total Commits (incl. private)", value: fmt(data.commits) },
    { label: "Total Pull Requests", value: fmt(data.prs) },
    { label: "Total Issues", value: fmt(data.issues) },
    { label: "Repositories Owned", value: fmt(data.repos) },
    { label: "Contributed to (repos)", value: fmt(data.contributedTo) },
  ];

  const rowsSvg = rows
    .map((row, i) => {
      const y = 76 + i * 25;
      return `
  <circle cx="30" cy="${y - 4}" r="3" fill="${c.accent}"/>
  <text x="42" y="${y}" class="label" fill="${c.muted}">${esc(row.label)}</text>
  <text x="352" y="${y}" text-anchor="end" class="value" fill="${c.fg}">${esc(row.value)}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 495 195" width="495" height="195" role="img" aria-label="${esc(data.name)} GitHub Stats">
  <style>
    .title { font: 700 16px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .sub { font: 400 11px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .label { font: 400 12px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .value { font: 700 12.5px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .rank { font: 800 22px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  </style>
  <rect width="495" height="195" rx="2" fill="${c.bg}"/>
  <text x="26" y="38" class="title" fill="${c.accent}">${esc(data.name)}'s GitHub Stats</text>
  <text x="467" y="38" text-anchor="end" class="sub" fill="${c.muted}">public + private</text>
  <line x1="26" y1="50" x2="467" y2="50" stroke="${c.muted}" stroke-opacity="0.25" stroke-width="1"/>${rowsSvg}
  <g transform="translate(421, 120)">
    <circle r="${r}" fill="none" stroke="${c.accent}" stroke-opacity="0.2" stroke-width="6"/>
    <circle r="${r}" fill="none" stroke="${c.accent}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${dashOffset}" transform="rotate(-90)"/>
    <text y="8" text-anchor="middle" class="rank" fill="${c.fg}">${esc(rank.level)}</text>
  </g>
</svg>`;
}

(async () => {
  const data = await fetchStats();
  for (const [mode, t] of Object.entries(THEMES)) {
    fs.writeFileSync(path.join(OUT, `stats-${mode}.svg`), renderSvg(data, palette(t)));
  }
  console.log(`stats-{light,dark}.svg generados: ${data.commits} commits, ${data.prs} PRs, ${data.issues} issues, ${data.repos} repos, ${data.stars} stars`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
