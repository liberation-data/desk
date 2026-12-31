import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

/*
 * The release plan says which pull requests decided the version, so the person approving a release can see why
 * it is what it is. These run scripts/release-plan.sh and scripts/release-summary.sh on a throwaway repository, with
 * a fake gh that answers from files and a fake npm that knows no release.
 */

const SCRIPTS = decodeURIComponent(new URL('../../scripts', import.meta.url).pathname)
const REPO = 'example/desk'

let dir: string
let api: string
let env: Record<string, string | undefined>

const join = (...parts: string[]) => parts.join('/')

// The fake gh's answer to `gh api <path> ...`, already filtered as its --jq would.
function answer(path: string, text: string) {
  writeFileSync(join(api, path.replaceAll('/', '_')), text)
}

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' }).trim()
}

function commit(subject: string) {
  git('commit', '--allow-empty', '-q', '-m', subject)
  return git('rev-parse', 'HEAD')
}

// A merged pull request on the main line: its commit, its labels and its files.
function merged(n: number, { labels = '', files = [] as string[] } = {}) {
  const sha = commit(`Merge pull request #${n}`)
  answer(`repos/${REPO}/commits/${sha}/pulls`, `${n}\n`)
  answer(`repos/${REPO}/issues/${n}/labels`, `${labels}\n`)
  answer(`repos/${REPO}/pulls/${n}/files`, files.map((f) => `${f}\n`).join(''))
  answer(`repos/${REPO}/pulls/${n}`, `Pull request ${n} | piped\n`)
}

function plan() {
  return execFileSync('bash', [join(SCRIPTS, 'release-plan.sh'), 'HEAD'], { cwd: dir, env, encoding: 'utf8' })
}

function summary(text: string) {
  writeFileSync(join(dir, 'plan.txt'), text)
  return execFileSync('bash', [join(SCRIPTS, 'release-summary.sh'), 'plan.txt'], { cwd: dir, env, encoding: 'utf8' })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'release-plan-'))
  api = join(dir, '.api')
  const bin = join(dir, '.bin')
  mkdirSync(api, { recursive: true })
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
for a; do case "$a" in repos/*) path="$a" ;; esac; done
f="${api}/\${path//\\//_}"
if [[ -f "$f" ]]; then cat "$f"; elif [[ "$path" == */commits/*/pulls ]]; then exit 0; else
  # As gh does: the error's body on stdout, even with --jq, and the status on stderr.
  echo '{"message":"Not Found","status":"404"}'; echo "gh: Not Found (HTTP 404)" >&2; exit 1
fi
`,
  )
  writeFileSync(join(bin, 'npm'), '#!/usr/bin/env bash\nexit 1\n')
  chmodSync(join(bin, 'gh'), 0o755)
  chmodSync(join(bin, 'npm'), 0o755)
  env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GITHUB_REPOSITORY: REPO,
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
  }
  git('init', '-q', '-b', 'main')
  commit('First')
  git('tag', 'v0.1.0')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('release plan', () => {
  it('says each pull request’s bump and why, and keeps the lines the workflow reads', () => {
    merged(1, { labels: 'release: patch', files: ['src/a.ts'] })
    merged(2, { files: ['src/b.ts', 'test/b.test.ts'] })
    merged(3, { files: ['README.md'] })
    merged(4, { files: ['docs/c.md'] })
    merged(5, { labels: 'release: none', files: ['src/d.ts'] })

    expect(plan()).toBe(
      [
        'last=v0.1.0',
        'base=0.1.0',
        'prs=5 4 3 2 1',
        'bump=minor',
        'version=0.2.0',
        'pr=5 none label',
        'pr=4 none none',
        'pr=3 patch shipped',
        'pr=2 minor src',
        'pr=1 patch label',
        '',
      ].join('\n'),
    )
  })

  it('says when a change pushed straight to main counted', () => {
    merged(1, { labels: 'release: patch' })
    commit('Pushed to main')

    const out = plan()
    expect(out).toContain('bump=minor\nversion=0.2.0\npr=1 patch label\ndirect=true\n')
  })

  it('reads a release label among other labels, over what the files say', () => {
    merged(1, { labels: 'bug,release: major', files: ['docs/a.md'] })
    merged(2, { labels: 'release: minor', files: ['README.md'] })

    expect(plan()).toBe(
      'last=v0.1.0\nbase=0.1.0\nprs=2 1\nbump=major\nversion=1.0.0\npr=2 minor label\npr=1 major label\n',
    )
  })

  it('lists a pull request once when several commits on the main line belong to it', () => {
    merged(1, { files: ['src/a.ts'] })
    const sha = commit('A second commit of the same pull request')
    answer(`repos/${REPO}/commits/${sha}/pulls`, '1\n')

    expect(plan()).toBe('last=v0.1.0\nbase=0.1.0\nprs=1\nbump=minor\nversion=0.2.0\npr=1 minor src\n')
  })

  it('prints no pr or direct lines when nothing was merged', () => {
    expect(plan()).toBe('last=v0.1.0\nbase=0.1.0\nprs=\nbump=\nversion=\n')
  })
})

describe('release summary', () => {
  it('leads with the planned version and the pull requests that decided it', () => {
    merged(1, { labels: 'release: patch' })
    merged(2, { files: ['src/b.ts'] })
    merged(3, { files: ['src/c.ts'] })

    const out = summary(plan())
    expect(out.split('\n').slice(0, 3)).toEqual(['### Release plan', '', '**Planned version: 0.2.0** (minor, from #3, #2)'])
    expect(out).toContain('| #3 | Pull request 3 \\| piped | minor | changes `src/` |')
    expect(out).toContain('| #1 | Pull request 1 \\| piped | patch | label `release: patch` |')
    // The plan itself stays, below the table.
    expect(out.indexOf('    version=0.2.0')).toBeGreaterThan(out.indexOf('| #1 |'))
  })

  it('names a change pushed straight to main when it decided', () => {
    merged(1, { files: ['README.md'] })
    commit('Pushed to main')

    const out = summary(plan())
    expect(out).toContain('**Planned version: 0.2.0** (minor, from a change pushed to main)')
    expect(out).toContain('| #1 | Pull request 1 \\| piped | patch | changes other files the package ships |')
    expect(out).toContain("| (none) | a change pushed to main without a pull request (on a pull request's dry run, its own test merge) | minor | no label to read |")
  })

  it('does not name a change pushed to main as the reason when a larger bump decided', () => {
    merged(1, { labels: 'release: major' })
    commit('Pushed to main')

    const out = summary(plan())
    expect(out).toContain('**Planned version: 1.0.0** (major, from #1)')
    expect(out).toContain("| (none) | a change pushed to main without a pull request (on a pull request's dry run, its own test merge) | minor | no label to read |")
  })

  it('lists a change pushed straight to main when no pull request was merged', () => {
    commit('Pushed to main')

    const out = summary(plan())
    expect(out).toContain('**Planned version: 0.2.0** (minor, from a change pushed to main)')
    expect(out).toContain("| (none) | a change pushed to main without a pull request (on a pull request's dry run, its own test merge) | minor | no label to read |")
  })

  it('says there is nothing to release, and leaves a title gh can’t fetch blank', () => {
    merged(1, { files: ['docs/a.md'] })
    rmSync(join(api, `repos_${REPO.replace('/', '_')}_pulls_1`), { recursive: true, force: true })

    const out = summary(plan())
    expect(out).toContain('**Nothing to release** since v0.1.0')
    expect(out).toContain('| #1 |  | none | ships nothing |')
  })

  it('prints a title as it is, never running it', () => {
    merged(1, { files: ['src/a.ts'] })
    answer(`repos/${REPO}/pulls/1`, 'Fix `$(touch ran)` and $(touch ran) | `code`\n')

    const out = summary(plan())
    expect(out).toContain('| #1 | Fix `$(touch ran)` and $(touch ran) \\| `code` | minor | changes `src/` |')
    expect(() => git('ls-files', '--error-unmatch', '--others', 'ran')).toThrow()
  })
})
