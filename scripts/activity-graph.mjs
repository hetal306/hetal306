// Draws the contribution activity graph (last 90 days) as two static SVGs, light and dark.
// Usage: GITHUB_TOKEN=... node scripts/activity-graph.mjs <github-user>

import { mkdir, writeFile } from 'node:fs/promises';

const DAYS = 90;
const WIDTH = 850;
const HEIGHT = 240;
const PLOT = { left: 48, right: 826, top: 64, bottom: 200 };

const THEMES = {
  light: { background: '#ffffff', border: '#d1d9e0', grid: '#e6eaef', text: '#1f2328', muted: '#59636e', line: '#0969da' },
  dark: { background: '#0d1117', border: '#3d444d', grid: '#21262d', text: '#f0f6fc', muted: '#9198a1', line: '#4493f8' },
};

async function fetchDays(user, token) {
  const to = new Date();
  const from = new Date(to.getTime() - (DAYS - 1) * 24 * 60 * 60 * 1000);
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query ($user: String!, $from: DateTime!, $to: DateTime!) {
        user(login: $user) {
          contributionsCollection(from: $from, to: $to) {
            contributionCalendar { weeks { contributionDays { date contributionCount } } }
          }
        }
      }`,
      variables: { user, from: from.toISOString(), to: to.toISOString() },
    }),
  });
  const body = await response.json();
  // Stop here on any error, so the workflow keeps the last good graph instead of committing an empty one.
  if (!response.ok || body.errors || !body.data?.user) {
    throw new Error(`GitHub API error (HTTP ${response.status}): ${JSON.stringify(body.errors ?? body)}`);
  }
  return body.data.user.contributionsCollection.contributionCalendar.weeks
    .flatMap((week) => week.contributionDays)
    .slice(-DAYS);
}

// Whole-number axis steps: contributions can't be fractions.
function axisStep(max) {
  for (let size = 1; ; size *= 10) {
    for (const factor of [1, 2, 5]) {
      if (max / (factor * size) <= 4) return factor * size;
    }
  }
}

const formatDay = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function render(days, theme) {
  const total = days.reduce((sum, day) => sum + day.contributionCount, 0);
  const max = Math.max(...days.map((day) => day.contributionCount));
  const step = axisStep(Math.max(max, 1));
  const top = Math.max(step, Math.ceil(max / step) * step);

  const x = (index) => PLOT.left + (index * (PLOT.right - PLOT.left)) / (days.length - 1);
  const y = (count) => PLOT.bottom - (count * (PLOT.bottom - PLOT.top)) / top;

  const points = days.map((day, i) => `${x(i).toFixed(1)},${y(day.contributionCount).toFixed(1)}`);
  const area = `M${PLOT.left},${PLOT.bottom} L${points.join(' L')} L${PLOT.right},${PLOT.bottom} Z`;

  const gridLines = [];
  for (let value = 0; value <= top; value += step) {
    gridLines.push(
      `<line x1="${PLOT.left}" x2="${PLOT.right}" y1="${y(value)}" y2="${y(value)}" stroke="${theme.grid}"/>`,
      `<text x="${PLOT.left - 10}" y="${y(value) + 4}" text-anchor="end" class="axis">${value}</text>`,
    );
  }

  const dayLabels = [0, 1, 2, 3].map((part) => {
    const index = Math.round((part * (days.length - 1)) / 3);
    const anchor = part === 0 ? 'start' : part === 3 ? 'end' : 'middle';
    return `<text x="${x(index).toFixed(1)}" y="${PLOT.bottom + 22}" text-anchor="${anchor}" class="axis">${formatDay(days[index].date)}</text>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">
<title id="title">${total} GitHub contributions in the last ${days.length} days, at most ${max} in one day</title>
<style>
text { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; }
.heading { font-size: 16px; font-weight: 600; fill: ${theme.text}; }
.axis { font-size: 12px; fill: ${theme.muted}; }
</style>
<rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6" fill="${theme.background}" stroke="${theme.border}"/>
<text x="24" y="34" class="heading">Contributions per day</text>
<text x="${PLOT.right}" y="34" text-anchor="end" class="axis">${total} in the last ${days.length} days</text>
${gridLines.join('\n')}
<path d="${area}" fill="${theme.line}" fill-opacity="0.1"/>
<polyline points="${points.join(' ')}" fill="none" stroke="${theme.line}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
${dayLabels.join('\n')}
</svg>
`;
}

const user = process.argv[2];
const token = process.env.GITHUB_TOKEN;
if (!user || !token) {
  throw new Error('Usage: GITHUB_TOKEN=... node scripts/activity-graph.mjs <github-user>');
}

const days = await fetchDays(user, token);
await mkdir('profile', { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  await writeFile(`profile/activity-${name}.svg`, render(days, theme));
}
console.log(`Wrote profile/activity-light.svg and profile/activity-dark.svg (${days.length} days)`);
