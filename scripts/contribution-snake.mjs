// Generate the profile animation with Node 22+. No browser or external packages required.
import { writeFile } from 'node:fs/promises';

const owner = 'IsKenKenYa';
const pitch = 13.5;
const stepMs = 66;
const palette = ['#303458', '#6865c5', '#a58cff', '#6ecff7', '#77f5d1'];

async function calendar() {
  // Match what visitors see. The Actions token can see a slightly different
  // calendar, so use the API only if the public page or its markup changes.
  try {
    const page = await fetch(`https://github.com/users/${owner}/contributions`, {
      signal: AbortSignal.timeout(30000),
    });
    if (!page.ok) throw new Error(`Calendar HTTP ${page.status}`);
    const html = await page.text();
    const days = Array.from(html.matchAll(/<td\b[^>]*data-date="([\d-]+)"[^>]*data-level="(\d)"/g),
      ([, date, level]) => ({ date, level: Number(level) }));
    return grid(days);
  } catch (error) {
    if (!process.env.GITHUB_TOKEN) throw error;
    console.warn('Falling back to the GitHub API:', error.message);
  }

  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar { weeks { contributionDays { date contributionLevel } } }
      }
    }
  }`;
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: owner } }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`GraphQL HTTP ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(errors[0].message);
  const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  return grid(data.user.contributionsCollection.contributionCalendar.weeks.flatMap(week =>
    week.contributionDays.map(day => ({ date: day.date, level: levels.indexOf(day.contributionLevel) }))));
}

function grid(days) {
  days.sort((a, b) => a.date.localeCompare(b.date));
  // A leap-year range can touch a 54th week by one day.
  if (days.length === 366 && new Date(days[0].date).getUTCDay() === 6) days.shift();
  const first = new Date(days[0]?.date).getUTCDay();
  const weeks = Math.ceil((first + days.length) / 7);
  if (days.length < 360 || weeks !== 53) throw new Error('Unexpected calendar length');
  const months = [];
  const cells = days.map(({ date, level }, i) => {
    if (!palette[level] || Date.parse(date) !== Date.parse(days[0].date) + i * 86400000) {
      throw new Error('Invalid or incomplete contribution calendar');
    }
    const x = Math.floor((first + i) / 7);
    const y = (first + i) % 7;
    if (date.endsWith('-01') && x < weeks - 1) months.push({ x, month: Number(date.slice(5, 7)) });
    return { x, y, level };
  });
  return { weeks, months, cells };
}

// Sweep one month at a time. Turn early at empty edges, leaving every lit day
// on the route. The separate eighth lane takes the snake back without a cut.
function route({ cells, months, weeks }) {
  const boundaries = [0, ...months.map(m => m.x).filter(x => x >= 2 && x <= weeks - 2), weeks];
  const path = [{ x: 0, y: 7, step: 0 }];
  function to(x, y) {
    const last = path.at(-1);
    const distance = Math.abs(last.x - x) + Math.abs(last.y - y);
    if (distance) path.push({ x, y, step: last.step + distance });
  }
  let up = true;
  for (let i = 1; i < boundaries.length; i++) {
    const left = boundaries[i - 1];
    const right = boundaries[i] - 1;
    const mid = Math.floor((left + right) / 2);
    const food = cells.filter(c => c.level && c.x >= left && c.x <= right);
    to(left, up ? 6 : 0);
    for (let j = 0; j < 6; j++) {
      const y = up ? 6 - j : j;
      const next = up ? y - 1 : y + 1;
      const columns = food.filter(c => c.y === y || c.y === next).map(c => c.x);
      const turn = j % 2 ? Math.min(mid, ...columns) : Math.max(mid + 1, ...columns);
      to(turn, y);
      to(turn, next);
    }
    to(right, up ? 0 : 6);
    up = !up;
  }
  if (path.at(-1).y === 0) to(weeks, 0);
  to(path.at(-1).x, 7);
  to(0, 7);
  return path;
}

function animate(path) {
  const steps = path.at(-1).step;
  const length = steps * pitch;
  const pct = n => (n * 100 / steps).toFixed(4) + '%';
  const turns = path.map(({ x, y, step }) =>
    `${pct(step)}{transform:translate(${x * pitch}px,${y * pitch}px)}`);
  const facing = path.slice(0, -1).map(({ x, y, step }, i) => {
    const next = path[i + 1];
    const angle = next.x === x ? (next.y > y ? 90 : -90) : (next.x > x ? 0 : 180);
    return `${pct(step)}{transform:rotate(${angle}deg)}`;
  });

  // The moving stroke hides only the cells already reached by the head.
  // A second white layer reveals the calendar again during the return trip.
  return `<mask id="remaining" maskUnits="userSpaceOnUse" x="-8" y="-8" width="720" height="98">
      <rect x="-8" y="-8" width="720" height="98" fill="white"/>
      <path id="trail" d="M${path.map(p => `${p.x * pitch} ${p.y * pitch}`).join('L')}" fill="none" stroke="black"
            stroke-width="13" stroke-linecap="square" stroke-dasharray="${length}" stroke-dashoffset="${length}"/>
      <rect id="refill" x="710" y="-8" width="720" height="98" fill="white"/>
    </mask>
    <style>
      @media (prefers-reduced-motion: no-preference) {
        .snake, #face, #trail, #refill { animation: travel ${steps * stepMs}ms linear infinite }
        #face { animation-name: face; animation-timing-function: step-end }
        #trail { animation-name: eat }
        #refill { animation-name: restore }
      }
      @keyframes travel {
        ${turns.join('\n        ')}
      }
      @keyframes face {
        ${facing.join('\n        ')}
        100%{transform:rotate(-90deg)}
      }
      @keyframes eat { from { stroke-dashoffset:${length} } to { stroke-dashoffset:0 } }
      @keyframes restore {
        0%,${pct(path.at(-2).step + 3)} { transform:translateX(0) }
        100% { transform:translateX(-720px) }
      }
    </style>`;
}

function snake() {
  const colors = ['#fff19b', '#ffdb7c', '#ffcb72', '#ffbb73', '#ffac79', '#ff9c80', '#ff8b88', '#fd8399', '#eb7fa9'];
  return colors.map((color, i) => {
    const size = i ? 13 - Math.max(0, i - 3) : 15;
    const face = `<g id="face" transform="rotate(-90)">
        <path fill="#ff8c86" d="M7-1h4v-1h2v1h-1v2h1v1h-2V1H7z"/>
        <path fill="#241939" d="M1-5h3v3H1zM1 2h3v3H1z"/>
      </g>`;
    return `<g class="snake" transform="translate(${pitch * i} ${7 * pitch})" style="animation-delay:${stepMs * i}ms">
      <rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" rx="3" fill="${color}"/>
      ${i ? '' : face}</g>`;
  }).reverse().join('\n    ');
}

function draw(board) {
  const { cells, months } = board;
  const food = cells.filter(c => c.level);
  const path = route(board);
  const labels = months.map(({ x, month }) =>
    `<text x="${pitch * x}" y="-14">${month}月</text>`);
  const dots = food.map(c =>
    `<use href="#dot" x="${pitch * c.x}" y="${pitch * c.y}" fill="${palette[c.level]}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="764" height="204" viewBox="0 0 764 204" role="img" aria-labelledby="title">
  <title id="title">近一年有 ${food.length} 天在 GitHub 上贡献。像素蛇沿着贡献格前进，回程时日历重新亮起。</title>
  <!-- Generated by scripts/contribution-snake.mjs -->
  <defs>
    <linearGradient id="sky" x1="0" y1="1" x2="1" y2="0">
      <stop stop-color="#151731"/><stop offset=".47" stop-color="#202044"/><stop offset="1" stop-color="#243454"/>
    </linearGradient>
    <linearGradient id="haze" x2="0" y2="1">
      <stop stop-color="#744ca6" stop-opacity="0"/><stop offset="1" stop-color="#a066ac"/>
    </linearGradient>
    <clipPath id="frame"><rect width="764" height="204" rx="14"/></clipPath>
    <rect id="dot" x="-5.25" y="-5.25" width="10.5" height="10.5" rx="2.2"/>
    <pattern id="grid" patternUnits="userSpaceOnUse" width="13.5" height="13.5" x="-6.75" y="-6.75">
      <use href="#dot" x="6.75" y="6.75" fill="${palette[0]}"/>
    </pattern>
    ${animate(path)}
  </defs>
  <g clip-path="url(#frame)" font-family="Arial, 'Microsoft YaHei', 'PingFang SC', sans-serif">
    <rect width="764" height="204" fill="url(#sky)"/>
    <path fill="#ffba8b" fill-rule="evenodd" d="M26 15h6v2h8v-2h6v2h2v4h2v9h-2v2h-4v-2h-2v-2H30v2h-2v2h-4v-2h-2v-9h2v-4h2zM28 20v2h-2v2h2v2h2v-2h2v-2h-2v-2zM40 23v3h3v-3zM44 19v3h3v-3z"/>
    <text x="60" y="29" font-size="16" font-weight="bold" fill="#fff3df">近一年贡献</text>
    <text x="155" y="28" font-size="13" fill="#a9eaed">活跃 ${food.length} 天</text>
    <g font-size="12" fill="#c1c4ea">
      <text x="602" y="28">少</text>
      ${palette.map((color, i) => `<use href="#dot" x="${629 + 19 * i}" y="23" fill="${color}"/>`).join('\n      ')}
      <text x="720" y="28">多</text>
    </g>
    <path fill="#ffdcad" d="M300 17h2v2h-2zM372 30h2v2h-2zM500 18h2v4h4v2h-4v4h-2v-4h-4v-2h4zM567 12h2v2h-2zM429 26l30-14-28 16h-3z"/>
    <path fill="url(#haze)" d="M0 156h764v48H0z"/>
    <path fill="#443a78" d="M0 182l50 7 45-11 42 8 62-9 58 15 52-10 28 4 38-10 104 17 96-15 56 10 60-13 53 10 20-7v26H0z"/>
    <path fill="#141735" d="M0 188h14v-6h9v7h8v-3h11v6h13v-2h21v5h9v-7h16v3h9v-7h7v10h23v-6h6v4h23v-2h15v-5h10v8h22v4h35v-5h21v-4h13v7h44v-4h20v-5h11v8h21v-7h14v5h20v3h52v-6h17v4h53v-5h7v-4h10v9h14v-5h24v8h35v-7h13v-6h9v7h23v-4h8v-5h11v7h16v-5h13v10h27v-8h10v-4h36v26H0z"/>
    <path stroke="#ffb98d" stroke-width="2" stroke-dasharray="2 7 4 12 2 3 2 17" d="M13 194h142m31 3h165m30-1h30m119 1h81m22-5h127"/>
    <g transform="translate(31 69)">
      <g fill="#b8bfdf" font-size="11" text-anchor="middle">${labels.join('')}</g>
      <rect fill="url(#grid)" x="-6.75" y="-6.75" width="715.5" height="94.5"/>
      <g mask="url(#remaining)">
        ${dots.join('\n        ')}
      </g>
      ${snake()}
    </g>
  </g>
</svg>
`;
}

const board = await calendar();
await writeFile('assets/stats/snake.svg', draw(board));
console.log(`${board.cells.length} days, ${board.cells.filter(c => c.level).length} active days`);
