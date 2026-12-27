// Claude plan limits, from Claude Code. Installed, that is a copy only for Dashy: CLAUDE_BIN is the program, CLAUDE_HOME the folder with
// its login. Without those it is the one of the user that runs Dashy.
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { NeedsSetup } from '../fetching.js';
export const every = 120;
export const always = 600; // each time a program of over 100 MB starts for a few seconds
export const home = true;

const run = promisify(execFile);
let off;

// "claude -p /usage" is Claude Code's own command. It prints the plan limits without asking the model, so it uses nothing.
export async function load({ env, graph }) {
  if (env.CLAUDE_USAGE !== '1') throw new NeedsSetup('CLAUDE_USAGE=1, on a computer where Claude Code is logged in');
  if (off) throw new Error(off);
  const { stdout } = await run(env.CLAUDE_BIN || 'claude', ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--model', 'haiku'],
    { env: env.CLAUDE_HOME ? { ...env, HOME: env.CLAUDE_HOME } : env, cwd: os.tmpdir(), timeout: 45e3, windowsHide: true }).catch((error) => {
    throw new Error(error.code === 'ENOENT' ? 'Claude Code is not installed here' : error.killed ? 'Claude Code did not answer in time' : 'Claude Code could not show the limits. Is it logged in?');
  });
  const answer = JSON.parse(stdout);
  if (answer.num_turns > 0 || answer.total_cost_usd > 0) {
    off = 'Claude Code answered /usage with the model, which uses up the plan. Stopped asking: the command must have changed.';
    throw new Error(off);
  }
  const usage = readUsage(answer.result);
  return { ...usage, ...readPast(usage.windows, (name, range) => graph([name], range)[0]?.points ?? []) };
}

const seriesOf = ({ name }) => `claude/${name.replace(/^Current /, '').replace(' (all models)', '')}`;
export const record = ({ windows }) => Object.fromEntries(windows.map((w) => [seriesOf(w), w.used / 100]));

const RESET = 0.03; // a number that falls this much has started again; less is rounding
const minute = (ms) => Math.floor(ms / 60e3) * 60;

// What the kept numbers say. All parts are of the limit, 0 to 1; times in points are seconds, others milliseconds.
//   session, week   the line since that window started: [[time, average, highest], ...]
//   days            the last 7 days: { at, used } (used: null when nothing was measured)
export function readPast(windows, pointsOf, now = Date.now()) {
  const line = (window, range) => {
    if (!window?.resets || window.resets < now) return [];
    const start = (window.resets - window.length) / 1000;
    return [[start, 0, 0], ...pointsOf(seriesOf(window), range).filter(([t]) => t >= start && t < minute(now)), [minute(now), window.used / 100, window.used / 100]];
  };
  const session = windows.find((w) => w.name === 'Current session');
  const week = windows.find((w) => /^Current week( \(all models\))?$/.test(w.name));
  const past = { session: line(session, 'day'), week: line(week, 'week'), days: [] };
  if (!week) return past;

  // The highest number of each half hour, and what came on top of the one before.
  const half = [...pointsOf(seriesOf(week), 'week'), [minute(now), 0, week.used / 100]];
  const added = half.map(([t, , high], i) => {
    const more = i ? high - half[i - 1][2] : 0;
    return [t * 1000, more > 0 ? more : more <= -RESET ? high : 0];
  });
  for (let back = 6; back >= 0; back--) {
    const at = new Date(now); at.setHours(0, 0, 0, 0); at.setDate(at.getDate() - back);
    const end = new Date(at); end.setDate(end.getDate() + 1);
    const own = added.filter(([t]) => t >= at && t < end);
    past.days.push({ at: at.getTime(), used: own.length ? own.reduce((sum, [, n]) => sum + n, 0) : null });
  }
  return past;
}

// "Current week (all models): 31% used · day 5 of 7 · resets Dec 28, 4:30pm (Asia/Kolkata)"
export function readUsage(text, now = new Date()) {
  const windows = [...text.matchAll(/^(Current [^:\n]+): (\d+(?:\.\d+)?)% used(.*)$/gm)].map(([, name, used, rest]) => ({
    name, used: Number(used), resets: readReset(rest, now), length: (/session/i.test(name) ? 5 : 168) * 3600e3,
  }));
  if (!windows.length) throw new Error('Claude Code showed no plan limits. Is it logged in with a subscription?');
  return { windows };
}

// The time is written for this computer's own time zone, and leaves out the year.
function readReset(text, now) {
  const m = text.match(/resets (?:([A-Z][a-z]{2}) (\d+)(?:,| at)? )?(\d+)(?::(\d+))?(am|pm)/);
  if (!m) return null;
  const [, month, day, hour, minute = 0, half] = m;
  const at = new Date(now);
  if (month) at.setMonth('JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(month) / 3, Number(day));
  at.setHours((hour % 12) + (half === 'pm' ? 12 : 0), Number(minute), 0, 0);
  if (at < now - 3600e3) month ? at.setFullYear(at.getFullYear() + 1) : at.setDate(at.getDate() + 1);
  return at.getTime();
}
