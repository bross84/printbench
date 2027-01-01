#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { planMigrations } from './sync-upstream-migrations.mjs'

const FORK = 'bross84/printbench'
const UPSTREAM = 'PrintBench/printbench'
const MIGRATIONS = 'packages/db/migrations'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const stableTag = /^v\d+\.\d+\.\d+$/
const branchPattern = /^chore\/sync-upstream-v(\d+)-(\d+)-(\d+)$/

function say(message) {
  process.stdout.write(`${message}\n`)
}

function need(condition, message) {
  if (!condition) throw new Error(message)
}

function output(command, args) {
  return execFileSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}

function git(...args) {
  return output('git', args).trim()
}

function status(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' })
  if (result.error) throw result.error
  return result.status
}

function run(command, ...args) {
  need(status(command, args) === 0, `${command} ${args[0]} failed. No automatic retry.`)
}

function quietGit(...args) {
  const result = spawnSync('git', args, { cwd: root, stdio: 'ignore' })
  if (result.error) throw result.error
  return result.status === 0
}

function lines(value) {
  return value.split('\n').filter(Boolean)
}

function readAt(ref, path) {
  return output('git', ['show', `${ref}:${path}`])
}

function remoteMatches(url, repo) {
  const normalized = url
    .replace(/\/$/, '')
    .replace(/\.git$/, '')
    .toLowerCase()
  const expected = repo.toLowerCase()
  return [
    `https://github.com/${expected}`,
    `git@github.com:${expected}`,
    `ssh://git@github.com/${expected}`,
  ].includes(normalized)
}

function checkRemotes() {
  need(
    remoteMatches(git('remote', 'get-url', 'origin'), FORK),
    'Origin is not the PrintBench fork.',
  )
  need(
    remoteMatches(git('remote', 'get-url', '--push', 'origin'), FORK),
    'Origin push address is not the PrintBench fork.',
  )
  if (!lines(git('remote')).includes('upstream')) {
    run('git', 'remote', 'add', 'upstream', `https://github.com/${UPSTREAM}.git`)
  }
  need(
    remoteMatches(git('remote', 'get-url', 'upstream'), UPSTREAM),
    'The upstream remote does not point to the original PrintBench repository.',
  )
}

function mergeActive() {
  return quietGit('rev-parse', '--verify', '-q', 'MERGE_HEAD')
}

function clean() {
  need(!mergeActive(), 'A merge is already in progress. Use --resume or review it first.')
  need(!git('status', '--porcelain'), 'Working tree is not clean. Save your work before syncing.')
}

function tagFromBranch(branch) {
  const match = branchPattern.exec(branch)
  need(match, 'Resume only works on a chore/sync-upstream-vX-Y-Z branch.')
  return `v${match[1]}.${match[2]}.${match[3]}`
}

function migrationPlan(fork, target) {
  const base = git('merge-base', fork, target)
  return planMigrations({
    fork,
    upstream: target,
    base,
    read: readAt,
    changedPaths: lines(git('diff', '--name-only', '--no-renames', base, target, '--', MIGRATIONS)),
  })
}

function verifyPlan(plan) {
  const actual = lines(
    git('diff', '--cached', '--name-only', '--no-renames', 'HEAD', '--', MIGRATIONS),
  ).sort()
  const expected = plan.writes.map(([path]) => path).sort()
  need(
    JSON.stringify(actual) === JSON.stringify(expected),
    'Staged migration paths differ from the validated plan. Review them manually.',
  )
  need(
    !git('diff', '--name-only', '--', MIGRATIONS),
    'Unstaged migration changes must be reviewed.',
  )
  for (const [path, content] of plan.writes) {
    need(output('git', ['show', `:${path}`]) === content, `Staged migration differs: ${path}`)
  }
}

function applyPlan(plan) {
  need(
    !git('ls-files', '--others', '--exclude-standard', '--', MIGRATIONS),
    'Untracked migration files exist; refusing to overwrite them.',
  )
  // Only restore this directory after the complete history has been validated.
  // Other merge conflicts remain untouched.
  run('git', 'restore', '--source=HEAD', '--staged', '--worktree', '--', MIGRATIONS)
  for (const [path, content] of plan.writes) {
    writeFileSync(resolve(root, path), content, 'utf8')
  }
  run('git', 'add', '-A', '--', MIGRATIONS)
  verifyPlan(plan)
}

function updateReadme(tag) {
  const file = resolve(root, 'README.md')
  const content = readFileSync(file, 'utf8')
  const pattern =
    /builds on \[PrintBench (v\d+\.\d+\.\d+)\]\(https:\/\/github\.com\/PrintBench\/printbench\/releases\/tag\/(v\d+\.\d+\.\d+)\)/g
  const matches = [...content.matchAll(pattern)]
  need(
    matches.length === 1 && matches[0][1] === matches[0][2],
    'The README upstream version has changed format. Update it manually before resuming.',
  )
  const version = matches[0][1]
  const replacement = matches[0][0].replaceAll(version, tag)
  writeFileSync(file, content.replace(matches[0][0], replacement), 'utf8')
  run('git', 'add', '--', 'README.md')
}

function publish(branch, tag) {
  clean()
  need(
    git('branch', '--show-current') === branch &&
      quietGit('merge-base', '--is-ancestor', `refs/tags/${tag}`, 'HEAD'),
    'The upgrade branch does not include the selected upstream release.',
  )
  run('git', 'push', '-u', 'origin', branch)
  const existing = output('gh', [
    'pr',
    'list',
    '--repo',
    FORK,
    '--head',
    branch,
    '--state',
    'open',
    '--json',
    'url',
    '--jq',
    '.[0].url // empty',
  ]).trim()
  if (existing) {
    say(`Upgrade PR already exists: ${existing}`)
    return
  }
  const body = [
    `Merge upstream [${tag}](https://github.com/${UPSTREAM}/releases/tag/${tag}) into the customized fork.`,
    '',
    '## Documentation impact',
    'The fork README records the new upstream version; see [Updating from upstream](docs/custom-features.md#updating-from-upstream).',
    '',
    '## Validation',
    'Migration history and the CAD schema snapshot were checked by the sync tool. Full application and Docker checks must pass on this PR.',
    '',
    'Use a merge commit, not squash or rebase. Do not deploy until the custom image for the merged commit is published.',
  ].join('\n')
  run(
    'gh',
    'pr',
    'create',
    '--repo',
    FORK,
    '--base',
    'main',
    '--head',
    branch,
    '--title',
    `Update fork to PrintBench ${tag}`,
    '--body',
    body,
  )
}

function finishMerge(branch, tag, plan) {
  const unresolved = lines(git('diff', '--name-only', '--diff-filter=U'))
  if (unresolved.length) {
    say('Merge stopped for review. These files still have conflicts:')
    for (const path of unresolved) say(`  ${path}`)
    say('Resolve and stage them, then run: ./sync-upstream.sh --resume')
    say('Nothing has been pushed or deployed.')
    process.exitCode = 2
    return
  }
  verifyPlan(plan)
  need(!git('diff', '--name-only'), 'Unstaged changes remain. Review and stage them first.')
  need(
    !git('ls-files', '--others', '--exclude-standard'),
    'Untracked files remain; review them first.',
  )
  const packageVersion = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version
  need(
    packageVersion === tag.slice(1),
    'Merged package.json version does not match the upstream tag.',
  )
  updateReadme(tag)
  run('git', 'diff', '--cached', '--check')
  run('git', 'commit', '-m', `chore: merge upstream PrintBench ${tag}`)
  publish(branch, tag)
}

function start(tag, dryRun) {
  clean()
  checkRemotes()
  if (!tag) {
    tag = output('gh', [
      'release',
      'view',
      '--repo',
      UPSTREAM,
      '--json',
      'tagName',
      '--jq',
      '.tagName',
    ]).trim()
  }
  need(stableTag.test(tag), 'Use a stable upstream tag such as v0.21.0.')
  const ref = `refs/tags/${tag}`
  run('git', 'fetch', 'origin', 'refs/heads/main:refs/remotes/origin/main')
  run('git', 'fetch', 'upstream', `${ref}:${ref}`)
  const target = git('rev-parse', `${ref}^{commit}`)
  if (quietGit('merge-base', '--is-ancestor', target, 'origin/main')) {
    say(`Already up to date: upstream ${tag} is in origin/main.`)
    return
  }
  const declared = JSON.parse(readAt(target, 'package.json')).version
  need(declared === tag.slice(1), 'The upstream tag does not match its package version.')
  // Validate before even starting the merge, so unknown migration histories
  // never leave a partially resolved checkout.
  const plan = migrationPlan('origin/main', target)
  say(`${tag}: ${plan.count} new database migration(s); existing migration history verified.`)
  if (dryRun) {
    say('Dry run only. No branch, merge, pull request or deployment created.')
    return
  }

  const branch = `chore/sync-upstream-${tag.replaceAll('.', '-')}`
  need(
    !quietGit('show-ref', '--verify', '--quiet', `refs/heads/${branch}`),
    `Local branch exists: ${branch}`,
  )
  need(
    !git('ls-remote', '--heads', 'origin', `refs/heads/${branch}`),
    `Remote branch exists: ${branch}`,
  )
  run('git', 'switch', 'main')
  run('git', 'merge', '--ff-only', 'origin/main')
  need(
    git('rev-parse', 'HEAD') === git('rev-parse', 'origin/main'),
    'Local main differs from origin/main.',
  )
  run('git', 'switch', '-c', branch)
  status('git', ['merge', '--no-commit', '--no-ff', target])
  need(mergeActive(), 'Git did not start a merge. Inspect its output before retrying.')
  applyPlan(plan)
  finishMerge(branch, tag, plan)
}

function resume() {
  checkRemotes()
  const branch = git('branch', '--show-current')
  const tag = tagFromBranch(branch)
  if (!mergeActive()) {
    publish(branch, tag)
    return
  }
  const target = git('rev-parse', 'MERGE_HEAD')
  need(
    git('rev-parse', `refs/tags/${tag}^{commit}`) === target,
    'Merge target changed; review manually.',
  )
  finishMerge(branch, tag, migrationPlan('HEAD', target))
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    say('Usage: ./sync-upstream.sh [vX.Y.Z] [--dry-run]')
    say('       ./sync-upstream.sh --resume')
    return
  }
  if (args.length === 1 && args[0] === '--resume') {
    resume()
    return
  }
  const tags = args.filter((arg) => stableTag.test(arg))
  need(
    args.every((arg) => arg === '--dry-run' || stableTag.test(arg)) && tags.length <= 1,
    'Invalid arguments. Use --help.',
  )
  start(tags[0], args.includes('--dry-run'))
}

try {
  main()
} catch (error) {
  process.stderr.write(`Stopped: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
