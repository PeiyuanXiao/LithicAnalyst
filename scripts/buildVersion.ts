// The version a build says it is (`__APP_VERSION__`, vite.config.ts), so that one between two releases is told from the
// release before it: on the pages, in a citation, and in the project files, whose stored results stand only for the
// version that computed them (`savedResultsUsable`). Used by vite.config.ts and the tests.
import { execFileSync } from 'node:child_process';

/**
 * Built exactly from the tag `v<version>`: `version`, that of package.json. From any other commit: with its date and its first
 * seven digits, `1.0.0+20261223.562f265`, and `.modified` after them where a file of the repository (`root`) differs from the commit.
 * Without git or the repository (its files downloaded as an archive), `version`.
 */
export function buildVersion(version: string, root: string): string {
  const git = (...args: string[]) => execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    // (an archive unpacked inside another repository is of none of its commits)
    if (git('rev-parse', '--show-prefix')) return version;
    const modified = git('status', '--porcelain', '--untracked-files=no') !== '';
    if (!modified && git('tag', '--points-at', 'HEAD').split(/\r?\n/).includes(`v${version}`)) return version;
    // (the day as it was where the commit was made: the same wherever it is built)
    const [commit, day] = git('log', '-1', '--no-show-signature', '--date=format:%Y%m%d', '--format=%H %cd').split(' ');
    return `${version}+${day}.${commit.slice(0, 7)}${modified ? '.modified' : ''}`;
  } catch {
    return version;
  }
}
