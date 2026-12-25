import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildVersion } from '../scripts/buildVersion';

/** A repository of its own, with a tag `v1.2.0` and a commit after it. */
let root = '';
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.hooksPath=none', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // late in the evening where it is made, the next day in UTC
    env: { ...process.env, GIT_AUTHOR_DATE: '2026-12-20T12:00:00-08:00', GIT_COMMITTER_DATE: '2026-12-23T23:30:29-08:00' },
  }).trim();
const put = (text: string) => writeFileSync(join(root, 'file.txt'), text);
const seven = () => git('rev-parse', 'HEAD').slice(0, 7);

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'lithicanalyst-version-'));
  git('init', '-q');
  put('released\n');
  git('add', 'file.txt');
  git('commit', '-q', '-m', 'Release');
  git('tag', '-a', 'v1.2.0', '-m', '1.2.0');
  put('later\n');
  git('commit', '-q', '-a', '-m', 'Later');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the version of a build', () => {
  it('at the tag of its version, that version', () => {
    git('checkout', '-q', 'v1.2.0');
    expect(buildVersion('1.2.0', root)).toBe('1.2.0');
    // a file that is not the repository's (notes, a build) changes nothing
    writeFileSync(join(root, 'notes.txt'), 'mine');
    expect(buildVersion('1.2.0', root)).toBe('1.2.0');
    // the tag of another version is not this one's
    expect(buildVersion('1.3.0', root)).toBe(`1.3.0+20261223.${seven()}`);
    git('checkout', '-q', '-');
  });

  it('at any other commit, with its date and first seven digits', () => {
    expect(seven()).toMatch(/^[0-9a-f]{7}$/);
    expect(buildVersion('1.2.0', root)).toBe(`1.2.0+20261223.${seven()}`);
  });

  it('with changes that are in no commit, says so, at the tag too', () => {
    put('changed\n');
    expect(buildVersion('1.2.0', root)).toBe(`1.2.0+20261223.${seven()}.modified`);
    git('checkout', '-q', '--', 'file.txt');
    git('checkout', '-q', 'v1.2.0');
    put('changed\n');
    expect(buildVersion('1.2.0', root)).toBe(`1.2.0+20261223.${seven()}.modified`);
    git('checkout', '-q', '--', 'file.txt');
    git('checkout', '-q', '-');
  });

  it('without the repository or without git, the version of package.json', () => {
    // the files alone, in a folder of another repository
    const inside = join(root, 'downloaded');
    mkdirSync(inside);
    expect(buildVersion('1.2.0', inside)).toBe('1.2.0');
    // a repository with nothing in it, and one that is not there
    const empty = mkdtempSync(join(tmpdir(), 'lithicanalyst-version-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: empty });
      expect(buildVersion('1.2.0', empty)).toBe('1.2.0');
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
    expect(buildVersion('1.2.0', empty)).toBe('1.2.0');
    // no program of that name on this computer
    vi.stubEnv(Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH')!, '');
    try {
      expect(buildVersion('1.2.0', root)).toBe('1.2.0');
    } finally {
      vi.unstubAllEnvs();
    }
    expect(buildVersion('1.2.0', root)).not.toBe('1.2.0');
  });

  it('is that of this build: package.json’s, and what is added to it', () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(__APP_VERSION__.split('+')[0]).toBe(version);
    expect(__APP_VERSION__.slice(version.length)).toMatch(/^(\+\d{8}\.[0-9a-f]{7}(\.modified)?)?$/);
  });
});
