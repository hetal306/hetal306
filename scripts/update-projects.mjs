// Rewrites the "Currently working on" line and the featured projects in README.md from the live repositories.
// Usage: GITHUB_TOKEN=... node scripts/update-projects.mjs <github-user>
//
// Shown: public repositories with an About description, most recently pushed first. Forks and archived
// repositories are left out, and so is a repository without a description, until it has one.
// Card text = the About description, badges = the topics, picture = assets/cover.png in that repository.

import { readFile, writeFile } from 'node:fs/promises';

const MAX_PROJECTS = 6;
const MAX_TOPICS = 8;

const user = process.argv[2];
const token = process.env.GITHUB_TOKEN;
if (!user || !token) {
  throw new Error('Usage: GITHUB_TOKEN=... node scripts/update-projects.mjs <github-user>');
}

const github = (path) =>
  fetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${token}` } });

const escapeHtml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

async function listProjects() {
  const response = await github(`/users/${user}/repos?type=owner&sort=pushed&per_page=100`);
  if (!response.ok) {
    throw new Error(`Could not list repositories: HTTP ${response.status}`);
  }
  return (await response.json())
    .filter((repo) => !repo.fork && !repo.archived && repo.description && repo.name !== user)
    .slice(0, MAX_PROJECTS);
}

async function coverUrl(repo) {
  const response = await github(`/repos/${repo.full_name}/contents/assets/cover.png`);
  if (response.ok) {
    return `https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/assets/cover.png`;
  }
  if (response.status === 404) {
    return `https://opengraph.githubassets.com/1/${repo.full_name}`; // GitHub's own preview picture
  }
  throw new Error(`Could not check the cover of ${repo.name}: HTTP ${response.status}`);
}

function badge(label, color) {
  const text = encodeURIComponent(label.replaceAll('-', '--').replaceAll('_', '__'));
  return `<img alt="${escapeHtml(label)}" src="https://img.shields.io/badge/${text}-${color}?style=flat-square">`;
}

async function card(repo) {
  const badges = [
    ...(repo.language ? [badge(repo.language, '0969DA')] : []),
    ...repo.topics
      .filter((topic) => topic !== repo.language?.toLowerCase())
      .slice(0, MAX_TOPICS)
      .map((topic) => badge(topic, '59636E')),
  ];
  const links = [
    ...(repo.homepage ? [`<a href="${escapeHtml(repo.homepage)}">Demo</a>`] : []),
    `<a href="${repo.html_url}">Code</a>`,
  ];
  return `    <td width="50%" valign="top" align="center">
      <a href="${repo.html_url}"><img alt="Preview of ${repo.name}" src="${await coverUrl(repo)}"></a>
      <h3>${repo.name}</h3>
      <p>${escapeHtml(repo.description)}</p>
      <p>
        ${badges.join('\n        ')}
      </p>
      <p><img alt="Last commit" src="https://img.shields.io/github/last-commit/${repo.full_name}?style=flat-square&color=59636E"></p>
      <p>${links.join(' · ')}</p>
    </td>`;
}

function replaceSection(readme, name, content) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const from = readme.indexOf(start);
  const to = readme.indexOf(end);
  if (from < 0 || to < from) {
    throw new Error(`README.md has no ${start} ... ${end} section`);
  }
  return readme.slice(0, from + start.length) + content + readme.slice(to);
}

const projects = await listProjects();
if (projects.length === 0) {
  throw new Error('No project to show: every repository is a fork, archived or has no description');
}

const cards = await Promise.all(projects.map(card));
const rows = [];
for (let i = 0; i < cards.length; i += 2) {
  rows.push(`  <tr>\n${cards.slice(i, i + 2).join('\n')}\n  </tr>`);
}
const latest = projects[0];

let readme = await readFile('README.md', 'utf8');
readme = replaceSection(readme, 'current', `<a href="${latest.html_url}">${latest.name}</a>`);
readme = replaceSection(readme, 'projects', `\n<table align="center">\n${rows.join('\n')}\n</table>\n`);
await writeFile('README.md', readme);
console.log(`Projects shown: ${projects.map((repo) => repo.name).join(', ')}`);
