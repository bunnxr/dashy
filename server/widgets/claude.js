// Claude plan limits, from Claude Code. Installed, that is a copy only for Dashy: CLAUDE_BIN is the program, CLAUDE_HOME the folder with
// its login. Without those it is the one of the user that runs Dashy.
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { NeedsSetup } from '../fetching.js';
export const every = 120;
export const always = 300;
export const home = true;

const run = promisify(execFile);
let off;

// "claude -p /usage" is Claude Code's own command. It prints the plan limits without asking the model, so it uses nothing.
export async function load({ env }) {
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
  return readUsage(answer.result);
}

export const record = ({ windows }) => Object.fromEntries(windows.map((w) => [`claude/${w.name.replace(/^Current /, '').replace(' (all models)', '')}`, w.used / 100]));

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
